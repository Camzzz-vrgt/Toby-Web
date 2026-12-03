// Port-fed butterscotch audio worklet: PCM chunks arrive as messages instead
// of the original SharedArrayBuffer ring, so audio works without cross-origin
// isolation (file:// included). The main thread forwards chunks from the
// runner worker and reports back how many frames were actually played, which
// the worker uses for flow control.
class TobyWebButterscotchAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0;
    this.dataConsumed = 0;
    this.reportCounter = 0;
    this.peakCountdown = 0;
    this.port.onmessage = event => {
      const data = event.data || {};
      if (data.type === "pcm" && data.buffer) {
        this.queue.push(new Float32Array(data.buffer));
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    const left = output[0];
    if (!left) return true;
    const right = output[1] || left;
    const frames = left.length;
    let written = 0;
    let peak = 0;

    while (written < frames && this.queue.length) {
      const head = this.queue[0];
      const headFrames = head.length / 2;
      const avail = headFrames - this.offset;
      const need = frames - written;
      const n = Math.min(avail, need);
      for (let i = 0; i < n; i += 1) {
        const s = (this.offset + i) * 2;
        const ls = head[s];
        const rs = head[s + 1];
        left[written + i] = ls;
        right[written + i] = rs;
        const m = Math.abs(ls) > Math.abs(rs) ? Math.abs(ls) : Math.abs(rs);
        if (m > peak) peak = m;
      }
      this.offset += n;
      written += n;
      if (this.offset >= headFrames) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    if (written < frames) {
      left.fill(0, written);
      right.fill(0, written);
    }

    this.dataConsumed += written;
    this.reportCounter += frames;
    if (this.reportCounter >= 2048) {
      this.port.postMessage({ type: "consumed", frames: this.dataConsumed });
      this.reportCounter = 0;
    }
    if (peak > 0.00001 && this.peakCountdown <= 0) {
      this.port.postMessage({ peak });
      this.peakCountdown = 20;
    }
    this.peakCountdown -= 1;
    return true;
  }
}

registerProcessor("toby-web-butterscotch-audio", TobyWebButterscotchAudio);
