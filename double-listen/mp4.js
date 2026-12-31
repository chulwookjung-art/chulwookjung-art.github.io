// 녹음 파일(m4a/3gp/mp4)에서 AAC 조각을 필요한 시간만큼만 꺼낸다. 긴 녹음도 메모리를 적게 쓴다.
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

const boxes = (dv, s, e) => {
  const out = [];
  while (s + 8 <= e) {
    let size = dv.getUint32(s), head = 8; const type = String.fromCharCode(...new Uint8Array(dv.buffer, dv.byteOffset + s + 4, 4));
    if (size === 1) { size = Number(dv.getBigUint64(s + 8)); head = 16; } else if (size === 0) size = e - s;
    if (size < head) break;
    out.push({ type, s: s + head, e: Math.min(e, s + size) }); s += size;
  }
  return out;
};

async function readMoov(file) {
  for (let pos = 0; pos + 8 <= file.size;) {
    const dv = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
    let size = dv.getUint32(0); const type = String.fromCharCode(...new Uint8Array(dv.buffer, 4, 4));
    if (size === 1) size = Number(dv.getBigUint64(8)); else if (size === 0) size = file.size - pos;
    if (pos === 0 && type !== 'ftyp') return null;
    if (type === 'moov') return new DataView(await file.slice(pos, pos + size).arrayBuffer());
    if (size < 8) return null;
    pos += size;
  }
  return null;
}

/** AAC 트랙이 없거나 모르는 형식이면 null */
export async function openMp4(file) {
  const dv = await readMoov(file); if (!dv) return null;
  const find = (r, ...path) => path.reduce((b, t) => b && boxes(dv, b.s, b.e).find(x => x.type === t), r);
  const moov = boxes(dv, 0, dv.byteLength)[0];
  for (const trak of boxes(dv, moov.s, moov.e).filter(b => b.type === 'trak')) {
    const stbl = find(trak, 'mdia', 'minf', 'stbl'), stsd = stbl && find(stbl, 'stsd');
    const mp4a = stsd && boxes(dv, stsd.s + 8, stsd.e).find(b => b.type === 'mp4a'); if (!mp4a) continue;
    const ver = dv.getUint16(mp4a.s + 8), esds = boxes(dv, mp4a.s + 28 + (ver === 1 ? 16 : 0), mp4a.e).find(b => b.type === 'esds'); if (!esds) continue;
    let p = esds.s + 4, cfg = null;
    const len = () => { let n = 0, c; do { c = dv.getUint8(p++); n = n << 7 | c & 127; } while (c & 128); return n; };
    while (p < esds.e) {
      const tag = dv.getUint8(p++), n = len();
      if (tag === 3) { const f = dv.getUint8(p + 2); p += 3 + (f & 128 ? 2 : 0) + (f & 64 ? 1 + dv.getUint8(p + 3) : 0) + (f & 32 ? 2 : 0); }
      else if (tag === 4) p += 13;
      else if (tag === 5) { cfg = dv.getUint16(p); break; } else p += n;
    }
    if (cfg == null) continue;
    const rateIdx = cfg >> 7 & 15, ch = cfg >> 3 & 15; if (rateIdx > 12 || !ch) return null;
    const stsz = find(stbl, 'stsz'), stsc = find(stbl, 'stsc'), stco = find(stbl, 'stco'), co64 = find(stbl, 'co64');
    if (!stsz || !stsc || !(stco || co64)) return null;
    const fixed = dv.getUint32(stsz.s + 4), n = dv.getUint32(stsz.s + 8); if (!n) return null;
    const size = new Uint32Array(n), off = new Float64Array(n);
    for (let i = 0; i < n; i++) size[i] = fixed || dv.getUint32(stsz.s + 12 + i * 4);
    const nc = dv.getUint32((stco || co64).s + 4), ns = dv.getUint32(stsc.s + 4);
    for (let c = 0, i = 0, k = 0; c < nc && i < n; c++) {
      while (k + 1 < ns && dv.getUint32(stsc.s + 8 + (k + 1) * 12) <= c + 1) k++;
      let o = stco ? dv.getUint32(stco.s + 8 + c * 4) : Number(dv.getBigUint64(co64.s + 8 + c * 8));
      for (let q = dv.getUint32(stsc.s + 8 + k * 12 + 4); q-- && i < n; i++) { off[i] = o; o += size[i]; }
    }
    const rate = RATES[rateIdx], frame = 1024 / rate;
    return {
      duration: n * frame, rate,
      /** t0~t1초를 바로 재생·디코딩할 수 있는 ADTS로. skip = 앞에 덧붙인 예열 프레임의 길이(초) */
      async adts(t0, t1, warm = 0) {
        const i1 = Math.min(n, Math.round(t1 / frame)), want = Math.max(0, Math.round(t0 / frame)), i0 = Math.max(0, want - warm);
        let lo = Infinity, hi = 0, total = 0;
        for (let i = i0; i < i1; i++) { lo = Math.min(lo, off[i]); hi = Math.max(hi, off[i] + size[i]); total += size[i] + 7; }
        const src = new Uint8Array(await file.slice(lo, hi).arrayBuffer()), out = new Uint8Array(total);
        for (let i = i0, q = 0; i < i1; i++) {
          const L = size[i] + 7;
          out.set([0xff, 0xf1, 1 << 6 | rateIdx << 2 | ch >> 2, (ch & 3) << 6 | L >> 11, L >> 3 & 255, (L & 7) << 5 | 31, 0xfc], q);
          out.set(src.subarray(off[i] - lo, off[i] - lo + size[i]), q + 7); q += L;
        }
        return { bytes: out, dur: (i1 - want) * frame };
      },
    };
  }
  return null;
}
