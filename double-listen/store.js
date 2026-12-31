// 녹취와 압축한 소리는 이 기기의 브라우저 안에만 저장한다.
import { FLASH } from './gemini.js';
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
export const settings = { get: () => ({ key: '', model: FLASH, twice: true, terms: [], rules: [], forms: [], last: {}, autosave: true, ...J('dl', {}) }), set: p => localStorage.setItem('dl', JSON.stringify({ ...J('dl', {}), ...p })) };
