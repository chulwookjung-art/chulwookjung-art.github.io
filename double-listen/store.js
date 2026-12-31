// 녹취와 압축한 소리는 이 기기의 브라우저 안에만 저장한다.
import { WAYS } from './gemini.js';
const open = () => new Promise((ok, no) => { const r = indexedDB.open('double-listen', 1); r.onupgradeneeded = () => { r.result.createObjectStore('rec', { keyPath: 'id' }); r.result.createObjectStore('audio'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let db;
const run = async (stores, mode, fn) => { db ||= await open(); return new Promise((ok, no) => { const tx = db.transaction(stores, mode), r = fn(tx); tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => no(tx.error || new Error('저장 공간이 부족합니다.')); }); };
export const save = rec => run(['rec'], 'readwrite', t => t.objectStore('rec').put(rec));
export const load = id => run(['rec'], 'readonly', t => t.objectStore('rec').get(id));
export const list = async () => (await run(['rec'], 'readonly', t => t.objectStore('rec').getAll())).sort((a, b) => b.id - a.id);
export const saveAudio = (id, i, blob) => run(['audio'], 'readwrite', t => t.objectStore('audio').put(blob, `${id}/${i}`));
export const loadAudio = (id, i) => run(['audio'], 'readonly', t => t.objectStore('audio').get(`${id}/${i}`));
export const remove = rec => run(['rec', 'audio'], 'readwrite', t => { t.objectStore('rec').delete(rec.id); rec.parts.forEach((_, i) => t.objectStore('audio').delete(`${rec.id}/${i}`)); });
const J = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
// 기본 용어집(앱에 들어 있음)과 내가 넣은 용어를 따로 둔다. 같은 말이면 내 것이 이긴다
let base = { terms: [], rules: [] };
export const setBase = g => { base = g; };
const over = (mine, all, k) => { const have = new Set(mine.map(x => x[k])); return [...all.filter(x => !have.has(x[k])), ...mine]; };
const same = (x, all, k) => all.some(y => y[k] === x[k] && (k === 'wrong' ? y.right === x.right && !!y.ask === !!x.ask && `${y.ctx}` === `${x.ctx}` : (!x.desc || x.desc === y.desc) && (!x.sound || x.sound === y.sound)));
export const settings = {
  /** 받아쓸 때 쓰는 값: 기본 용어집까지 합친 것 */
  get: () => { const s = settings.own(); return s.useBase ? { ...s, terms: over(s.terms, base.terms, 'term'), rules: over(s.rules, base.rules, 'wrong') } : s; },
  /** 내가 더한 것만 (기본 용어집에 이미 있는 말은 뺀다) */
  added: () => settings.extra(settings.own()),
  extra: g => ({ terms: g.terms.filter(x => !same(x, base.terms, 'term')), rules: g.rules.filter(x => !same(x, base.rules, 'wrong')) }),
  baseSize: () => base.terms.length,
  /** 이 기기에 저장된 값 그대로. 저장할 때는 늘 이것에 더한다 */
  own: () => { const s = { key: '', terms: [], rules: [], forms: [], last: {}, autosave: true, useBase: true, mode: '', ...J('dl', {}) }; const way = WAYS[s.way] ? s.way : s.model?.includes('pro') ? 'pro' : s.twice === false ? 'once' : 'mix', by = WAYS[way].by; return { ...s, way, model: by[0], second: by[1], twice: by.length > 1 }; }, // 예전 설정(모델, 두 번 듣기)도 읽는다
  set: p => localStorage.setItem('dl', JSON.stringify({ ...J('dl', {}), ...p })) };
