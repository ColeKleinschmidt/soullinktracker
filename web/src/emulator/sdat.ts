// The game's own sound effects, played again by this page. A Nintendo DS game keeps all its music and sounds in one sound archive (an SDAT) inside the game file: sequences (the notes of
// a sound), banks (which wave or noise each instrument is) and wave archives (the recorded waves). The game's sound program plays them on its own and a page cannot ask it to, so this
// reads the archive from the game file the player chose, steps through a sequence the way the game's sound program does (tempo ticks, rests, notes, volume and pitch changes, the
// attack/decay/release of each note), and draws the sound into samples. Nothing of the archive is kept or sent anywhere: what is drawn is only used for the menus on screen.
import { findRomFile } from "./ndsFiles";

const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
const u32 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
const s16 = (data: Uint8Array, at: number) => (u16(data, at) << 16) >> 16;
const tag = (data: Uint8Array, at: number) => String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]);

/** The game's sound program works in steps of 1/192 second: each step moves every sequence on by its tempo and every note's volume curve on by one stride. */
const STEPS_PER_SECOND = 192;
/** Volumes are kept as a number of decibels times 128 (the game's own unit); this is the quietest, which is silence. */
const SILENT = -723 * 128;
/** How loud one channel at full volume and the middle of the speakers is, against a sample of the wave: the hardware halves it for each side. */
const CHANNEL_GAIN = 0.5;
/** How much slower a note fades once the key is let go than the numbers in the archive say; found by laying this against the game's own sound (recorded from the game running, they agree to about half a decibel). */
const RELEASE_SCALE = 0.8;
/** The noise machine of the hardware is stepped this many times a second for the note whose number is 60 (a wave that plays 8 samples for each turn of a note). */
const NOISE_BASE_HERTZ = 8 * 261.6256;

const IMA_STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724,
  796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500,
  20350, 22385, 24623, 27086, 29794, 32767,
];
const IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8];

/** A recorded wave of the game: samples from -1 to 1, how many of them each second at the note it was recorded at, and where it loops (or -1). */
export interface Wave {
  samples: Float32Array;
  rate: number;
  loopStart: number;
}

/** One way of sounding a note: a wave, a pulse or noise, the note it is at its natural pitch and the shape of its volume. */
interface Voicing {
  kind: "wave" | "pulse" | "noise";
  wave: Wave | null;
  duty: number;
  base: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

function decodeWave(file: Uint8Array, at: number): Wave | null {
  const kind = file[at];
  const loops = file[at + 1] !== 0;
  const rate = u16(file, at + 2);
  const loopStartWords = u16(file, at + 6);
  const loopLengthWords = u32(file, at + 8);
  const words = loopStartWords + loopLengthWords;
  const data = at + 12;
  if (data + words * 4 > file.length || !rate) return null;
  let samples: Float32Array;
  let loopStart: number;
  if (kind === 0) {
    samples = new Float32Array(words * 4);
    for (let i = 0; i < samples.length; i++) samples[i] = ((file[data + i] << 24) >> 24) / 128;
    loopStart = loopStartWords * 4;
  } else if (kind === 1) {
    samples = new Float32Array(words * 2);
    for (let i = 0; i < samples.length; i++) samples[i] = s16(file, data + 2 * i) / 32768;
    loopStart = loopStartWords * 2;
  } else if (kind === 2) {
    // IMA ADPCM: a first word of start value and step, then 4 bits for every sample, low half first. The loop start counts that first word.
    let value = s16(file, data);
    let index = Math.min(88, Math.max(0, u16(file, data + 2) & 0x7f));
    const count = (words - 1) * 8;
    samples = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const byte = file[data + 4 + (i >> 1)];
      const code = i & 1 ? byte >> 4 : byte & 15;
      const step = IMA_STEPS[index];
      let delta = step >> 3;
      if (code & 1) delta += step >> 2;
      if (code & 2) delta += step >> 1;
      if (code & 4) delta += step;
      value = Math.max(-32768, Math.min(32767, code & 8 ? value - delta : value + delta));
      index = Math.max(0, Math.min(88, index + IMA_INDEX[code & 7]));
      samples[i] = value / 32768;
    }
    loopStart = (loopStartWords - 1) * 8;
  } else return null;
  return { samples, rate, loopStart: loops ? Math.max(0, loopStart) : -1 };
}

