import { parseTranscript, mergeLines, compare, parseGlossary, formatGlossary, applyRules, applyPatches, gaps, pickVoices, lineText, clock, norm } from './core.js';
import { openAudio, planParts, encodePart, cutMp3 } from './audio.js';
import { hasForms, parseForms, dateFromName, isMust, isEnglish, numbered, checkNumbers, makeBackup, readBackup, BASE, rawText } from './notes.js';
import { listen, suggestNames, checkKey, costWon, fillForm, minutes, askAbout, translate, MODELS } from './gemini.js';
import { mountDoc, minutesLines, toText, toHtml, saveBlob } from './doc.js';
import * as db from './store.js';

const $ = id => document.getElementById(id);
/** 글자는 항상 textContent로만 넣는다 */
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const toast = m => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), 2600); };
const day = id => new Date(id).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
let rec = null, live = null, busy = null, playing = -1, urls = [], tab = -1;

/* ---------- 목록 ---------- */
const pend = r => r.parts.flatMap(p => (p.lines || []).flatMap(l => l.toks.filter(t => t.k === 'diff' && !t.ok)));
const open = r => pend(r).length;
const must = r => pend(r).filter(t => t.must).length;
let all = [];
async function home() {
  $('audio').pause(); $('view').hidden = true; $('home').hidden = false; rec = null;
  $('setup').hidden = !!db.settings.get().key; all = await db.list(); $('find').hidden = !all.length; listing();
}
function listing() {
  const q = $('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean), has = s => { const x = s.toLowerCase(); return q.every(w => x.includes(w)); };
  const rows = all.flatMap(r => {
    if (!q.length) { const m = must(r), n = open(r); return [item(r, `${day(r.id)} · ${clock(r.duration)} · ${busy === r.id ? '변환 중' : r.parts.some(p => p.state !== 'done') ? '끝나지 않음' : m ? `꼭 확인 ${m}` : n ? `그 밖 ${n}` : '확인 끝'}`)]; }
    const hits = [...(has(r.name) ? [item(r, day(r.id))] : []),
      ...r.parts.flatMap(p => (p.lines || []).filter(l => has(lineText(l)) || has(l.ko || '')).map(l => item(r, `${clock(l.t)} ${lineText(l)}`, l.t))),
      ...(r.docs || []).flatMap((d, i) => d.lines.filter(l => has(l.x)).map(l => item(r, `${d.name}: ${l.x.trim()}`, null, i)))];
    return hits.length > 8 ? [...hits.slice(0, 8), el('li', { className: 'hint', textContent: `${r.name}에 ${hits.length - 8}개 더 있습니다. 낱말을 더 적어 좁혀 보세요.` })] : hits;
  });
  $('list').replaceChildren(...rows, ...(q.length && !rows.length ? [el('li', { className: 'hint', textContent: '찾는 말이 없습니다.' })] : []));
}
const item = (r, sub, at, doc) => el('li', {}, el('button', { onclick: async () => { await show(r.id, doc); if (at != null) { const e = [...document.querySelectorAll('.ln')].find(x => +x.dataset.t === at); e?.scrollIntoView({ block: 'center' }); e?.classList.add('on'); } } }, r.name, el('small', { textContent: sub })));
$('find').oninput = listing;

/* ---------- 변환 ---------- */
/** 변환 전에 한 번 묻는다. 양식과 번역은 지난번 선택을 기억한다 */
function options(name) {
  const s = db.settings.get(), D = $('sheet');
  return new Promise(done => {
    const form = el('select', { ariaLabel: '정리 양식' }, el('option', { value: '', textContent: '없음' }), ...s.forms.map(f => el('option', { value: f.name, textContent: f.name, selected: f.name === s.last.form })));
    const people = el('input', { type: 'text', placeholder: '예: 김 부장, 이 프로', ariaLabel: '참석자' }), topic = el('input', { type: 'text', placeholder: '예: 모듈 공급 협의', ariaLabel: '주제' });
    const tr = el('input', { type: 'checkbox', checked: !!s.last.tr });
    const end = v => { D.onclose = null; D.close(); done(v); };
    openSheet(el('h2', { textContent: '변환 전에' }), el('p', { className: 'hint', textContent: name }),
      el('p', { textContent: '녹취 원본과 회의록은 항상 만듭니다.' }), el('h3', { textContent: '더 만들 양식 (선택)' }), form, s.forms.length ? null : el('p', { className: 'hint', textContent: '설정에서 양식 파일을 불러오면 고를 수 있습니다.' }),
      el('h3', { textContent: '참석자와 주제 (선택)' }), el('div', { className: 'row' }, people), el('div', { className: 'row' }, topic), el('p', { className: 'hint', textContent: '적어 두면 화자 이름을 바로 고를 수 있고, 정리에도 들어갑니다.' }),
      el('label', { className: 'chk' }, tr, '영어로 말한 부분에 우리말 번역 붙이기'),
      el('div', { className: 'row' }, el('button', { textContent: '변환 시작', onclick: () => { const v = { form: form.value, tr: tr.checked }; db.settings.set({ last: v }); end({ ...v, people: people.value.split(/[,/]/).map(x => x.trim()).filter(Boolean), topic: topic.value.trim() }); } }), el('button', { className: 'ghost', textContent: '취소', onclick: () => end(null) })));
    D.onclose = () => done(null);
  });
}
async function start(file) {
  const cfg = db.settings.get();
  if (!cfg.key) { settings(); toast('먼저 API 키를 넣어 주세요.'); return; }
  if (busy) { toast('지금 변환 중인 녹음이 끝나면 시작해 주세요.'); return; }
  const want = await options(file.name); if (!want || busy) return;
  const id = Date.now(); busy = id; tab = -1; $('tabs').replaceChildren();
  $('home').hidden = true; $('view').hidden = false; $('text').replaceChildren(); $('warn').replaceChildren(); $('dock').hidden = true;
  $('name').textContent = file.name.replace(/\.[^.]+$/, ''); $('meta').textContent = ''; step(.02, '녹음을 읽는 중');
  try {
    const src = await openAudio(file);
    if (!(src.duration > .5)) throw new Error('녹음 길이가 0초입니다.');
    const plan = await planParts(src);
    const r = live = { id, name: file.name.replace(/\.[^.]+$/, ''), duration: src.duration, model: cfg.model, won: 0, want, docs: [], speakers: {}, parts: plan.map(([a, b]) => ({ a, b, state: 'wait' })) };
    if (!$('view').hidden && !rec) rec = r;
    await db.save(r);
    for (let i = 0; i < plan.length; i++) await db.saveAudio(id, i, await encodePart(src, ...plan[i], p => rec === r && step(.05 + .2 * (i + p) / plan.length, '보내기 좋게 압축하는 중')));
    await transcribe(r);
  } catch (e) { fail(e); } finally { busy = null; }
}
const fail = e => { $('progress').hidden = true; $('warn').replaceChildren(el('p', { className: 'w', textContent: e.message || '알 수 없는 문제가 생겼습니다.' })); };
const step = (p, m) => { $('progress').hidden = false; $('bar').style.width = p * 100 + '%'; $('step').textContent = m; };

async function transcribe(r) {
  busy = r.id; live = r;
  const cfg = db.settings.get(), todo = r.parts.map((p, i) => i).filter(i => r.parts[i].state !== 'done');
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  let done = 0; const total = todo.length * (cfg.twice ? 2 : 1), here = () => rec?.id === r.id;
  const tick = () => here() && step(.25 + .75 * done / total, `${cfg.twice ? '두 번 듣고 비교하는 중' : '받아쓰는 중'} (${done}/${total}) · 화면을 켜 두세요`);
  tick();
  const blobs = {};
  const ask = async (i, second, voices) => {
    const x = await listen({ ...cfg, model: r.model }, blobs[i], second, voices, r.want?.people.length).finally(() => { done++; tick(); });
    r.won += costWon(x.usage, r.model);
    const raw = parseTranscript(x.text); if (!raw.length) throw new Error('받아쓴 내용이 비어 있습니다.');
    return raw;
  };
  const settle = p => p.then(value => ({ value }), error => ({ error }));
  for (const i of todo) blobs[i] = await db.loadAudio(r.id, i);
  // 두 번째 듣기는 두 개씩 나란히, 첫 번째 듣기는 앞부분의 목소리를 넘겨주며 차례로 한다
  const second = {}, gate = [Promise.resolve(), Promise.resolve()];
  if (cfg.twice) todo.forEach((i, n) => { second[i] = settle(gate[n % 2].then(() => { if (!blobs[i]) throw 0; return ask(i, true); })); gate[n % 2] = second[i]; });
  r.voices ||= [];
  const finish = async (i, A, linked) => {
    const p = r.parts[i], B = cfg.twice ? await second[i] : {};
    try {
      if (!blobs[i]) throw new Error('저장된 소리가 없습니다. 녹음을 다시 골라 주세요.');
      const ok = [A.value, B.value].filter(Boolean).map(L => mergeLines(L)); if (!ok.length) throw A.error;
      let lines = applyRules(compare(ok[0], ok[1] || ok[0]), cfg.rules);
      p.raw = ok[0]; p.warn = gaps(ok[0], ok[1], p.b - p.a); p.group = A.value && linked ? 'all' : String(i);
      if (cfg.twice && !ok[1]) p.warn.push('두 번 중 한 번이 실패해 한 번만 들은 결과입니다. 갈린 곳 표시가 없습니다.');
      const terms = [...cfg.terms, ...(r.want?.people || []).map(term => ({ term, sound: '' }))];
      if (terms.length) {
        try { const s = await suggestNames(cfg, lines.map(lineText).join('\n'), terms); r.won += costWon(s.usage, 'flash'); lines = applyPatches(lines, s.patches, terms).lines; }
        catch { p.warn.push('용어집으로 이름을 고치는 단계는 건너뛰었습니다.'); }
      }
      p.lines = lines.map(l => ({ ...l, t: Math.min(p.a + l.t, p.b), toks: l.toks.map(t => t.k === 'diff' ? { ...t, must: isMust(t, terms) } : t) })); p.state = 'done'; delete p.err;
    } catch (e) { p.state = 'error'; p.err = e.message; }
    await db.save(r); if (here()) render();
  };
  const jobs = [];
  for (const i of todo) {
    const fresh = !r.voices.length && !r.parts.some(p => p.group === 'all'), linked = fresh || r.voices.length > 0;
    const A = blobs[i] ? await settle(ask(i, false, r.voices)) : { error: 0 };
    if (A.value && linked && r.parts.length > 1) {
      r.parts[i].group = 'all';
      for (const v of pickVoices(A.value, r.voices.map(q => q.s))) { const blob = cutMp3(blobs[i], v.a, v.b); if (blob?.size > 9000) r.voices.push({ s: v.s, blob }); }
    }
    jobs.push(finish(i, A, linked));
  }
  await Promise.all(jobs);
  if (r.parts.every(p => p.state === 'done')) { delete r.voices; await db.save(r); // 목소리 견본은 이 회의가 끝나면 지운다
    const say = m => here() && step(1, m);
    if (r.want?.tr && !r.tr) { say('우리말로 옮기는 중'); await addKorean(r).catch(e => toast('번역하지 못했습니다. ' + e.message)); }
    if (!r.docs?.some(d => d.name === BASE)) { say('회의록을 만드는 중'); await makeDoc(r, { name: BASE }).catch(e => toast('회의록을 만들지 못했습니다. 더보기에서 다시 할 수 있습니다. ' + e.message)); }
    const f = cfg.forms.find(x => x.name === r.want?.form);
    if (f && !r.docs?.some(d => d.name === f.name)) { say(`${f.name} 양식으로 정리하는 중`); await makeDoc(r, f).catch(e => toast('정리하지 못했습니다. 더보기에서 다시 할 수 있습니다. ' + e.message)); }
    if (cfg.autosave && !r.saved) { r.saved = true; await db.save(r); saveFiles(r); }
  }
  lock?.release(); busy = null; if (here()) { $('progress').hidden = true; render(); }
}

/* ---------- 정리 · 질문 · 번역 ---------- */
const rowsOf = r => r.parts.flatMap((p, pi) => (p.lines || []).map(l => ({ t: l.t, who: spkOf(r, pi, l.s), x: lineText(l), l }))).filter(o => o.x);
const metaOf = r => [`파일 이름: ${r.name}`, `녹음한 때: ${dateFromName(r.name) || '모름'}`, `길이: ${clock(r.duration)}`, r.want?.people.length ? `참석자: ${r.want.people.join(', ')}` : '', r.want?.topic ? `주제: ${r.want.topic}` : ''].filter(Boolean).join('\n');
function linked(r, data, rows) {
  return check(r, data.map(d => ({ x: String(d.text ?? '').replace(/\n+/g, ' ').trimEnd(), refs: (d.refs || []).map(n => n - 1) })), rows);
}
function check(r, lines, rows) {
  const given = metaOf(r) + ' ' + (dateFromName(r.name) || '').replace(/^20/, ''); // '26처럼 줄여 쓴 연도도 맞는 것으로 본다
  return checkNumbers(lines.map(l => ({ ...l, refs: l.refs.filter(n => rows[n]) })), rows, given).map(l => ({ ...l, refs: l.refs.map(n => rows[n].t) }));
}
async function makeDoc(r, f) {
  const rows = rowsOf(r), base = f.name === BASE, a = base ? await minutes(db.settings.get(), metaOf(r), numbered(rows)) : await fillForm(db.settings.get(), f, metaOf(r), numbered(rows));
  const when = [dateFromName(r.name), `(${clock(r.duration)})`].filter(Boolean).join(' ');
  const doc = { name: f.name, left: open(r), lines: base ? check(r, minutesLines(a.data, { when: dateFromName(r.name) ? when : '', people: r.want?.people.join(', ') }), rows) : linked(r, a.data, rows) };
  r.won += costWon(a.usage, 'flash'); r.docs = [...(r.docs || []).filter(d => d.name !== f.name), doc].sort((x, y) => (y.name === BASE) - (x.name === BASE));
  await db.save(r); if (rec?.id === r.id) { tab = r.docs.indexOf(doc); render(); }
}
const saveRaw = r => download(`${r.name}_녹취원본.txt`, '\uFEFF' + rawText(r, dateFromName(r.name)));
let src; // 내보내는 HTML 안에 함께 담을 화면 코드
const docSrc = async () => src ||= { js: await (await fetch('doc.js')).text(), css: await (await fetch('doc.css')).text() };
/** 변환이 끝나면 녹취 원본과 회의록을 늘 파일로 남긴다 */
async function saveFiles(r) {
  saveRaw(r); const s = await docSrc();
  (r.docs || []).forEach((d, i) => setTimeout(() => saveBlob(`${r.name}_${d.name}.html`, new Blob([toHtml(d, `${r.name}_${d.name}`, s)], { type: 'text/html' })), 800 * (i + 1)));
}
async function addKorean(r) {
  const rows = rowsOf(r).filter(o => isEnglish(o.x) && !o.l.ko);
  for (let i = 0; i < rows.length; i += 60) {
    const part = rows.slice(i, i + 60), a = await translate(db.settings.get(), part.map((o, n) => ({ n, x: o.x })), metaOf(r)); r.won += costWon(a.usage, 'flash');
    a.data.forEach(d => { if (part[d.n]) part[d.n].l.ko = d.ko; });
  }
  r.tr = true; await db.save(r); if (rec?.id === r.id) render();
}
/** 오래 걸리는 일을 하나씩, 진행 표시와 함께 */
async function work(msg, fn) {
  if (busy) return toast('지금 하는 작업이 끝나면 다시 눌러 주세요.');
  const r = rec; busy = r.id; live = r; close(); step(1, msg);
  try { await fn(r); } catch (e) { toast(e.message); } finally { busy = null; if (rec?.id === r.id) { $('progress').hidden = true; render(); } }
}
const listenTo = t => el('button', { className: 'tm', textContent: `▶ ${clock(t)}`, ariaLabel: `${clock(t)} 근거 듣기`, onclick: () => playAt(Math.max(0, t - 1)) });
const docLine = l => el('div', { className: 'dl' }, el('p', { textContent: l.x || ' ' }, ...(l.bad?.length ? [el('span', { className: 'bad', textContent: `녹취에 없는 숫자: ${l.bad.join(', ')}` })] : [])), l.refs.length ? listenTo(l.refs[0]) : null);
let later;
async function showDoc(d) {
  const r = rec, f = d.name === BASE ? { name: BASE } : db.settings.get().forms.find(x => x.name === d.name), box = el('div'); $('text').replaceChildren(box);
  const s = await docSrc().catch(() => null); if (rec !== r || !box.isConnected) return;
  mountDoc(box, d, { file: `${r.name}_${d.name}`, src: s, play: t => playAt(Math.max(0, t - 1)), onChange: () => { clearTimeout(later); later = setTimeout(() => db.save(r), 400); }, hint: '고친 내용은 자동으로 저장됩니다. ▶를 누르면 근거가 된 말을 듣습니다.', again: f ? () => work(`${f.name} 만드는 중`, q => makeDoc(q, f)) : null });
}
function askSheet() {
  const q = el('input', { type: 'text', placeholder: '예: 단가 얘기는 어떻게 됐어?', ariaLabel: '질문' }), out = el('div');
  const go = async e => {
    if (!q.value.trim()) return; e.target.disabled = true; out.replaceChildren(el('p', { className: 'hint', textContent: '찾는 중' }));
    const r = rec, rows = rowsOf(r);
    try { const a = await askAbout(db.settings.get(), q.value.trim(), metaOf(r), numbered(rows)); r.won += costWon(a.usage, 'flash'); db.save(r); out.replaceChildren(...linked(r, a.data, rows).map(docLine)); } catch (x) { out.replaceChildren(el('p', { className: 'w', textContent: x.message })); }
    e.target.disabled = false;
  };
  openSheet(el('h2', { textContent: '녹취에 질문하기' }), el('div', { className: 'row' }, q, el('button', { textContent: '묻기', onclick: go })), out, el('button', { className: 'ghost', textContent: '닫기', onclick: close }));
}

/* ---------- 결과 ---------- */
async function show(id, doc = -1) {
  rec = id === busy ? live : await db.load(id); if (!rec) return home();
  $('progress').hidden = rec.id !== busy;
  $('home').hidden = true; $('view').hidden = false; scrollTo(0, 0); tab = doc; playing = -1; urls.forEach(u => u && URL.revokeObjectURL(u)); urls = []; $('seek').max = rec.duration; $('seek').value = 0; $('now').textContent = '00:00'; render();
}
const who = (pi, s) => `${rec.parts[pi].group ?? pi}-${s}`; // 목소리를 맞춘 부분끼리는 이름을 함께 쓴다
const spkOf = (r, pi, s) => r.speakers[`${r.parts[pi].group ?? pi}-${s}`] || `화자${s}`;
const spk = (pi, s) => spkOf(rec, pi, s);
function render() {
  const n = open(rec), m = must(rec);
  $('name').textContent = rec.name;
  $('meta').textContent = `${clock(rec.duration)}${rec.won ? ` · 약 ${Math.max(1, Math.round(rec.won)).toLocaleString()}원` : ''}`;
  $('next').textContent = m ? `꼭 확인 ${m}` : n ? `그 밖 ${n}` : '확인 끝'; $('next').hidden = tab >= 0; $('next').disabled = !n; $('dock').hidden = !rec.parts.some(p => p.lines); $('seek').max = rec.duration;
  const W = [];
  rec.parts.forEach((p, i) => {
    const at = rec.parts.length > 1 ? `${clock(p.a)}~${clock(p.b)}: ` : '';
    (p.warn || []).forEach(w => W.push(el('p', { className: 'w', textContent: at + w })));
    if (p.state === 'error') W.push(el('p', { className: 'w', textContent: `${at}변환하지 못했습니다. ${p.err}` }));
  });
  if (busy !== rec.id && rec.parts.some(p => p.state !== 'done')) W.push(el('button', { textContent: '못 끝낸 부분 다시 변환', onclick: () => { if (busy) return toast('다른 녹음을 변환 중입니다.'); transcribe(rec); render(); } }));
  $('warn').replaceChildren(...W);
  const docs = rec.docs || []; if (tab >= docs.length) tab = -1;
  $('tabs').replaceChildren(...(docs.length ? ['녹취', ...docs.map(d => d.name)].map((x, i) => { const b = el('button', { textContent: x, onclick: () => { tab = i - 1; render(); scrollTo(0, 0); } }); b.setAttribute('aria-pressed', i - 1 === tab); return b; }) : []));
  $('view').classList.toggle('isdoc', tab >= 0);
  if (tab >= 0) { showDoc(docs[tab]); return; }
  $('text').replaceChildren(...rec.parts.flatMap((p, pi) => [
    rec.parts.length > 1 && p.lines ? el('p', { className: 'part', textContent: `${pi + 1}부 · ${clock(p.a)}부터${!pi ? '' : p.group === 'all' ? ' (목소리로 같은 사람을 맞췄습니다. 다르면 이름을 눌러 바꾸세요)' : ' (화자 번호가 앞부분과 다를 수 있습니다)'}` }) : null,
    ...(p.lines || []).map((l, li) => lineEl(p, pi, l, li)),
  ].filter(Boolean)));
}
function lineEl(p, pi, l, li) {
  const tx = el('p', { className: 'tx' });
  l.toks.forEach((t, ti) => {
    if (typeof t === 'string') { tx.append(t); return; }
    const act = e => { if (e.type === 'click' || e.key === 'Enter') sheet(p, l, ti); };
    if (t.k === 'diff' && !t.ok) tx.append(el('mark', { className: t.must ? 'must' : 'minor', textContent: t.x || '＋', tabIndex: 0, role: 'button', ariaLabel: `${t.must ? '꼭 확인' : '확인할 곳'}: ${t.x || '빠진 말'}`, onclick: act, onkeydown: act }));
    else if (t.x) tx.append(el('span', { className: t.k === 'fix' ? 'fix' : '', textContent: t.x, tabIndex: 0, role: 'button', onclick: act, onkeydown: act }));
  });
  const short = l.toks.map(t => typeof t === 'string' ? t : t.x || '＋').join('').length <= 12; // 짧은 맞장구는 한 줄로
  const d = el('div', { className: short ? 'ln short' : 'ln' },
    el('button', { className: 'tm', textContent: clock(l.t), ariaLabel: `${clock(l.t)}부터 듣기`, onclick: () => playAt(l.t) }),
    el('div', { className: 'hd' }, el('button', { className: 'sp', textContent: spk(pi, l.s), onclick: () => rename(pi, l) }), short ? tx : null, el('button', { className: 'ed', textContent: '고치기', onclick: () => edit(p, l) })), short ? null : tx, l.ko ? el('p', { className: 'ko', textContent: l.ko }) : null);
  d.dataset.t = l.t; return d;
}
const commit = async () => { await db.save(rec); const y = scrollY; render(); scrollTo(0, y); };
const close = () => $('sheet').close();
const openSheet = (...kids) => { $('sheet').replaceChildren(...kids.filter(Boolean)); if (!$('sheet').open) $('sheet').showModal(); };

/** 갈린 곳이나 고친 곳을 눌렀을 때 */
function sheet(p, l, ti) {
  const t = l.toks[ti], isFix = t.k === 'fix', flat = l.toks.map(x => typeof x === 'string' ? x : x.x).join('');
  // 줄 안에서의 위치로 재생 시점을 어림한다
  const before = l.toks.slice(0, ti).map(x => typeof x === 'string' ? x : x.x).join('').length, nx = p.lines[p.lines.indexOf(l) + 1]?.t ?? p.b;
  const at = Math.max(p.a, l.t + Math.max(0, Math.min(nx - l.t, flat.length / 5)) * before / Math.max(1, flat.length) - 2);
  const input = el('input', { type: 'text', value: '', placeholder: '직접 입력', ariaLabel: '직접 입력' });
  const learn = el('input', { type: 'checkbox' }), ctx = el('input', { type: 'text', placeholder: '근처에 이 말이 있을 때만 (선택, 쉼표로 구분)', ariaLabel: '문맥어', hidden: true });
  learn.onchange = () => { ctx.hidden = !learn.checked; };
  const pickIt = x => {
    const wrongs = isFix ? [] : [t.x, t.alt].filter(w => w && norm(w) !== norm(x) && !/\d/.test(w + x)); // 숫자는 외우지 않는다
    if (learn.checked && x && wrongs.length) { const s = db.settings.get(), c = ctx.value.split(',').map(v => v.trim()).filter(Boolean); db.settings.set({ rules: [...s.rules.filter(r => !wrongs.includes(r.wrong)), ...wrongs.map(wrong => ({ wrong, right: x, ctx: c }))] }); toast('다음 변환부터 자동으로 고칩니다.'); }
    l.toks[ti] = { ...t, k: 'diff', x, ok: true, alt: t.alt ?? t.from }; close(); commit();
  };
  const noLearn = isFix || /\d/.test((t.x || '') + (t.alt || ''));
  openSheet(
    el('h2', { textContent: isFix ? '용어집으로 고친 곳' : t.ok ? '확인한 곳' : '두 번 들은 결과가 다릅니다' }),
    el('p', { className: 'hint', textContent: isFix ? `처음 들은 말: ${t.from}` : '들어 보고 맞는 쪽을 고르세요.' }),
    el('button', { textContent: '이 부분 듣기', onclick: () => playAt(at) }),
    ...(isFix ? [el('button', { className: 'opt', onclick: () => pickIt(t.x) }, t.x, el('small', { textContent: '고친 말' })), el('button', { className: 'opt', onclick: () => pickIt(t.from) }, t.from, el('small', { textContent: '원래대로 되돌리기' }))]
      : [el('button', { className: 'opt', onclick: () => pickIt(t.x) }, t.x || '(말 없음)', el('small', { textContent: '첫 번째' })), el('button', { className: 'opt', onclick: () => pickIt(t.alt) }, t.alt || '(말 없음)', el('small', { textContent: '두 번째' }))]),
    el('div', { className: 'row' }, input, el('button', { textContent: '적용', onclick: () => input.value.trim() && pickIt(input.value.trim()) })),
    isFix ? null : el('button', { className: 'opt', textContent: '못 알아듣겠음', onclick: () => pickIt('[불명확]') }),
    noLearn ? null : el('label', { className: 'chk' }, learn, '고른 말을 기억해 다음부터 자동으로 고치기'), noLearn ? null : ctx,
    el('button', { className: 'ghost', textContent: '닫기', onclick: close }));
}
function edit(p, l) {
  const a = el('textarea', { value: l.toks.map(t => typeof t === 'string' ? t : t.x).join('').replace(/\s+/g, ' ').trim(), ariaLabel: '문장' });
  openSheet(el('h2', { textContent: '문장 고치기' }), el('div', { className: 'row' }, el('button', { className: 'plain', textContent: '듣기', onclick: () => playAt(l.t) })), a,
    el('p', { className: 'hint', textContent: '저장하면 이 문장의 노란 표시는 확인한 것으로 바뀝니다.' }),
    el('div', { className: 'row' }, el('button', { textContent: '저장', onclick: () => { if (l.toks.map(t => typeof t === 'string' ? t : t.x).join('') !== a.value.trim()) delete l.ko; l.toks = [a.value.trim()]; close(); commit(); } }), el('button', { className: 'ghost', textContent: '닫기', onclick: close })));
}
function rename(pi, l) {
  const g = who(pi, l.s), i = el('input', { type: 'text', value: rec.speakers[g] || '', placeholder: '이름', ariaLabel: '화자 이름' });
  const setName = v => { rec.speakers[g] = v; close(); commit(); };
  const same = rec.parts.flatMap((p, q) => p.lines && who(q, '') === who(pi, '') ? p.lines.map(x => x.s) : []), all = [...new Set(same)].sort((a, b) => a - b);
  const move = s => { l.s = s; close(); commit(); };
  openSheet(el('h2', { textContent: spk(pi, l.s) }), el('p', { className: 'hint', textContent: '이름을 정하면 이 사람의 말에 모두 적용됩니다.' }),
    el('div', { className: 'row' }, i, el('button', { textContent: '저장', onclick: () => setName(i.value.trim()) })),
    rec.want?.people.length ? el('div', { className: 'row' }, ...rec.want.people.map(n => el('button', { className: 'plain', textContent: n, onclick: () => setName(n) }))) : null,
    el('h3', { textContent: '이 말만 다른 사람으로' }),
    el('div', { className: 'row' }, ...all.filter(s => s !== l.s).map(s => el('button', { className: 'plain', textContent: spk(pi, s), onclick: () => move(s) })), el('button', { className: 'plain', textContent: '새 사람', onclick: () => move(String(Math.max(...all) + 1)) })),
    el('button', { className: 'ghost', textContent: '닫기', onclick: close }));
}
$('next').onclick = () => {
  let all = [...document.querySelectorAll('mark.must')]; if (!all.length) all = [...document.querySelectorAll('mark')]; if (!all.length) return;
  const m = all.find(x => x.getBoundingClientRect().top > innerHeight * .5) || all[0];
  m.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); m.focus({ preventScroll: true });
};

