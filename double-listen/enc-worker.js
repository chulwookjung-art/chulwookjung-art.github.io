// 16kHz 모노 PCM → MP3. 화면이 멈추지 않게 따로 돈다.
importScripts('vendor/lamejs.iife.js');
let enc, out;
onmessage = ({ data }) => {
  if (data.cmd === 'start') { enc = new lamejs.Mp3Encoder(1, 16000, 48); out = []; return; }
  if (data.pcm) {
    const f = data.pcm, s = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) s[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
    for (let i = 0; i < s.length; i += 1152) { const b = enc.encodeBuffer(s.subarray(i, i + 1152)); if (b.length) out.push(new Uint8Array(b)); }
    postMessage({ ok: true }); return;
  }
  const b = enc.flush(); if (b.length) out.push(new Uint8Array(b));
  postMessage({ blob: new Blob(out, { type: 'audio/mpeg' }) });
};
