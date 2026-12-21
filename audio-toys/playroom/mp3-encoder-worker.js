'use strict';
// Unmodified lamejs 1.2.1 (LGPL-3.0). See vendor/LAME-LICENSE.txt.
importScripts('vendor/lame.min.js');
let encoder = null, chunks = [], frames = 0;
function pcm16(samples) {
  const result = new Int16Array(samples.length);
  for (let i = 0; i < result.length; i++) {
    const s = Math.min(1,Math.max(-1,Number.isFinite(samples[i])?samples[i]:0));
    result[i] = Math.round(s < 0 ? s*32768 : s*32767);
  }
  return result;
}
function append(bytes) {
  if (bytes.length) chunks.push(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice());
}
self.onmessage = ({data}) => {
  try {
    if (data.type === 'init') {
      if (encoder) throw Error('Already initialized');
      const rate = Number(data.sampleRate);
      if (!Number.isFinite(rate) || rate < 8000 || rate > 192000) throw Error('Unsupported sample rate');
      const bitrate = rate >= 32000 ? 320 : 160;
      encoder = new lamejs.Mp3Encoder(2,rate,bitrate);
      self.postMessage({type:'ready',bitrate});
    } else if (data.type === 'pcm') {
      if (!encoder || data.left.length !== data.right.length) throw Error('Invalid PCM');
      frames += data.left.length;
      const left = pcm16(data.left), right = pcm16(data.right);
      for (let i=0; i<left.length; i+=1152) append(encoder.encodeBuffer(left.subarray(i,i+1152),right.subarray(i,i+1152)));
    } else if (data.type === 'finish') {
      if (!encoder || !frames) throw Error('No audio recorded');
      append(encoder.flush());
      const blob = new Blob(chunks,{type:'audio/mpeg'});
      if (!blob.size) throw Error('Empty MP3');
      self.postMessage({type:'complete',blob,frames});
      encoder = null;
      chunks = [];
      frames = 0;
    }
  } catch (e) {
    self.postMessage({type:'error',message:String(e.message||e)});
  }
};