/** The game's amplitude curve numbers, from the raw 0..127 values the banks keep to what the sound program does with them. */
const ATTACK_SLOW = [0x00, 0x01, 0x05, 0x0e, 0x1a, 0x26, 0x33, 0x3f, 0x49, 0x54, 0x5c, 0x64, 0x6d, 0x74, 0x7b, 0x7f, 0x84, 0x89, 0x8f];
const attackRate = (value: number) => (value >= 0x6d ? ATTACK_SLOW[0x7f - value] : 0xff - value);
const fallRate = (value: number) => (value === 0x7f ? 0xffff : value === 0x7e ? 0x3c00 : value < 0x32 ? (value << 1) + 1 : Math.floor(0x1e00 / (0x7e - value)));
/** A volume of 0..127 as a number of decibels times 128, squared the way the game does for notes (so half the number is a quarter of the loudness). */
const decibelsSquared = (value: number) => (value <= 0 ? SILENT : Math.max(SILENT, Math.round(40 * Math.log10(value / 127) * 10 * 128)));
const decibels = (value: number) => (value <= 0 ? SILENT : Math.max(SILENT, Math.round(20 * Math.log10(value / 127) * 10 * 128)));
const sustainLevel = (value: number) => (value >= 0x7f ? 0 : decibelsSquared(value));
/** A level of decibels times 128 as a multiplier. */
const gainOf = (level: number) => (level <= SILENT ? 0 : 10 ** (level / 128 / 200));

interface Track {
  at: number;
  wait: number;
  ended: boolean;
  program: number;
  volume: number;
  expression: number;
  transpose: number;
  bend: number;
  bendRange: number;
  noteWait: boolean;
  envelope: [number, number, number, number];
  loops: { at: number; left: number }[];
  returns: number[];
}

interface Voice {
  voicing: Voicing;
  note: number;
  track: Track;
  velocity: number;
  /** Ticks until the key is let go. */
  left: number;
  released: boolean;
  amplitude: number;
  phase: "attack" | "decay" | "sustain" | "release";
  position: number;
  noiseState: number;
  noiseOut: number;
  pulseStep: number;
  done: boolean;
  /** What the track's volume, expression and pitch bend were when the note last followed the track. A note follows its track while the key is held; once let go it keeps the last values (a later change of the track does not reach a note that is fading). */
  volume: number;
  expression: number;
  bend: number;
  bendRange: number;
  env: [number, number, number, number];
}

/** Runs a task to its end and gives what it returns. */
function finish<T>(task: Generator<void, T>): T {
  let next = task.next();
  while (!next.done) next = task.next();
  return next.value;
}

/** The sound archive of a game. */
export class Sdat {
  private readonly info: number;
  private readonly fat: number;
  private readonly symb: number;
  private readonly sequenceRecords: number[];
  private readonly bankRecords: number[];
  private readonly waveRecords: number[];
  private readonly waveCache = new Map<number, (Wave | null)[]>();

  constructor(private readonly data: Uint8Array) {
    if (tag(data, 0) !== "SDAT") throw new Error("not a sound archive");
    this.symb = u32(data, 0x10);
    this.info = u32(data, 0x18);
    this.fat = u32(data, 0x20);
    const list = (index: number) => {
      const start = this.info + u32(data, this.info + 8 + 4 * index);
      return Array.from({ length: u32(data, start) }, (_, i) => u32(data, start + 4 + 4 * i));
    };
    this.sequenceRecords = list(0);
    this.bankRecords = list(2);
    this.waveRecords = list(3);
  }

  /** The number of the sequence with this name ("SEQ_SE_DP_WIN_OPEN"), or -1. */
  findSequence(name: string): number {
    return this.findSymbol(0, name);
  }

  /** The number of the player (a group of sound channels with its own volume: music, sound effects, cries) with this name ("PLAYER_SE_1"), or -1. */
  findPlayer(name: string): number {
    return this.findSymbol(4, name);
  }

  /** The channels of the sound chip a player may use, as a mask (bit n is channel n), or 0 if there is no such player. The game keeps its music and its sound effects on channels of
   *  their own, so the channels of the effect players are what to leave out to leave the effects out. */
  playerChannels(player: number): number {
    if (player < 0) return 0;
    const list = this.info + u32(this.data, this.info + 8 + 4 * 4);
    if (player >= u32(this.data, list)) return 0;
    const record = u32(this.data, list + 4 + 4 * player);
    // (A player record: how many sequences it plays at once, the channels it may use, its heap size.)
    return record ? u16(this.data, this.info + record + 2) : 0;
  }

