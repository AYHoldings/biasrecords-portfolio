'use strict';
// A silent tap of the stereo master bus. No microphone or network access.
class StudioMp3Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 4608;
    this.left = new Float32Array(this.size);
    this.right = new Float32Array(this.size);
    this.used = 0;
    this.stopped = false;
    this.port.onmessage = ({data}) => {
      if (data?.type === 'stop' && !this.stopped) {
        this.stopped = true;
        this.send();
        this.port.postMessage({type:'end'});
      }
    };
  }
  send() {
    if (!this.used) return;
    const left = this.used === this.size ? this.left : this.left.slice(0,this.used);
    const right = this.used === this.size ? this.right : this.right.slice(0,this.used);
    this.port.postMessage({type:'pcm',left,right},[left.buffer,right.buffer]);
    this.left = new Float32Array(this.size);
    this.right = new Float32Array(this.size);
    this.used = 0;
  }
  process(inputs, outputs) {
    if (this.stopped) return false;
    const a = inputs[0] || [], left = a[0], right = a[1] || left;
    const length = left?.length || outputs[0]?.[0]?.length || 128;
    for (let i = 0; i < length; i++) {
      this.left[this.used] = left ? left[i] : 0;
      this.right[this.used] = right ? right[i] : 0;
      if (++this.used === this.size) this.send();
    }
    // Web Audio zero-initializes outputs: this tap must never duplicate the mix.
    return true;
  }
}
registerProcessor('studio-mp3-capture',StudioMp3Capture);