/* ---------- 재생 ---------- */
const au = $('audio');
async function playAt(t) {
  const i = Math.max(0, rec.parts.findLastIndex(p => p.a <= t)), id = rec.id;
  if (!urls[i]) { const b = await db.loadAudio(id, i); if (!b) return toast('저장된 소리가 없습니다.'); urls[i] = URL.createObjectURL(b); }
  if (playing !== i) { playing = i; au.src = urls[i]; await new Promise(r => { au.onloadedmetadata = au.onerror = r; }); }
  au.currentTime = Math.max(0, t - rec.parts[i].a); au.play().catch(() => toast('이 브라우저에서 소리를 재생하지 못했습니다.'));
}
const nowT = () => (rec?.parts[playing]?.a || 0) + au.currentTime;
au.ontimeupdate = () => { if (!rec) return; const t = nowT(); $('now').textContent = clock(t); $('seek').value = t; let cur; for (const e of document.querySelectorAll('.ln')) { e.classList.remove('on'); if (+e.dataset.t <= t) cur = e; } cur?.classList.add('on'); };
au.onplay = au.onpause = () => { $('play').textContent = au.paused ? '재생' : '멈춤'; };
au.onended = () => { if (rec && playing + 1 < rec.parts.length) playAt(rec.parts[playing + 1].a); };
$('play').onclick = () => playing < 0 ? playAt(+$('seek').value) : au.paused ? au.play() : au.pause();
$('seek').onchange = () => playAt(+$('seek').value);

