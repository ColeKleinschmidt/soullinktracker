// @ts-nocheck: this runs in the audio worklet's own scope (AudioWorkletProcessor, registerProcessor and sampleRate exist there, not in the page's types).
// The sound the emulator's worker makes arrives on a port the page handed over; the speakers take it out through AudioRing, which is where the logic lives.
import { AudioRing } from "./audioRing";

class DsAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new AudioRing(sampleRate);
    this.speed = 1;
    this.auto = false;
    this.under = 0;
    this.nextReport = 0;
    this.port.onmessage = ({ data }) => {
      if (data.port) {
        // The emulator's worker sends its sound straight here, a block a frame.
        data.port.onmessage = ({ data: samples }) => this.ring.push(samples);
      }
      if (data.speed !== undefined) this.speed = data.speed;
      if (data.auto !== undefined) this.ring.following = this.auto = data.auto;
      if (data.clear) this.ring.clear();
    };
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    const real = this.ring.pull(left, right ?? left, this.auto ? "auto" : this.speed);
    if (real < left.length) this.under += 1;
    // Once a second: how many blocks went out short of sound, and how much is waiting, so the page can say when the sound is breaking up.
    if (currentTime >= this.nextReport) {
      this.port.postMessage({ short: this.under, buffered: this.ring.buffered / sampleRate, drops: this.ring.drops });
      this.under = 0;
      this.nextReport = currentTime + 1;
    }
    return true;
  }
}

registerProcessor("ds-audio", DsAudio);