  /** The number of the name in one of the archive's symbol lists (sequences 0, banks 2, wave archives 3, players 4), or -1. */
  private findSymbol(list: number, name: string): number {
    const data = this.data;
    if (!this.symb) return -1;
    const names = this.symb + u32(data, this.symb + 8 + 4 * list);
    const count = u32(data, names);
    for (let i = 0; i < count; i++) {
      const at = this.symb + u32(data, names + 4 + 4 * i);
      let end = at;
      while (end < data.length && data[end]) end++;
      if (end - at === name.length && String.fromCharCode(...data.subarray(at, end)) === name) return i;
    }
    return -1;
  }

  private file(id: number): Uint8Array {
    const entry = this.fat + 12 + 16 * id;
    const start = u32(this.data, entry);
    return this.data.subarray(start, start + u32(this.data, entry + 4));
  }

  private waves(bank: number, slot: number): (Wave | null)[] {
    const archive = u16(this.data, this.info + this.bankRecords[bank] + 4 + 2 * slot);
    const cached = this.waveCache.get(archive);
    if (cached) return cached;
    const file = this.file(u16(this.data, this.info + this.waveRecords[archive]));
    const count = u32(file, 0x38);
    const out: (Wave | null)[] = [];
    for (let i = 0; i < count; i++) out.push(null);
    // Waves are decoded when a note asks for them (below), most banks are far bigger than the few sounds wanted.
    this.waveCache.set(archive, out);
    return out;
  }

  private wave(bank: number, slot: number, index: number): Wave | null {
    const waves = this.waves(bank, slot);
    if (index >= waves.length) return null;
    if (!waves[index]) {
      const archive = u16(this.data, this.info + this.bankRecords[bank] + 4 + 2 * slot);
      const file = this.file(u16(this.data, this.info + this.waveRecords[archive]));
      waves[index] = decodeWave(file, u32(file, 0x3c + 4 * index));
    }
    return waves[index];
  }

  /** How to sound a note of the program (instrument) of a bank, or null. */
  private voicing(bank: number, program: number, note: number): Voicing | null {
    const file = this.file(u16(this.data, this.info + this.bankRecords[bank]));
    if (program >= u32(file, 0x38)) return null;
    const kind = file[0x3c + 4 * program];
    const at = u16(file, 0x3c + 4 * program + 1);
    const make = (type: number, from: number): Voicing | null => {
      const first = u16(file, from);
      const second = u16(file, from + 2);
      const base = file[from + 4];
      const envelope = [file[from + 5], file[from + 6], file[from + 7], file[from + 8]];
      const shape = { base, attack: envelope[0], decay: envelope[1], sustain: envelope[2], release: envelope[3] };
      if (type === 1) {
        const wave = this.wave(bank, second, first);
        return wave ? { kind: "wave", wave, duty: 0, ...shape } : null;
      }
      if (type === 2) return { kind: "pulse", wave: null, duty: first & 7, ...shape };
      if (type === 3) return { kind: "noise", wave: null, duty: 0, ...shape };
      return null;
    };
    if (kind >= 1 && kind <= 3) return make(kind, at);
    if (kind === 16) {
      const low = file[at];
      const high = file[at + 1];
      if (note < low || note > high) return null;
      const entry = at + 2 + 12 * (note - low);
      return make(u16(file, entry), entry + 2);
    }
    if (kind === 17) {
      let region = 0;
      while (region < 8 && file[at + region] < note) region++;
      if (region >= 8 || !file[at + region]) return null;
      const entry = at + 8 + 12 * region;
      return make(u16(file, entry), entry + 2);
    }
    return null;
  }

  /** A Pokémon's cry as samples at a rate, or null if the archive has none for it. The game plays every cry with one sequence (`sequence`, "SEQ_PV001") and picks the Pokémon by the bank:
   *  the bank with the species' own number is that Pokémon's recording (Sound_PlayPokemonCry: `NNS_SndArcPlayerStartSeqEx(handle, -1, waveID = species, -1, SEQ_PV001)`). */
  cry(sequence: string, species: number, rate: number, maxSeconds = 3): Float32Array | null {
    const task = this.cryTask(sequence, species, rate, maxSeconds);
    return task ? finish(task) : null;
  }