/* ---------- 내보내기 ---------- */
$('more').onclick = () => {
  if (!rec) return home();
  const n = open(rec), doc = (rec.docs || [])[tab], fname = rec.name + (doc ? '_' + doc.name : '') + '.txt', forms = [...(rec.docs?.some(d => d.name === BASE) ? [] : [{ name: BASE }]), ...db.settings.get().forms];
  const body = () => doc ? toText(doc) : rec.parts.flatMap((p, pi) => p.lines ? p.lines.map(l => `[${clock(l.t)}] ${spk(pi, l.s)}: ${lineText(l)}${l.ko ? `\n${l.ko}` : ''}`) : [`[${clock(p.a)}~${clock(p.b)}] (변환하지 못한 구간)`]).join('\n\n');
  const file = () => new File(['\uFEFF' + body()], fname, { type: 'text/plain' });
  let sure = false;
  openSheet(el('h2', { textContent: doc ? doc.name : '녹취' }),
    doc ? null : el('button', { className: 'opt', textContent: '녹취에 질문하기', onclick: askSheet }),
    ...forms.filter(f => f.name !== doc?.name).map(f => el('button', { className: 'opt', textContent: `${f.name} 양식으로 정리`, onclick: () => work(`${f.name} 양식으로 정리하는 중`, r => makeDoc(r, f)) })),
    !doc && !rec.tr && rowsOf(rec).some(o => isEnglish(o.x)) ? el('button', { className: 'opt', textContent: '영어 부분에 우리말 번역 붙이기', onclick: () => work('우리말로 옮기는 중', addKorean) }) : null,
    el('h3', { textContent: '내보내기' }), rec.parts.some(p => p.raw) ? el('button', { className: 'opt', textContent: '녹취 원본 저장 (처음 받아쓴 그대로)', onclick: () => { saveRaw(rec); close(); } }) : null, n && !doc ? el('p', { className: 'hint', textContent: `확인하지 않은 ${n}곳은 낱말 뒤에 (?)를 붙입니다.` }) : null,
    doc ? null : el('button', { className: 'opt', textContent: '글 복사', onclick: async () => { await navigator.clipboard.writeText(body()); close(); toast('복사했습니다.'); } }),
    doc ? null : el('button', { className: 'opt', textContent: '확인하고 고친 녹취 저장', onclick: () => { const u = URL.createObjectURL(file()); el('a', { href: u, download: fname }).click(); setTimeout(() => URL.revokeObjectURL(u), 9e3); close(); } }),
    navigator.canShare?.({ files: [file()] }) ? el('button', { className: 'opt', textContent: '다른 앱으로 공유', onclick: () => { navigator.share({ files: [file()] }).catch(() => {}); close(); } }) : null,
    doc ? el('button', { className: 'danger', textContent: '이 정리만 지우기', onclick: () => { rec.docs.splice(tab, 1); tab = -1; close(); commit(); } }) : null,
    el('button', { className: 'danger', textContent: '이 녹취와 소리 지우기', onclick: async e => { if (busy === rec.id) return toast('변환이 끝난 뒤 지울 수 있습니다.'); if (!sure) { sure = true; e.target.textContent = '한 번 더 누르면 지웁니다'; return; } await db.remove(rec); close(); home(); } }),
    el('button', { className: 'ghost', textContent: '닫기', onclick: close }));
};

