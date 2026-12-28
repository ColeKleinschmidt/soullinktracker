// The small sounds of the in-game menus (opening one, moving the cursor, choosing, going back), mixed into the game's own sound as it goes to the speakers. They are the game's own
// sounds, drawn from its sound archive by sdat.ts (the game's sound program plays them itself and a page cannot ask it to); a game whose archive is not known gets short tones made here.

export type Sound = "open" | "move" | "select" | "back" | "notice";

interface Tone {
  /** Start and end pitch in hertz, how long in seconds, how loud (0 to 1), and the wave: 0 a sine, 1 a soft square. */
  from: number;
  to: number;
  seconds: number;
  volume: number;
  wave: 0 | 1;
}

const TONES: Record<Sound, Tone[]> = {
  open: [{ from: 880, to: 1320, seconds: 0.09, volume: 0.32, wave: 0 }, { from: 1320, to: 1760, seconds: 0.08, volume: 0.22, wave: 0 }],
  move: [{ from: 1320, to: 1250, seconds: 0.035, volume: 0.2, wave: 0 }],
  select: [{ from: 1040, to: 1560, seconds: 0.08, volume: 0.3, wave: 1 }],
  back: [{ from: 880, to: 620, seconds: 0.07, volume: 0.28, wave: 0 }],
  // The partner is waiting (a challenge, an offer): two notes, the second higher, a little louder than the menu's own.
  notice: [{ from: 1175, to: 1175, seconds: 0.11, volume: 0.34, wave: 0 }, { from: 1568, to: 1568, seconds: 0.2, volume: 0.34, wave: 0 }],
};

/** The samples of a sound at a sample rate, one channel, -1 to 1. */
export function render(sound: Sound, rate: number): Float32Array {
  const parts = TONES[sound].map((tone) => {
    const length = Math.max(1, Math.round(tone.seconds * rate));
    const out = new Float32Array(length);
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const pitch = tone.from + (tone.to - tone.from) * t;
      phase += (2 * Math.PI * pitch) / rate;
      const wave = tone.wave === 0 ? Math.sin(phase) : Math.sign(Math.sin(phase)) * 0.6 + Math.sin(phase) * 0.4;
      // A quick start and a fade, so it does not click.
      const envelope = Math.min(1, i / (0.004 * rate)) * (1 - t) ** 1.5;
      out[i] = wave * envelope * tone.volume;
    }
    return out;
  });
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** Adds sounds to the game's sound a block at a time. */
export class SfxMixer {
  private voices: { samples: Float32Array; at: number }[] = [];
  private readonly cache = new Map<Sound, Float32Array>();
  private game: Partial<Record<Sound, Float32Array>> = {};

  constructor(private readonly rate: number) {}

  /** The game's own sounds, drawn at this mixer's rate (sdat.ts `loadSounds`); a sound not in it is made as a tone. */
  useGameSounds(sounds: Record<string, Float32Array> | null) {
    this.game = {};
    for (const sound of ["open", "move", "select", "back", "notice"] as const) if (sounds?.[sound]) this.game[sound] = sounds[sound];
  }

  play(sound: Sound) {
    let samples = this.game[sound] ?? this.cache.get(sound);
    if (!samples) {
      samples = render(sound, this.rate);
      this.cache.set(sound, samples);
    }
    this.voices.push({ samples, at: 0 });
  }

  /** Plays samples at this mixer's rate as they are (a Pokémon's cry, drawn from the game's sound archive by sdat.ts). */
  playSamples(samples: Float32Array) {
    if (samples.length) this.voices.push({ samples, at: 0 });
  }

  /** Mixes what is playing into a block of 16-bit stereo samples (left, right, left, right...) in place. */
  mixInto(block: Int16Array) {
    if (!this.voices.length) return;
    const frames = block.length >> 1;
    for (const voice of this.voices) {
      const count = Math.min(frames, voice.samples.length - voice.at);
      for (let i = 0; i < count; i++) {
        const value = Math.round(voice.samples[voice.at + i] * 32767);
        for (let channel = 0; channel < 2; channel++) {
          const sum = block[2 * i + channel] + value;
          block[2 * i + channel] = sum > 32767 ? 32767 : sum < -32768 ? -32768 : sum;
        }
      }
      voice.at += count;
    }
    this.voices = this.voices.filter((voice) => voice.at < voice.samples.length);
  }

  get playing() {
    return this.voices.length > 0;
  }
}
