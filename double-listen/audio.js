// 녹음을 20분 안팎의 조각으로 나누고, 작게 압축한다. 말이 끊긴 곳에서 자른다.
import { openMp4 } from './mp4.js';
const SR = 16000, PART = 1200, ONE = 1500, BLOCK = 120;

const mono = buf => {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const o = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < o.length; i++) o[i] += d[i] / buf.numberOfChannels; }
  return o;
};
const decode = async ab => mono(await new OfflineAudioContext(1, 1, SR).decodeAudioData(ab));

export async function openAudio(file) {
  const mp4 = await openMp4(file).catch(() => null);
  if (mp4) {
    const pcm = async (a, b) => {
      const { bytes, dur } = await mp4.adts(a, b, 2), all = await decode(bytes.buffer), n = Math.round(dur * SR);
      return all.length > n ? all.slice(all.length - n) : all;
    };
    // AAC를 못 푸는 브라우저라면 압축하지 않고 원본 조각을 그대로 보낸다
    const can = await pcm(0, Math.min(1, mp4.duration)).then(() => true, () => false);
    return { duration: mp4.duration, pcm: can ? pcm : null, raw: async (a, b) => new Blob([(await mp4.adts(a, b)).bytes], { type: 'audio/aac' }) };
  }
  let all;
  try { all = await decode(await file.arrayBuffer()); } catch { throw new Error('이 파일에서 소리를 읽지 못했습니다. 녹음 파일(m4a, mp3, wav)인지 확인해 주세요.'); }
  return { duration: all.length / SR, pcm: async (a, b) => all.slice(Math.round(a * SR), Math.round(b * SR)) };
}

/** t 근처 ±30초에서 0.4초 동안 가장 조용한 곳 */
async function quietest(src, t) {
  if (!src.pcm) return t;
  const d = await src.pcm(t - 30, t + 30), w = SR * .4 | 0, h = w >> 2; let best = Infinity, at = t;
  for (let i = 0; i + w < d.length; i += h) { let e = 0; for (let j = i; j < i + w; j += 4) e += d[j] * d[j]; if (e < best) { best = e; at = t - 30 + (i + w / 2) / SR; } }
  return at;
}

/** 압축해 둔 MP3(48kbps, 16kHz: 0.036초마다 216바이트)에서 a~b초를 잘라 낸다 */
export const cutMp3 = (blob, a, b) => blob.type === 'audio/mpeg' ? blob.slice(Math.floor(a / .036) * 216, Math.floor(b / .036) * 216, 'audio/mpeg') : null;

export async function planParts(src) {
  const D = src.duration; if (D <= ONE) return [[0, D]];
  const n = Math.ceil(D / PART), cuts = [0];
  for (let i = 1; i < n; i++) cuts.push(await quietest(src, D * i / n));
  return cuts.map((c, i) => [c, cuts[i + 1] ?? D]);
}

export async function encodePart(src, a, b, onProgress = () => {}) {
  if (!src.pcm) return src.raw(a, b);
  const w = new Worker('enc-worker.js');
  const broken = new Promise((_, no) => { w.onerror = () => no(new Error('소리를 압축하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.')); }); broken.catch(() => {});
  const wait = () => Promise.race([broken, new Promise(ok => { w.onmessage = e => ok(e.data); })]);
  try {
    w.postMessage({ cmd: 'start' });
    for (let t = a; t < b - .01; t += BLOCK) {
      const pcm = await src.pcm(t, Math.min(b, t + BLOCK)), p = wait();
      w.postMessage({ pcm }, [pcm.buffer]); await p; onProgress(Math.min(1, (t + BLOCK - a) / (b - a)));
    }
    const p = wait(); w.postMessage({ cmd: 'end' }); return (await p).blob;
  } finally { w.terminate(); }
}