  /** The same cry drawn a little at a time: each `next()` of the task draws a few steps and gives back, so that a game that is running can spend a millisecond or two of each frame on it
   *  (drawing one whole takes about a tenth of a second, which the game's sound would have to wait out). Done when `next()` says so; its value is the samples (or null). Null: no such cry. */
  cryTask(sequence: string, species: number, rate: number, maxSeconds = 3): Generator<void, Float32Array | null> | null {
    const index = this.findSequence(sequence);
    if (index < 0 || species < 1 || species >= this.bankRecords.length) return null;
    return this.renderSteps(index, rate, maxSeconds, species);
  }

  /** The sound of a sequence as samples at a rate (one channel, loudest about 1), or null if it cannot be drawn. `bankOverride` plays it with another bank than its own (a cry: see `cry`). */
  render(sequence: number, rate: number, maxSeconds = 4, bankOverride?: number): Float32Array | null {
    return finish(this.renderSteps(sequence, rate, maxSeconds, bankOverride));
  }

  /** `render` as a task that gives back every few steps (see `cryTask`). */
  private *renderSteps(sequence: number, rate: number, maxSeconds: number, bankOverride?: number): Generator<void, Float32Array | null> {
    if (sequence < 0 || sequence >= this.sequenceRecords.length) return null;
    const record = this.info + this.sequenceRecords[sequence];
    const file = this.file(u16(this.data, record));
    const bank = bankOverride ?? u16(this.data, record + 4);
    const playerVolume = this.data[record + 6];
    if (tag(file, 0) !== "SSEQ" || bank >= this.bankRecords.length) return null;
    const base = u32(file, 0x18);
    const newTrack = (at: number): Track => ({
      at, wait: 0, ended: false, program: 0, volume: 127, expression: 127, transpose: 0, bend: 0, bendRange: 2, noteWait: true,
      envelope: [255, 255, 255, 255], loops: [], returns: [],
    });
    const tracks: Track[] = [newTrack(base)];
    const voices: Voice[] = [];
    let tempo = 120;
    let tempoCount = 240;
    const out: number[][] = [];
    const perStep = rate / STEPS_PER_SECOND;
    let carry = 0;
    const readLength = (track: Track) => {
      let value = 0;
      for (;;) {
        const byte = file[track.at++];
        value = (value << 7) | (byte & 0x7f);
        if (!(byte & 0x80)) return value;
      }
    };
    const runTrack = (track: Track) => {
      for (let guard = 0; guard < 4000 && !track.ended && track.wait === 0; guard++) {
        if (track.at >= file.length) { track.ended = true; return; }
        const command = file[track.at++];
        if (command < 0x80) {
          const velocity = file[track.at++];
          const length = readLength(track);
          const note = Math.max(0, Math.min(127, command + track.transpose));
          const voicing = this.voicing(bank, track.program, command);
          if (voicing) {
            const pick = (index: number, own: number) => (track.envelope[index] === 255 ? own : track.envelope[index]);
            voices.push({
              voicing, note, track, velocity, left: length === 0 ? Infinity : length, released: false, amplitude: SILENT, phase: "attack", position: 0, noiseState: 0x7fff, noiseOut: 1, pulseStep: 0, done: false, volume: track.volume, expression: track.expression, bend: track.bend, bendRange: track.bendRange,
              env: [pick(0, voicing.attack), pick(1, voicing.decay), pick(2, voicing.sustain), pick(3, voicing.release)],
            });
            // The note as it is played: its own number (before the track's shift) is how the instrument's regions are picked.
            voices[voices.length - 1].note = note;
          }
          // (A note of no length is held: the cry sequence plays its one note so, and the recording sounds to its end.)
          if (track.noteWait) track.wait = length;
          continue;
        }
        switch (command) {
          case 0x80: track.wait = readLength(track); break;
          case 0x81: track.program = readLength(track); break;
          case 0x93: track.at += 4; break; // opening another track: not for the short sounds
          case 0x94: track.at = file[track.at] | (file[track.at + 1] << 8) | (file[track.at + 2] << 16); track.at += base; break;
          case 0x95: { const to = (file[track.at] | (file[track.at + 1] << 8) | (file[track.at + 2] << 16)) + base; track.returns.push(track.at + 3); track.at = to; break; }
          case 0xfd: track.at = track.returns.pop() ?? file.length; break;
          case 0xc0: track.at++; break; // pan: every sound is drawn in the middle
          case 0xc1: track.volume = file[track.at++]; break;
          case 0xc2: track.at++; break;
          case 0xc3: track.transpose = (file[track.at++] << 24) >> 24; break;
          case 0xc4: track.bend = (file[track.at++] << 24) >> 24; break;
          case 0xc5: track.bendRange = file[track.at++]; break;
          case 0xc6: case 0xc9: case 0xca: case 0xcb: case 0xcc: case 0xcd: case 0xcf: case 0xd6: track.at++; break;
          case 0xc7: track.noteWait = file[track.at++] !== 0; break;
          case 0xc8: case 0xce: track.at++; break;
          case 0xd0: track.envelope[0] = file[track.at++]; break;
          case 0xd1: track.envelope[1] = file[track.at++]; break;
          case 0xd2: track.envelope[2] = file[track.at++]; break;
          case 0xd3: track.envelope[3] = file[track.at++]; break;
          case 0xd4: track.loops.push({ at: track.at + 1, left: file[track.at] }); track.at++; break;
          case 0xfc: {
            const loop = track.loops[track.loops.length - 1];
            if (!loop) break;
            if (loop.left === 0) track.at = loop.at;
            else if (--loop.left > 0) track.at = loop.at;
            else track.loops.pop();
            break;
          }
          case 0xd5: track.expression = file[track.at++]; break;
          case 0xe0: case 0xe3: track.at += 2; break;
          case 0xe1: tempo = u16(file, track.at); track.at += 2; break;
          case 0xfe: track.at += 2; break;
          case 0xff: track.ended = true; break;
          default: track.ended = true; // a command this does not know: stop here rather than guess
        }
      }
    };
    const tick = () => {
      // A note already sounding is a tick nearer its end before the tracks go on (a note that starts now has all of its length).
      for (const voice of voices) {
        if (voice.released || voice.done) continue;
        if (--voice.left <= 0) { voice.released = true; voice.phase = "release"; }
      }
      for (const track of tracks) {
        if (track.ended) continue;
        if (track.wait > 0) track.wait--;
        runTrack(track);
      }
    };
    const steps = maxSeconds * STEPS_PER_SECOND;
    for (let step = 0; step < steps; step++) {
      if ((step & 1) === 1) yield;
      tempoCount += tempo;
      while (tempoCount >= 240) { tempoCount -= 240; tick(); }
      let sounding = false;
      for (const voice of voices) {
        if (voice.done) continue;
        sounding = true;
        const [attack, decay, sustain, release] = voice.env;
        if (voice.phase === "attack") {
          voice.amplitude = -((-voice.amplitude * attackRate(attack)) >> 8);
          if (voice.amplitude >= 0) { voice.amplitude = 0; voice.phase = "decay"; }
        } else if (voice.phase === "decay") {
          voice.amplitude -= fallRate(decay);
          const floor = sustainLevel(sustain);
          if (voice.amplitude <= floor) { voice.amplitude = floor; voice.phase = "sustain"; }
        } else if (voice.phase === "release") {
          voice.amplitude -= fallRate(release) * RELEASE_SCALE;
          if (voice.amplitude <= SILENT) { voice.amplitude = SILENT; voice.done = true; }
        }
        if (voice.released && voice.phase !== "release") voice.phase = "release";
      }
      // The samples of this step.
      carry += perStep;
      const count = Math.floor(carry);
      carry -= count;
      const block = new Float32Array(count);
      for (const voice of voices) {
        if (voice.done) continue;
        const track = voice.track;
        if (!voice.released) {
          voice.volume = track.volume;
          voice.expression = track.expression;
          voice.bend = track.bend;
          voice.bendRange = track.bendRange;
        }
        const level = decibelsSquared(voice.velocity) + decibels(voice.volume) + decibels(voice.expression) + decibels(playerVolume) + voice.amplitude;
        const gain = gainOf(level) * CHANNEL_GAIN;
        const pitch = voice.note + (voice.bend * voice.bendRange) / 127;
        const voicing = voice.voicing;
        if (voicing.kind === "wave" && voicing.wave) {
          const wave = voicing.wave;
          const advance = (wave.rate * 2 ** ((pitch - voicing.base) / 12)) / rate;
          for (let i = 0; i < count; i++) {
            let at = voice.position;
            if (at >= wave.samples.length) {
              if (wave.loopStart < 0) { voice.done = true; break; }
              at = wave.loopStart + ((at - wave.loopStart) % (wave.samples.length - wave.loopStart));
              voice.position = at;
            }
            const whole = Math.floor(at);
            const next = whole + 1 < wave.samples.length ? whole + 1 : wave.loopStart >= 0 ? wave.loopStart : whole;
            const fraction = at - whole;
            block[i] += (wave.samples[whole] * (1 - fraction) + wave.samples[next] * fraction) * gain;
            voice.position += advance;
          }
        } else if (voicing.kind === "noise") {
          const advance = (NOISE_BASE_HERTZ * 2 ** ((pitch - 60) / 12)) / rate;
          for (let i = 0; i < count; i++) {
            voice.position += advance;
            while (voice.position >= 1) {
              voice.position -= 1;
              const carryBit = voice.noiseState & 1;
              voice.noiseState >>= 1;
              if (carryBit) voice.noiseState ^= 0x6000;
              voice.noiseOut = carryBit ? -1 : 1;
            }
            block[i] += voice.noiseOut * gain;
          }
        } else if (voicing.kind === "pulse") {
          const advance = (NOISE_BASE_HERTZ * 2 ** ((pitch - 60) / 12)) / rate;
          const high = voicing.duty + 1;
          for (let i = 0; i < count; i++) {
            voice.position += advance;
            while (voice.position >= 1) { voice.position -= 1; voice.pulseStep = (voice.pulseStep + 1) & 7; }
            block[i] += (voice.pulseStep < high ? -1 : 1) * gain;
          }
        }
      }
      out.push(Array.from(block));
      if (!sounding && tracks.every((track) => track.ended)) break;
      if (voices.length && voices.every((voice) => voice.done) && tracks.every((track) => track.ended)) break;
    }
    const total = out.reduce((sum, block) => sum + block.length, 0);
    const samples = new Float32Array(total);
    let at = 0;
    for (const block of out) { samples.set(block, at); at += block.length; }
    // The sound ends when the last note has faded to nothing: cut the silence off the end.
    let end = samples.length;
    while (end > 0 && Math.abs(samples[end - 1]) < 1e-5) end--;
    return samples.slice(0, end);
  }
}

