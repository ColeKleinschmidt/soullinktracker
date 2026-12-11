// The speakers: an audio context with the game's sound coming in through the worklet (audio.worklet.ts) and a volume control.
import workletUrl from "./audio.worklet.ts?worker&url";

export class AudioOut {
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private gain: GainNode | null = null;
  private volume = 0.8;
  private muted = false;
  /** Told once a second how the sound is doing: blocks of it that were short of sound (about 375 a second go out), and how many seconds are waiting. */
  onHealth: ((health: { short: number; buffered: number }) => void) | null = null;

  /** Makes the audio context and asks for it to run. Browsers keep a page silent until the player has done something, so this is called straight from the click or key
   *  press that starts a game (before anything is waited for); `start` can then follow. */
  prepare() {
    try {
      this.context ??= new AudioContext({ latencyHint: "interactive" });
      void this.context.resume();
    } catch {
      // No sound in this browser: the game still plays.
    }
  }

  /** Starts the sound and returns the port the emulator's worker sends it to, and the rate it must make it at. Null if this browser cannot play the sound. */
  async start(): Promise<{ port: MessagePort; sampleRate: number } | null> {
    try {
      this.prepare();
      if (!this.context) return null;
      if (!this.node) {
        await this.context.audioWorklet.addModule(workletUrl);
        this.node = new AudioWorkletNode(this.context, "ds-audio", { numberOfInputs: 0, outputChannelCount: [2] });
        this.node.port.onmessage = ({ data }) => this.onHealth?.(data);
        this.gain = this.context.createGain();
        this.node.connect(this.gain).connect(this.context.destination);
        this.applyVolume();
      }
      void this.context.resume(); // not waited for: it only finishes once the player has done something
      const channel = new MessageChannel();
      this.node.port.postMessage({ port: channel.port1, clear: true }, [channel.port1]);
      return { port: channel.port2, sampleRate: this.context.sampleRate };
    } catch {
      return null;
    }
  }

  /** The game runs at `speed` times normal, or as fast as it can go (`fast`: the sound then plays as fast as the game makes it, high in pitch). */
  setSpeed(speed: number, fast: boolean) {
    this.node?.port.postMessage({ speed, auto: fast, clear: true });
  }

  setVolume(volume: number, muted: boolean) {
    this.volume = volume;
    this.muted = muted;
    this.applyVolume();
  }

  /** Keeps the sound going after the page was put away and brought back (browsers may have stopped it). */
  resume() {
    void this.context?.resume();
  }

  /** Silences the sound without losing the context, for a pause. */
  async suspend() {
    await this.context?.suspend();
  }

  async close() {
    this.node?.disconnect();
    this.node = null;
    await this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private applyVolume() {
    // A short ramp, so that changing the volume or muting does not click.
    this.gain?.gain.setTargetAtTime(this.muted ? 0 : this.volume * this.volume, this.context!.currentTime, 0.015);
  }
}
