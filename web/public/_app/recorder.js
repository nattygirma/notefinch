// Runs on the audio thread: hands the sound over in pieces of about a tenth of a second, mixed to one channel.
registerProcessor("recorder", class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(4096); this.n = 0; }
  process(inputs) {
    const channels = inputs[0];
    if (!channels || !channels.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      let v = 0;
      for (const ch of channels) v += ch[i];
      this.buf[this.n++] = v / channels.length;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice()); this.n = 0; }
    }
    return true;
  }
});