/* ---------- 용어집 가져오기 ---------- */
function importGlossary(text) {
  const c = db.settings.get(), g = parseGlossary(text), T = new Map(c.terms.map(t => [t.term, t])), R = new Map(c.rules.map(r => [r.wrong, r]));
  g.terms.forEach(t => T.set(t.term, t)); g.rules.forEach(r => R.set(r.wrong, r)); db.settings.set({ terms: [...T.values()], rules: [...R.values()] });
  toast(g.terms.length + g.rules.length ? `용어 ${g.terms.length}개, 고칠 말 ${g.rules.length}개를 가져왔습니다.` : '가져올 용어를 찾지 못했습니다.');
}
const isText = f => /^text\//.test(f.type) || /\.(tsv|txt|csv)$/i.test(f.name);
/** 녹음이면 변환을, 글이면 용어집 가져오기를 시작한다 */
const take = async f => isText(f) || /json/.test(f.type) ? importAny(await f.text()) : start(f);
/** 글을 보고 백업·양식·용어집을 가려 가져온다 */
async function importAny(text) {
  const b = readBackup(text);
  if (b) {
    const have = new Set((await db.list()).map(r => r.id)), fresh = b.recs.filter(r => !have.has(r.id)), s = db.settings.get();
    for (const r of fresh) await db.save(r);
    const mix = (a, c, k) => [...new Map([...(c || []), ...a].map(x => [x[k], x])).values()];
    db.settings.set({ terms: mix(s.terms, b.terms, 'term'), rules: mix(s.rules, b.rules, 'wrong').filter(r => Array.isArray(r.ctx)), forms: mix(s.forms, b.forms, 'name') });
    toast(`녹취 ${fresh.length}개를 되살렸습니다.`); if (!$('home').hidden) home(); return;
  }
  if (!hasForms(text)) return importGlossary(text);
  const s = db.settings.get(), M = new Map(s.forms.map(f => [f.name, f])), F = parseForms(text); F.forEach(f => M.set(f.name, f)); db.settings.set({ forms: [...M.values()] });
  toast(`양식 ${F.length}개를 가져왔습니다.`);
}
const download = (name, text, type = 'text/plain') => { const u = URL.createObjectURL(new Blob([text], { type })); el('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 9e3); };

/* ---------- 설정 ---------- */
function settings() {
  const s = db.settings.get(), D = $('settings');
  const key = el('input', { type: 'password', value: s.key, placeholder: 'AIza…', ariaLabel: 'API 키', autocomplete: 'off' });
  const model = el('select', { ariaLabel: '모델', onchange: () => db.settings.set({ model: model.value }) }, ...Object.entries(MODELS).map(([v, n]) => el('option', { value: v, textContent: n, selected: v === s.model })));
  const twice = el('input', { type: 'checkbox', checked: s.twice, onchange: () => db.settings.set({ twice: twice.checked }) });
  const count = el('p', { className: 'hint' }), show = () => { const c = db.settings.get(); count.textContent = `용어 ${c.terms.length}개 · 자동으로 고칠 말 ${c.rules.length}개`; }; show();
  const formList = el('div'), forms = () => { const F = db.settings.get().forms; formList.replaceChildren(...(F.length ? F.map(f => el('div', { className: 'row' }, el('span', { textContent: f.name }), el('button', { className: 'link', textContent: '보기', onclick: () => { const a = el('textarea', { value: f.body, ariaLabel: f.name, rows: 14 }); openSheet(el('h2', { textContent: f.name }), a, el('div', { className: 'row' }, el('button', { textContent: '저장', onclick: () => { db.settings.set({ forms: db.settings.get().forms.map(x => x.name === f.name ? { name: f.name, body: a.value.trim() } : x) }); close(); forms(); } }), el('button', { className: 'danger', textContent: '양식 지우기', onclick: () => { db.settings.set({ forms: db.settings.get().forms.filter(x => x.name !== f.name) }); close(); forms(); } }), el('button', { className: 'ghost', textContent: '닫기', onclick: close }))); } }))) : [el('p', { className: 'hint', textContent: '아직 없습니다.' })])); }; forms();
  const file = el('input', { type: 'file', accept: '.tsv,.txt,.json,text/*,application/json', multiple: true, ariaLabel: '용어집·양식·백업 파일', onchange: async () => {
    for (const f of [...file.files]) await importAny(await f.text()); file.value = ''; show(); forms();
  } });
  const add = el('textarea', { placeholder: '여기에 붙여넣기\n\n김민수, 한빛건설\n한빈 → 한빛 (건설, 계약)', ariaLabel: '용어 붙여넣기' });
  D.replaceChildren(el('h2', { textContent: '설정' }),
    el('h3', { textContent: '제미나이 API 키' }), el('p', { className: 'hint' }, '구글 AI Studio에서 만듭니다. 키는 이 기기에만 저장되고, 구글로만 전송됩니다. ', el('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener', textContent: '키 만들기' })),
    el('div', { className: 'row' }, key, el('button', { textContent: '저장', onclick: async e => { e.target.disabled = true; const m = await checkKey(key.value.trim()); e.target.disabled = false; if (m) return toast(m); db.settings.set({ key: key.value.trim() }); $('setup').hidden = true; toast('키를 저장했습니다.'); } })),
    el('p', { className: 'hint', textContent: '무료 키로 쓰면 녹음 내용이 구글의 제품 개선에 쓰일 수 있습니다. 업무 녹음은 결제를 설정한 키로 쓰세요.' }),
    el('h3', { textContent: '받아쓰기' }), model, el('label', { className: 'chk' }, twice, '두 번 듣고 비교하기 (비용 두 배, 틀린 곳을 찾기 쉬움)'), el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: s.autosave, onchange: e => db.settings.set({ autosave: e.target.checked }) }), '변환이 끝나면 녹취 원본과 회의록을 파일로 저장하기'),
    el('h3', { textContent: '파일 불러오기' }), el('p', { className: 'hint', textContent: '용어집, 정리 양식, 백업 파일을 알아서 구분합니다. 다른 앱에서 두번듣기로 공유해도 됩니다.' }), file,
    el('h3', { textContent: '정리 양식' }), formList,
    el('h3', { textContent: '용어집' }), count, el('p', { className: 'hint', textContent: '받아쓴 뒤 이름과 전문용어를 고칠 때 씁니다. 용어 목록은 제미나이로 전송됩니다.' }),
    add, el('p', { className: 'hint', textContent: '이름은 쉼표로 이어 적습니다. "잘못 들린 말 → 바른 말"은 자동으로 고치고, 괄호 안의 말이 근처에 있을 때만 고치게 할 수 있습니다.' }),
    el('div', { className: 'row' }, el('button', { textContent: '붙여넣은 용어 추가', onclick: () => { if (!add.value.trim()) return; importGlossary(add.value); add.value = ''; show(); } }), el('button', { className: 'plain', textContent: '용어집 내보내기', onclick: () => download('두번듣기_용어집.txt', '\uFEFF' + formatGlossary(db.settings.get())) })),
    el('button', { className: 'danger', textContent: '용어집 비우기', onclick: e => { if (e.target.dataset.sure) { db.settings.set({ terms: [], rules: [] }); show(); delete e.target.dataset.sure; e.target.textContent = '용어집 비우기'; } else { e.target.dataset.sure = 1; e.target.textContent = '한 번 더 누르면 비웁니다'; } } }),
    el('h3', { textContent: '백업' }), el('p', { className: 'hint', textContent: '녹취, 정리, 용어집, 양식을 파일 하나로 저장합니다. 소리와 API 키는 들어가지 않습니다.' }), el('button', { className: 'plain', textContent: '백업 파일 만들기', onclick: async () => download(`두번듣기_백업_${new Date().toISOString().slice(0, 10)}.json`, makeBackup(await db.list(), db.settings.get()), 'application/json') }),
    el('div', { className: 'row' }, el('button', { className: 'ghost', textContent: '닫기', onclick: () => D.close() })));
  if (!D.open) D.showModal();
}
$('open-settings').onclick = $('setup-go').onclick = settings; $('back').onclick = home;
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) take(f); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !$('home').hidden) take(f); });
addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });

(async () => {
  navigator.serviceWorker?.register('sw.js').catch(() => {}); navigator.storage?.persist?.();
  await home();
  if (new URLSearchParams(location.search).has('shared')) {
    history.replaceState(null, '', './');
    const c = await caches.open('dl-shared'), r = await c.match('shared');
    if (r) { await c.delete('shared'); take(new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || '공유한 녹음.m4a'), { type: r.headers.get('content-type') })); }
  }
})();