/** Where the sound archive is and which of its sequences are the menus' sounds, from the reader table (tools/data/reader_<game>.json, block `sounds`). */
export interface SoundSpec {
  archive: string;
  /** The name of the sequence each of our sounds is. */
  sequences: Record<string, string>;
  /** The name of the sequence the game plays every Pokémon's cry with (the Pokémon is the bank, see `Sdat.cry`). */
  cry?: string;
  /** The names of the players that play the game's sound effects (the music's are not among them): their channels are what effectMute.ts leaves out of the mix behind the curtain. */
  mute?: string[];
}

/** The sounds of a spec, drawn from the game file at a sample rate (a sound the archive does not have is left out), or null if the game has no archive at that path. */
export function loadSounds(rom: Uint8Array, spec: SoundSpec, rate: number): Record<string, Float32Array> | null {
  const file = findRomFile(rom, spec.archive);
  if (!file) return null;
  const archive = new Sdat(file);
  const out: Record<string, Float32Array> = {};
  // (Two of our sounds can be one sequence: it is drawn once.)
  const drawn = new Map<string, Float32Array | null>();
  for (const [name, sequence] of Object.entries(spec.sequences)) {
    if (!drawn.has(sequence)) {
      const index = archive.findSequence(sequence);
      drawn.set(sequence, index < 0 ? null : archive.render(index, rate));
    }
    const samples = drawn.get(sequence);
    if (samples && samples.length) out[name] = samples;
  }
  return out;
}

/** A Pokémon's cry from the game file, drawn at a sample rate, or null (no archive, no cry for that species, a game whose table has no cry sequence). */
export function loadCry(rom: Uint8Array, spec: SoundSpec, species: number, rate: number): Float32Array | null {
  if (!spec.cry) return null;
  const file = findRomFile(rom, spec.archive);
  if (!file) return null;
  const samples = new Sdat(file).cry(spec.cry, species, rate);
  return samples && samples.length ? samples : null;
}
