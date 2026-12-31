import { plain, parseTranscript, mergeLines, compare, parseGlossary, formatGlossary, applyRules, applyPatches, gaps, pickVoices, lineText, bothText, splits, groupOf, setSide, choose, unchoose, whenSaid, clock, norm } from './core.js';
import { openAudio, planParts, encodePart, cutMp3 } from './audio.js';
import { hasForms, parseForms, dateFromName, isMust, isEnglish, numbered, checkNumbers, makeBackup, readBackup, BASE, rawText, claudeText, notGlossary } from './notes.js';
import { listen, suggestNames, checkKey, costWon, fillForm, minutes, askAbout, translate, decide, MODELS } from './gemini.js';
import { el, mountDoc, minutesLines, toText, toHtml, saveBlob, edited } from './doc.js';
import { about, perHour, won } from './about.js';
import * as db from './store.js';

const $ = id => document.getElementById(id);
const toast = m => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), 2600); };
const day = id => new Date(id).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
let rec = null, live = null, busy = null, playing = -1, urls = [], tab = -1;

const how = () => about($('about'), db.settings.get()); $('how').onclick = how;

/* ---------- 목록 ---------- */
const pend = r => r.parts.flatMap(p => (p.lines || []).flatMap(l => l.toks.filter(t => t.k === 'diff' && !t.ok)));
const open = r => pend(r).length;
const autos = r => r.parts.flatMap(p => (p.lines || []).flatMap(l => l.toks.filter(t => t.auto)));
const must = r => pend(r).filter(t => t.must).length;
let all = [];
async function home() {
  quiet(); await flush(); $('view').hidden = true; $('home').hidden = false; rec = null;
  $('setup').hidden = !!db.settings.get().key; all = await db.list(); $('find').hidden = !all.length; listing();
}
const seen = new WeakMap(), hay = l => seen.get(l) || (seen.set(l, [lineText(l).toLowerCase(), (l.ko || '').toLowerCase()]), seen.get(l)); // 찾기용 소문자 글
function listing() {
  const q = $('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean), has = x => q.every(w => x.includes(w));
  const rows = all.flatMap(r => {
    if (!q.length) { const P = pend(r), n = P.length, m = P.filter(t => t.must).length; return [() => item(r, `${day(r.id)} · ${clock(r.duration)} · ${busy === r.id ? '변환 중' : r.parts.some(p => p.state !== 'done') ? '끝나지 않음' : m ? `꼭 확인 ${m}` : n ? `그 밖 ${n}` : '확인 끝'}`)]; }
    const hits = [...(has(r.name.toLowerCase()) ? [() => item(r, day(r.id))] : []),
      ...r.parts.flatMap(p => (p.lines || []).filter(l => hay(l).some(has)).map(l => () => item(r, `${clock(l.t)} ${lineText(l)}`, l.t))),
      ...(r.docs || []).flatMap((d, i) => d.lines.filter(l => has(l.x.toLowerCase())).map(l => () => item(r, `${d.name}: ${l.x.trim()}`, null, i)))];
    return hits.length > 8 ? [...hits.slice(0, 8), () => el('li', { className: 'hint', textContent: `${r.name}에 ${hits.length - 8}개 더 있습니다. 낱말을 더 적어 좁혀 보세요.` })] : hits;
  });
  $('list').replaceChildren(...rows.map(f => f()), ...(q.length && !rows.length ? [el('li', { className: 'hint', textContent: '찾는 말이 없습니다.' })] : []));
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
    const tr = el('input', { type: 'checkbox', checked: !!s.last.tr }), easy = el('input', { type: 'checkbox' }); // 중요한 회의에 잘못 켜지지 않게 easy는 기억하지 않는다
    const end = v => { D.onclose = null; D.close(); done(v); };
    const go = only => { const v = { form: form.value, tr: tr.checked }; db.settings.set({ last: v }); end({ ...v, only, easy: easy.checked, people: people.value.split(/[,/]/).map(x => x.trim()).filter(Boolean), topic: topic.value.trim() }); };
    const full = choice('회의록까지 만들기', '', () => go(false), 'main'), text = choice('녹취록만 만들기', '', () => go(true));
    const price = () => { // 고른 대로 1시간 비용을 바로 보여 준다
      const p = { pro: s.model.includes('pro'), twice: s.twice, easy: easy.checked, form: form.value, tr: tr.checked };
      full.lastChild.textContent = `이동 중이거나 폰에서 바로 보고 보내야 할 때 · 1시간에 ${won(perHour(p))}`;
      text.lastChild.textContent = `클로드로 회의록을 만들 때. 회의록·양식·번역은 건너뜁니다 · 1시간에 ${won(perHour({ ...p, only: true }))}`;
    }; price(); form.onchange = tr.onchange = easy.onchange = price;
    openSheet(el('h2', { textContent: '변환 전에' }), el('p', { className: 'hint', textContent: name }),
      el('h3', { textContent: '더 만들 양식 (선택)' }), form, s.forms.length ? el('p', { className: 'hint', textContent: '정해진 보고 양식으로 내야 할 때만 고르세요. 기본 회의록은 따로 만듭니다.' }) : el('p', { className: 'hint', textContent: '설정에서 양식 파일을 불러오면 고를 수 있습니다.' }),
      el('h3', { textContent: '참석자와 주제 (선택)' }), el('div', { className: 'row' }, people), el('div', { className: 'row' }, topic), el('p', { className: 'hint', textContent: '적어 두면 화자 이름을 바로 고를 수 있고, 정리에도 들어갑니다.' }),
      el('label', { className: 'chk' }, tr, '영어로 말한 부분에 우리말 번역 붙이기'), el('p', { className: 'hint', textContent: '해외 업체와 영어로 회의했을 때 켜세요.' }),
      s.twice ? el('label', { className: 'chk' }, easy, '두 번 듣고 서로 다르게 들린 부분은 AI가 맞는 쪽을 고르기') : null, s.twice ? el('p', { className: 'hint', textContent: '켜면 직접 듣고 고르는 일을 건너뜁니다. 가벼운 회의에 알맞습니다. 금액·날짜·계약이 걸린 회의는 끄고 직접 들어 보세요. 녹취록만 만들면 클로드가 대신 고릅니다.' }) : null,
      el('h3', { textContent: '어디까지 만들까요?' }),
      full, text, el('button', { className: 'link', textContent: '처리 과정·비용·정보 보호 보기', onclick: how }),
      el('div', { className: 'row' }, el('button', { className: 'ghost', textContent: '취소', onclick: () => end(null) })));
    D.onclose = () => done(null);
  });
}
async function start(file) {
  const cfg = db.settings.get();
  if (!cfg.key) { settings(); toast('먼저 API 키를 넣어 주세요.'); return; }
  if (busy) { toast('지금 변환 중인 녹음이 끝나면 시작해 주세요.'); return; }
  const want = await options(file.name); if (!want || busy) return;
  const id = Date.now(); busy = id; tab = -1; quiet(); $('tabs').replaceChildren();
  $('home').hidden = true; $('view').hidden = false; $('text').replaceChildren(); $('warn').replaceChildren(); $('dock').hidden = true;
  $('name').textContent = file.name.replace(/\.[^.]+$/, ''); $('meta').textContent = ''; step(.02, '녹음을 읽는 중');
  try {
    let src = await openAudio(file);
    if (!(src.duration > .5)) throw new Error('녹음 길이가 0초입니다.');
    const plan = await planParts(src);
    const r = live = { id, name: file.name.replace(/\.[^.]+$/, ''), duration: src.duration, model: cfg.model, won: 0, want, docs: [], speakers: {}, parts: plan.map(([a, b]) => ({ a, b, state: 'wait' })) };
    if (!$('view').hidden && !rec) rec = r;
    await db.save(r);
    for (let i = 0; i < plan.length; i++) await db.saveAudio(id, i, await encodePart(src, ...plan[i], p => rec === r && step(.05 + .2 * (i + p) / plan.length, '보내기 좋게 압축하는 중')));
    src = null; // 풀어 둔 소리(1시간에 약 230MB)를 비운다
    await transcribe(r);
  } catch (e) { if (!$('view').hidden && (!rec || rec.id === id)) fail(e); else toast(e.message); } finally { busy = null; }
}
const fail = e => { $('progress').hidden = true; $('warn').replaceChildren(el('p', { className: 'w', textContent: e.message || '알 수 없는 문제가 생겼습니다.' })); };
const step = (p, m) => { $('progress').hidden = false; $('bar').style.width = p * 100 + '%'; $('step').textContent = m; };

async function transcribe(r) {
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  try { await hold(r, listenAll); } finally { lock?.release(); }
}
/** 오래 걸리는 일은 한 번에 하나만. 끝나면 진행 표시를 걷고 다시 그린다 */
async function hold(r, fn) {
  busy = r.id; live = r;
  try { await fn(r); } finally { busy = null; if (rec?.id === r.id) { $('progress').hidden = true; render(); } }
}
async function listenAll(r) {
  const cfg = db.settings.get(), todo = r.parts.map((p, i) => i).filter(i => r.parts[i].state !== 'done');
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
      const both = compare(ok[0], ok[1] || ok[0]); let lines = applyRules(both || compare(ok[0], ok[0]), cfg.rules);
      p.once = !cfg.twice; p.raw = ok[0]; p.warn = gaps(ok[0], ok[1], p.b - p.a); p.group = A.value && linked ? 'all' : String(i);
      if (cfg.twice && !ok[1]) p.warn.push('두 번 중 한 번이 실패해 한 번만 들은 결과입니다. 갈린 곳 표시가 없습니다.');
      if (!both) p.warn.push('두 번 들은 결과가 너무 달라 비교하지 못했습니다. 첫 번째 결과만 보여 드리니 주의해서 확인하세요.');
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
    const linked = r.voices.length > 0 || !r.parts.some(p => p.group === 'all');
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
    const only = r.want?.only;
    if (!only && r.want?.easy && open(r)) { say('다르게 들린 부분을 고르는 중'); await pickAll(r).catch(e => toast('다르게 들린 부분을 고르지 못해 노란 표시로 남겼습니다. ' + e.message)); }
    if (!only && r.want?.tr && untold(r).length) { say('우리말로 옮기는 중'); await addKorean(r).catch(e => toast('번역하지 못했습니다. ' + e.message)); }
    if (!only && !r.docs?.some(d => d.name === BASE)) { say('회의록을 만드는 중'); await makeDoc(r, { name: BASE }).catch(e => toast('회의록을 만들지 못했습니다. 더보기에서 다시 할 수 있습니다. ' + e.message)); }
    const f = cfg.forms.find(x => x.name === r.want?.form);
    if (!only && f && !r.docs?.some(d => d.name === f.name)) { say(`${f.name} 양식으로 정리하는 중`); await makeDoc(r, f).catch(e => toast('정리하지 못했습니다. 더보기에서 다시 할 수 있습니다. ' + e.message)); }
    if (cfg.autosave && !r.saved) { r.saved = true; await db.save(r); saveFiles(r); }
  }
}

/* ---------- 정리 · 질문 · 번역 ---------- */
const rowsOf = r => r.parts.flatMap((p, pi) => (p.lines || []).map(l => ({ t: l.t, who: spkOf(r, pi, l.s), x: lineText(l), l }))).filter(o => o.x);
const metaOf = r => [`파일 이름: ${r.name}`, `녹음한 때: ${dateFromName(r.name) || '모름'}`, `길이: ${clock(r.duration)}`, r.want?.people.length ? `참석자: ${r.want.people.join(', ')}` : '', r.want?.topic ? `주제: ${r.want.topic}` : ''].filter(Boolean).join('\n');
function linked(r, data, rows) {
  return check(r, data.map(d => ({ x: String(d.text ?? '').replace(/\n+/g, ' ').trimEnd(), refs: (d.refs || []).map(n => n - 1) })), rows);
}
function check(r, lines, rows) {
  const day = dateFromName(r.name) || '', given = [day, day.replace(/^20/, ''), r.want?.topic, ...(r.want?.people || [])].join(' '); // 길이나 파일 이름의 숫자는 근거로 치지 않는다. // '26처럼 줄여 쓴 연도도 맞는 것으로 본다
  return checkNumbers(lines.map(l => ({ ...l, refs: l.refs.filter(n => rows[n]) })), rows, given).map(l => ({ ...l, refs: l.refs.map(n => rows[n].t) }));
}
async function makeDoc(r, f) {
  const rows = rowsOf(r), base = f.name === BASE, a = base ? await minutes(db.settings.get(), metaOf(r), numbered(rows)) : await fillForm(db.settings.get(), f, metaOf(r), numbered(rows));
  // 용어집에 뜻을 적어 둔 말은 AI 설명 대신 그 뜻을 쓴다
  if (base) { const mine = new Map(db.settings.get().terms.filter(t => t.desc).map(t => [norm(t.term), t.desc])); a.data.terms = (a.data.terms || []).map(t => ({ ...t, desc: mine.get(norm(t.term || '')) || t.desc })); }
  const doc = { name: f.name, left: open(r), auto: autos(r).length, lines: base ? check(r, minutesLines(a.data, { when: dateFromName(r.name), people: r.want?.people.join(', ') }), rows) : linked(r, a.data, rows) };
  r.won += costWon(a.usage, 'flash'); r.docs = [...(r.docs || []).filter(d => d.name !== f.name), doc].sort((x, y) => (y.name === BASE) - (x.name === BASE));
  await db.save(r); if (rec?.id === r.id) { tab = r.docs.indexOf(doc); render(); }
}
/** 갈린 곳의 두 결과를 함께 담아 클로드로 넘긴다. 공유할 수 없는 기기에서는 파일로 저장한다 */
async function toClaude(r) {
  const at = p => r.parts.length > 1 ? `${clock(p.a)}~${clock(p.b)} ` : '', own = i => i > 0 && r.parts[i].group !== 'all', part = new Map(r.parts.flatMap((p, i) => (p.lines || []).map(l => [l, i])));
  const warn = r.parts.flatMap((p, i) => [...(p.warn || []), ...((p.lines || []).some(l => l.toks.some(t => t.auto)) ? ['AI가 앞뒤 내용으로 고른 말이 섞여 있어 확정된 것은 아님'] : []), ...(p.once ? ['한 번만 들은 결과라 틀린 곳이 표시되어 있지 않음'] : []), ...(p.lines ? own(i) ? [`화자 번호가 앞부분과 다를 수 있어 '${i + 1}부-'를 붙임`] : [] : ['변환하지 못한 구간'])].map(w => at(p) + w));
  if (r.want?.easy && open(r)) warn.unshift('가벼운 회의임. 갈린 곳은 묻지 말고 앞뒤로 보아 가능성이 높은 쪽으로 골라 정리할 것');
  const name = o => { const i = part.get(o.l); return own(i) && !r.speakers[who(r, i, o.l.s)] ? `${i + 1}부-${o.who}` : o.who; };
  const text = claudeText({ name: r.name, when: dateFromName(r.name), duration: r.duration, people: r.want?.people, topic: r.want?.topic, warn }, rowsOf(r).map(o => ({ ...o, who: name(o), x: bothText(o.l) })));
  const file = new File(['\uFEFF' + text], `${r.name}_녹취록.txt`, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
  saveBlob(file.name, file); toast('녹취록을 파일로 저장했습니다. 클로드에 올려 주세요.');
}
const saveRaw = r => download(`${r.name}_녹취원본.txt`, '\uFEFF' + rawText(r, dateFromName(r.name)));
let src; // 내보내는 HTML 안에 함께 담을 화면 코드
const docSrc = () => src ||= Promise.all(['doc.js', 'doc.css'].map(async f => (await fetch(f)).text())).then(([js, css]) => ({ js, css })).catch(e => { src = null; throw e; });
/** 변환이 끝나면 녹취 원본과 회의록을 늘 파일로 남긴다 */
async function saveFiles(r) {
  saveRaw(r); const s = await docSrc();
  (r.docs || []).forEach((d, i) => setTimeout(() => saveBlob(`${r.name}_${d.name}.html`, new Blob([toHtml(d, `${r.name}_${d.name}`, s)], { type: 'text/html' })), 800 * (i + 1)));
}
const untold = r => rowsOf(r).filter(o => isEnglish(o.x) && !o.l.ko);
/** 갈린 곳을 앞뒤 내용으로 골라 채운다. 고른 곳은 표시해 두고 되돌릴 수 있다 */
async function pickAll(r, skipMust) {
  for (const p of r.parts) {
    const G = p.lines ? splits(p.lines, skipMust) : [];
    for (let i = 0; i < G.length; i += 60) {
      const part = G.slice(i, i + 60), a = await decide(db.settings.get(), part.map((g, n) => ({ n, line: g.line, a: g.a, b: g.b })), metaOf(r)); r.won += costWon(a.usage, 'flash');
      const pick = new Map(a.data.map(d => [d.n, d.pick])); part.forEach((g, n) => { if (pick.has(n)) choose(g.group, pick.get(n) === 'b' ? 2 : 1); }); await db.save(r); // 답이 빠진 곳은 표시로 남긴다
    }
  }
}
function pickSheet() {
  const n = open(rec), m = must(rec), A = autos(rec).length, note = rec.docs?.length ? ' 회의록에 반영하려면 회의록의 다시 만들기를 누르세요.' : '';
  const go = skip => work('다르게 들린 부분을 고르는 중', async r => { const was = autos(r).length; await pickAll(r, skip); toast(`${autos(r).length - was}곳을 골랐습니다.${note}`); });
  openSheet(el('h2', { textContent: '다르게 들린 부분, AI에게 맡기기' }), el('p', { className: 'hint', textContent: '두 번 들었을 때 서로 다르게 들린 부분입니다. AI가 앞뒤 내용을 보고 맞을 가능성이 높은 쪽을 고릅니다. 고른 말에는 점선이 남고, 누르면 직접 듣고 바꿀 수 있습니다.' }),
    m && n > m ? choice(`중요한 ${m}곳만 남기고 고르기`, '숫자·이름·날짜는 직접 듣고, 나머지 사소한 차이는 건너뛸 때', () => go(true), 'main') : null,
    n ? choice(`${n}곳 모두 고르기`, m ? `가벼운 회의일 때. 숫자·이름 ${m}곳도 AI가 고르므로 틀릴 수 있습니다` : '남은 곳은 숫자나 이름이 아닌 사소한 차이입니다', () => go(false)) : null,
    A ? choice(`AI가 고른 ${A}곳 되돌리기`, '직접 듣고 고르고 싶을 때', () => { rec.parts.forEach(p => unchoose(p.lines || [])); close(); commit(); }) : null, closeBtn());
}
async function addKorean(r) {
  const rows = untold(r);
  for (let i = 0; i < rows.length; i += 60) {
    const part = rows.slice(i, i + 60), a = await translate(db.settings.get(), part.map((o, n) => ({ n, x: o.x })), metaOf(r)); r.won += costWon(a.usage, 'flash');
    a.data.forEach(d => { if (part[d.n]) part[d.n].l.ko = d.ko; });
  }
  await db.save(r); if (rec?.id === r.id) render();
}
/** 오래 걸리는 일을 하나씩, 진행 표시와 함께 */
async function work(msg, fn) {
  if (busy) return toast('지금 하는 작업이 끝나면 다시 눌러 주세요.');
  close(); step(1, msg); await hold(rec, fn).catch(e => toast(e.message));
}
/** 이름과 '언제 쓰는지' 한 줄이 함께 있는 단추 */
const choice = (name, why, onclick, cls = '') => el('button', { className: `opt ${cls}`, onclick }, name, el('small', { textContent: why }));
const listenTo = t => el('button', { className: 'tm', textContent: `▶ ${clock(t)}`, ariaLabel: `${clock(t)} 근거 듣기`, onclick: () => playAt(Math.max(0, t - 1)) });
const docLine = l => el('div', { className: 'dl' }, el('p', { textContent: l.x || ' ' }, ...(l.bad?.length ? [el('span', { className: 'bad', textContent: `녹취에 없는 숫자: ${l.bad.join(', ')}` })] : [])), l.refs.length ? listenTo(l.refs[0]) : null);
// 회의록을 고치면 잠시 모았다가 저장한다. 화면을 떠날 때는 바로 저장하고, 지울 때는 버린다
let later, unsaved = null;
const flush = async () => { clearTimeout(later); const r = unsaved; unsaved = null; if (r) await db.save(r); };
/** 손댄 문서를 덮어쓰기 전에는 묻는다 */
const remake = f => { const old = rec.docs?.find(d => d.name === f.name); if (old && edited(old) && !confirm(`${f.name}에서 고친 내용과 코멘트가 사라집니다. 다시 만들까요?`)) return; work(`${f.name} 만드는 중`, r => makeDoc(r, f)); };
async function showDoc(d) {
  const r = rec, f = d.name === BASE ? { name: BASE } : db.settings.get().forms.find(x => x.name === d.name), box = el('div'); $('text').replaceChildren(box);
  const s = await docSrc().catch(() => null); if (rec !== r || !box.isConnected) return;
  mountDoc(box, d, { file: `${r.name}_${d.name}`, src: s, onChange: () => { unsaved = r; clearTimeout(later); later = setTimeout(flush, 400); }, hint: '글은 두 번, 담당과 기한은 한 번 누르면 고칩니다. 말풍선은 코멘트입니다. 앱 안에서는 자동으로 저장됩니다.', again: f ? () => remake(f) : null });
}
function askSheet() {
  const q = el('input', { type: 'text', placeholder: '예: 단가 얘기는 어떻게 됐어?', ariaLabel: '질문' }), out = el('div');
  const go = async e => {
    if (!q.value.trim()) return; e.target.disabled = true; out.replaceChildren(el('p', { className: 'hint', textContent: '찾는 중' }));
    const r = rec, rows = rowsOf(r);
    try { const a = await askAbout(db.settings.get(), q.value.trim(), metaOf(r), numbered(rows)); r.won += costWon(a.usage, 'flash'); if (rec === r) db.save(r); out.replaceChildren(...linked(r, a.data, rows).map(docLine)); } catch (x) { out.replaceChildren(el('p', { className: 'w', textContent: x.message })); }
    e.target.disabled = false;
  };
  openSheet(el('h2', { textContent: '녹취에 질문하기' }), el('div', { className: 'row' }, q, el('button', { textContent: '묻기', onclick: go })), out, closeBtn());
}

/* ---------- 결과 ---------- */
async function show(id, doc = -1) {
  await flush();
  rec = id === busy ? live : await db.load(id); if (!rec) return home();
  $('progress').hidden = rec.id !== busy;
  $('home').hidden = true; $('view').hidden = false; scrollTo(0, 0); tab = doc; quiet(); render();
}
const who = (r, pi, s) => `${r.parts[pi].group ?? pi}-${s}`; // 목소리를 맞춘 부분끼리는 이름을 함께 쓴다
const spkOf = (r, pi, s) => r.speakers[who(r, pi, s)] || `화자${s}`;
const spk = (pi, s) => spkOf(rec, pi, s);
/** 아래쪽 단추: 남은 곳의 수 */
function foot() {
  const n = open(rec), m = must(rec);
  $('next').textContent = m ? `꼭 확인 ${m}` : n ? `그 밖 ${n}` : '확인 끝'; $('next').hidden = tab >= 0; $('next').disabled = !n; $('dock').hidden = tab >= 0 || !rec.parts.some(p => p.lines); $('seek').max = rec.duration;
}
function render() {
  $('name').textContent = rec.name;
  $('meta').textContent = `${clock(rec.duration)}${rec.won ? ` · 약 ${Math.max(1, Math.round(rec.won)).toLocaleString()}원` : ''}`;
  foot();
  const W = [];
  rec.parts.forEach((p, i) => {
    const at = rec.parts.length > 1 ? `${clock(p.a)}~${clock(p.b)}: ` : '';
    (p.warn || []).forEach(w => W.push(el('p', { className: 'w', textContent: at + w })));
    if (p.state === 'error') W.push(el('p', { className: 'w', textContent: `${at}변환하지 못했습니다. ${p.err}` }));
  });
  if (busy !== rec.id && rec.parts.some(p => p.state !== 'done')) W.push(el('button', { textContent: '못 끝낸 부분 다시 변환', onclick: () => { if (busy) return toast('다른 녹음을 변환 중입니다.'); transcribe(rec).catch(e => toast(e.message)); render(); } }));
  if (busy !== rec.id && rec.want?.only && !rec.docs?.length && rec.parts.some(p => p.lines)) W.push(el('div', { className: 'row' }, el('button', { textContent: '클로드로 보내기', onclick: () => toClaude(rec) }), el('p', { className: 'hint', textContent: '공유 목록에서 Claude를 고르세요. 확인하지 않은 곳은 두 결과를 함께 보냅니다.' })));
  $('warn').replaceChildren(...W);
  const docs = rec.docs || []; if (tab >= docs.length) tab = -1;
  $('tabs').replaceChildren(...(docs.length ? ['녹취', ...docs.map(d => d.name)].map((x, i) => { const b = el('button', { textContent: x, onclick: () => { tab = i - 1; render(); scrollTo(0, 0); } }); b.setAttribute('aria-pressed', i - 1 === tab); return b; }) : []));
  $('view').classList.toggle('isdoc', tab >= 0);
  if (tab >= 0) { showDoc(docs[tab]); return; }
  if (open(rec)) $('warn').append(el('p', { className: 'hint', textContent: '노란 곳은 두 번 들었을 때 서로 다르게 들린 부분입니다. 누르면 그 부분을 듣고, 둘 중에 고르거나 직접 적을 수 있습니다. 아래 단추를 누르면 숫자·이름처럼 틀리면 안 되는 곳부터 차례로 보여 줍니다.' }));
  if (open(rec) || autos(rec).length) $('warn').append(el('button', { className: 'plain', textContent: open(rec) ? `다르게 들린 ${open(rec)}곳, AI에게 맡기기` : `AI가 고른 곳 ${autos(rec).length}`, onclick: () => busy ? toast('변환이 끝난 뒤 누를 수 있습니다.') : pickSheet() }));
  $('text').replaceChildren(...rec.parts.flatMap((p, pi) => [
    rec.parts.length > 1 && p.lines ? el('p', { className: 'part', textContent: `${pi + 1}부 · ${clock(p.a)}부터${!pi ? '' : p.group === 'all' ? ' (목소리로 같은 사람을 맞췄습니다. 다르면 이름을 눌러 바꾸세요)' : ' (화자 번호가 앞부분과 다를 수 있습니다)'}` }) : null,
    ...(p.lines || []).map(l => lineEl(p, pi, l)),
  ].filter(Boolean)));
}
const nodes = new WeakMap(); // 줄 → 화면 조각
function lineEl(p, pi, l) {
  const tx = el('p', { className: 'tx' });
  l.toks.forEach((t, ti) => {
    if (typeof t === 'string') { tx.append(t); return; }
    const act = e => { if (e.type === 'click' || e.key === 'Enter') sheet(p, l, ti); };
    if (t.k === 'diff' && !t.ok) tx.append(el('mark', { className: t.must ? 'must' : 'minor', textContent: t.x || '＋', tabIndex: 0, role: 'button', ariaLabel: `${t.must ? '꼭 확인' : '확인할 곳'}: ${t.x || '빠진 말'}`, onclick: act, onkeydown: act }));
    else if (t.x || t.auto) tx.append(el('span', { className: t.k === 'fix' ? 'fix' : t.auto ? 'auto' : '', textContent: t.x || '＋', tabIndex: 0, role: 'button', onclick: act, onkeydown: act }));
  });
  const short = l.toks.map(t => typeof t === 'string' ? t : t.x || '＋').join('').length <= 12; // 짧은 맞장구는 한 줄로
  const d = el('div', { className: short ? 'ln short' : 'ln' },
    el('button', { className: 'tm', textContent: clock(l.t), ariaLabel: `${clock(l.t)}부터 듣기`, onclick: () => playAt(l.t) }),
    el('div', { className: 'hd' }, el('button', { className: 'sp', textContent: spk(pi, l.s), onclick: () => rename(pi, l) }), short ? tx : null, el('button', { className: 'ed', textContent: '고치기', onclick: () => edit(p, l) })), short ? null : tx, l.ko ? el('p', { className: 'ko', textContent: l.ko }) : null);
  d.dataset.t = d.at = l.t; nodes.set(l, d); return d;
}
const commit = async () => { await db.save(rec); const y = scrollY; render(); scrollTo(0, y); };
/** 한 줄만 바뀌었을 때: 전체를 다시 그리지 않고 그 줄만 바꾼다 */
const commitLine = async (p, l) => {
  const r = rec, old = nodes.get(l); if (tab >= 0 || !old?.isConnected) return commit();
  old.replaceWith(lineEl(p, r.parts.indexOf(p), l)); foot(); await db.save(r);
};
const close = () => $('sheet').close(), closeBtn = () => el('button', { className: 'ghost', textContent: '닫기', onclick: close });
const openSheet = (...kids) => { $('sheet').replaceChildren(...kids.filter(Boolean)); if (!$('sheet').open) $('sheet').showModal(); };

/** 갈린 곳이나 고친 곳을 눌렀을 때 */
function sheet(p, l, ti) {
  const t = l.toks[ti], isFix = t.k === 'fix', flat = plain(l.toks);
  // 줄 안에서의 위치로 재생 시점을 어림한다
  const before = plain(l.toks.slice(0, ti)).length, nx = p.lines[p.lines.indexOf(l) + 1]?.t ?? p.b;
  const mid = whenSaid(l, before, flat.length, nx);
  // 앞뒤 5초만 들려주고 멈춘다. 자리는 어림한 값이라 5초씩 옮길 수 있다
  let from = Math.max(p.a, mid - 5); const span = el('p', { className: 'hint' }), hear = by => { from = Math.max(p.a, Math.min(Math.max(p.a, p.b - 3), from + by)); const to = Math.min(p.b, from + 10 + Math.min(5, (t.x || '').length / 5)); span.textContent = `${clock(from)}~${clock(to)}을 들려줍니다. 원하는 말이 없으면 5초씩 옮겨 보세요.`; if (by != null) playAt(from, to); };
  span.textContent = '이 말의 앞뒤 5초를 들려주고 멈춥니다.';
  const input = el('input', { type: 'text', value: '', placeholder: '들은 말을 직접 입력', ariaLabel: '직접 입력' });
  const learn = el('input', { type: 'checkbox' }), ctx = el('input', { type: 'text', placeholder: '근처에 이 말이 있을 때만 (선택, 쉼표로 구분)', ariaLabel: '문맥어', hidden: true });
  learn.onchange = () => { ctx.hidden = !learn.checked; };
  // 창을 연 사이 AI가 골라 자리가 바뀌어도, 화면에 보이는 말이 그대로 저장되게 몇 번째 결과인지를 함께 넘긴다
  const cur = t.side || 1, X = t.x, ALT = t.alt;
  const pickIt = (x, sure = true, side = 0) => {
    const wrongs = isFix ? [] : [t.x, t.alt].filter(w => w && norm(w) !== norm(x) && !/\d/.test(w + x)); // 숫자는 외우지 않는다
    if (x !== t.x) delete l.ko;
    if (learn.checked && wrongs.some(w => norm(w).length < 2) && !ctx.value.trim()) return toast('한 글자는 다른 말까지 바꿀 수 있어, 근처에 있을 말을 함께 적어야 합니다.');
    if (sure && learn.checked && x && wrongs.length) { const s = db.settings.get(), c = ctx.value.split(',').map(v => v.trim()).filter(Boolean); db.settings.set({ rules: [...s.rules.filter(r => !wrongs.includes(r.wrong)), ...wrongs.map(wrong => ({ wrong, right: x, ctx: c }))] }); toast('다음 변환부터 자동으로 고칩니다.'); }
    if (side) { const g = groupOf(p.lines, t); setSide(g, side); close(); return g.length > 1 ? commit() : commitLine(p, l); }
    const { auto, g, side: was, ...keep } = t; l.toks[ti] = { ...keep, k: 'diff', x, ok: true, alt: t.alt ?? t.from }; close(); commitLine(p, l);
  };
  const noLearn = isFix || /\d/.test((t.x || '') + (t.alt || ''));
  openSheet(
    el('h2', { textContent: isFix ? '용어집으로 고친 곳' : t.auto ? 'AI가 고른 곳' : t.ok ? '확인한 곳' : '두 번 듣고 서로 다르게 들렸습니다' }),
    el('p', { className: 'hint', textContent: isFix ? `처음 들은 말: ${t.from}` : '들어 보고 맞는 쪽을 고르거나, 둘 다 틀렸으면 직접 적으세요.' }),
    el('div', { className: 'row hear' }, el('button', { className: 'plain', textContent: '◀ 5초 앞', ariaLabel: '5초 앞부터 듣기', onclick: () => hear(-5) }), el('button', { textContent: '▶ 앞뒤 5초 듣기', onclick: () => hear(0) }), el('button', { className: 'plain', textContent: '5초 뒤 ▶', ariaLabel: '5초 뒤부터 듣기', onclick: () => hear(5) })), span,
    ...(isFix ? [el('button', { className: 'opt', onclick: () => pickIt(t.x) }, t.x, el('small', { textContent: '고친 말' })), el('button', { className: 'opt', onclick: () => pickIt(t.from) }, t.from, el('small', { textContent: '원래대로 되돌리기' }))]
      : [el('button', { className: 'opt', onclick: () => pickIt(X, true, cur) }, X || '(말 없음)', el('small', { textContent: t.ok ? '지금 고른 말' : '첫 번째' })), el('button', { className: 'opt', onclick: () => pickIt(ALT, true, 3 - cur) }, ALT || '(말 없음)', el('small', { textContent: t.ok ? '다른 후보' : '두 번째' }))]),
    el('div', { className: 'row' }, input, el('button', { textContent: '적용', onclick: () => input.value.trim() && pickIt(input.value.trim()) })),
    isFix ? null : el('button', { className: 'opt', textContent: '못 알아듣겠음', onclick: () => { learn.checked = false; pickIt('[불명확]', false); } }),
    noLearn ? null : el('label', { className: 'chk' }, learn, '고른 말을 기억해 다음부터 자동으로 고치기'), noLearn ? null : ctx,
    closeBtn());
}
function edit(p, l) {
  const a = el('textarea', { value: plain(l.toks).replace(/\s+/g, ' ').trim(), ariaLabel: '문장' });
  openSheet(el('h2', { textContent: '문장 고치기' }), el('div', { className: 'row' }, el('button', { className: 'plain', textContent: '듣기', onclick: () => playAt(l.t) })), a,
    el('p', { className: 'hint', textContent: '저장하면 이 문장의 노란 표시는 확인한 것으로 바뀝니다.' }),
    el('div', { className: 'row' }, el('button', { textContent: '저장', onclick: () => { if (plain(l.toks) !== a.value.trim()) delete l.ko; l.toks = [a.value.trim()]; close(); commitLine(p, l); } }), closeBtn()));
}
function rename(pi, l) {
  const g = who(rec, pi, l.s), i = el('input', { type: 'text', value: rec.speakers[g] || '', placeholder: '이름', ariaLabel: '화자 이름' });
  const setName = v => { rec.speakers[g] = v; close(); commit(); };
  const same = rec.parts.flatMap((p, q) => p.lines && who(rec, q, '') === who(rec, pi, '') ? p.lines.map(x => x.s) : []), all = [...new Set(same)].sort((a, b) => a - b);
  const move = s => { l.s = s; close(); commitLine(rec.parts[pi], l); };
  openSheet(el('h2', { textContent: spk(pi, l.s) }), el('p', { className: 'hint', textContent: '이름을 정하면 이 사람의 말에 모두 적용됩니다.' }),
    el('div', { className: 'row' }, i, el('button', { textContent: '저장', onclick: () => setName(i.value.trim()) })),
    rec.want?.people.length ? el('div', { className: 'row' }, ...rec.want.people.map(n => el('button', { className: 'plain', textContent: n, onclick: () => setName(n) }))) : null,
    el('h3', { textContent: '이 말만 다른 사람으로' }),
    el('div', { className: 'row' }, ...all.filter(s => s !== l.s).map(s => el('button', { className: 'plain', textContent: spk(pi, s), onclick: () => move(s) })), el('button', { className: 'plain', textContent: '새 사람', onclick: () => move(String(Math.max(...all) + 1)) })),
    closeBtn());
}
$('next').onclick = () => {
  let all = [...document.querySelectorAll('mark.must')]; if (!all.length) all = [...document.querySelectorAll('mark')]; if (!all.length) return;
  const m = all.find(x => x.getBoundingClientRect().top > innerHeight * .5) || all[0];
  m.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); m.focus({ preventScroll: true });
};

/* ---------- 재생 ---------- */
const au = $('audio');
/** 앞 녹음의 소리를 비운다 */
function quiet() { $('audio').pause(); playing = -1; urls.forEach(u => u && URL.revokeObjectURL(u)); urls = []; $('seek').value = 0; $('now').textContent = '00:00'; }
let until = 0, clip = false; // until: 여기까지만 들려준다(0이면 끝까지), clip: 한 부분만 들려주는 중
async function playAt(t, to = 0) {
  until = 0;
  const i = Math.max(0, rec.parts.findLastIndex(p => p.a <= t)), id = rec.id;
  if (!urls[i]) { const b = await db.loadAudio(id, i); if (!b) return toast('저장된 소리가 없습니다.'); urls[i] = URL.createObjectURL(b); }
  if (playing !== i) { playing = i; au.src = urls[i]; await new Promise(r => { au.onloadedmetadata = au.onerror = r; }); }
  au.currentTime = Math.max(0, t - rec.parts[i].a); until = to; clip = to > 0; au.play().catch(() => toast('이 브라우저에서 소리를 재생하지 못했습니다.'));
}
const nowT = () => (rec?.parts[playing]?.a || 0) + au.currentTime;
au.ontimeupdate = () => {
  if (!rec) return; const t = nowT(); if (until && t >= until) { until = 0; au.pause(); } $('now').textContent = clock(t); $('seek').value = t;
  let cur = $('text').lastElementChild; while (cur && !(cur.at <= t)) cur = cur.previousElementSibling;
  const old = $('text').querySelector('.ln.on'); if (old !== cur) { old?.classList.remove('on'); cur?.classList.add('on'); }
};
au.onplay = au.onpause = () => { $('play').textContent = au.paused ? '재생' : '멈춤'; };
au.onended = () => { if (rec && !clip && playing + 1 < rec.parts.length) playAt(rec.parts[playing + 1].a); };
$('sheet').addEventListener('close', () => { if (until) { until = 0; au.pause(); } }); // 확인 창을 닫으면 들려주던 것도 멈춘다
$('play').onclick = () => playing < 0 ? playAt(+$('seek').value) : au.paused ? (clip = false, au.play()) : au.pause();
$('seek').onchange = () => playAt(+$('seek').value);

/* ---------- 내보내기 ---------- */
$('more').onclick = () => {
  if (!rec) return home();
  const n = open(rec), doc = (rec.docs || [])[tab], fname = rec.name + (doc ? '_' + doc.name : '') + '.txt', forms = [...(rec.docs?.some(d => d.name === BASE) ? [] : [{ name: BASE }]), ...db.settings.get().forms];
  const body = () => doc ? toText(doc) : rec.parts.flatMap((p, pi) => p.lines ? p.lines.map(l => `[${clock(l.t)}] ${spk(pi, l.s)}: ${lineText(l)}${l.ko ? `\n${l.ko}` : ''}`) : [`[${clock(p.a)}~${clock(p.b)}] (변환하지 못한 구간)`]).join('\n\n');
  const file = () => new File(['\uFEFF' + body()], fname, { type: 'text/plain' });
  let sure = false;
  openSheet(el('h2', { textContent: doc ? doc.name : '녹취' }),
    doc ? null : choice('녹취에 질문하기', '“단가 얘기는 어떻게 됐어?”처럼 한 가지만 빨리 찾을 때', askSheet),
    doc ? null : choice('클로드로 보내기', '클로드 구독으로 회의록을 만들 때. 확인하지 않은 곳은 두 결과를 함께 보냅니다', () => { const r = rec; close(); toClaude(r); }),
    ...forms.filter(f => f.name !== doc?.name).map(f => choice(`${f.name} 양식으로 정리`, f.name === BASE ? '안건별로 정리한 기본 회의록이 필요할 때' : '이 양식에 맞춰 보고해야 할 때', () => remake(f))),
    !doc && untold(rec).length ? choice('영어 부분에 우리말 번역 붙이기', '영어로 말한 내용을 우리말과 나란히 볼 때', () => work('우리말로 옮기는 중', addKorean)) : null,
    el('h3', { textContent: '내보내기' }), rec.parts.some(p => p.raw) ? choice('녹취 원본 저장', '나중에 대조할 근거로 처음 받아쓴 그대로 남길 때', () => { saveRaw(rec); close(); }) : null, n && !doc ? el('p', { className: 'hint', textContent: `확인하지 않은 ${n}곳은 낱말 뒤에 (?)를 붙입니다.` }) : null,
    doc ? null : choice('글 복사', '메모나 메신저에 붙여넣을 때', async () => { await navigator.clipboard.writeText(body()); close(); toast('복사했습니다.'); }),
    doc ? null : choice('확인하고 고친 녹취 저장', '이름과 숫자를 바로잡은 녹취를 보관하거나 전달할 때', () => { saveBlob(fname, file()); close(); }),
    navigator.canShare?.({ files: [file()] }) ? choice('다른 앱으로 공유', '카카오톡, 메일, 드라이브로 글 파일을 보낼 때', () => { navigator.share({ files: [file()] }).catch(() => {}); close(); }) : null,
    doc ? el('button', { className: 'danger', textContent: '이 정리만 지우기', onclick: () => { rec.docs.splice(tab, 1); tab = -1; close(); commit(); } }) : null,
    el('button', { className: 'danger', textContent: '이 녹취와 소리 지우기', onclick: async e => { if (busy === rec.id) return toast('변환이 끝난 뒤 지울 수 있습니다.'); if (!sure) { sure = true; e.target.textContent = '한 번 더 누르면 지웁니다'; return; } unsaved = null; await db.remove(rec); close(); home(); } }),
    closeBtn());
};

/* ---------- 용어집 가져오기 ---------- */
/** 이름(k)이 같으면 win 쪽을 남기며 합친다 */
const mix = (win, base, k) => [...new Map([...(base || []), ...win].map(x => [x[k], x])).values()];
function importGlossary(text) {
  const c = db.settings.get(), g = parseGlossary(text); const had = new Map(c.terms.map(t => [t.term, t.desc])); // 뜻 없이 다시 가져와도 적어 둔 뜻은 남긴다
  db.settings.set({ terms: mix(g.terms.map(t => t.desc || !had.get(t.term) ? t : { ...t, desc: had.get(t.term) }), c.terms, 'term'), rules: mix(g.rules, c.rules, 'wrong') });
  toast(g.terms.length + g.rules.length ? `용어 ${g.terms.length}개, 고칠 말 ${g.rules.length}개를 가져왔습니다.` : '가져올 용어를 찾지 못했습니다.');
}
const isText = f => /^text\/|json/.test(f.type) || /\.(tsv|txt|csv)$/i.test(f.name);
/** 녹음이면 변환을, 글이면 용어집 가져오기를 시작한다 */
const take = async f => isText(f) ? importAny(await f.text()) : start(f);
/** 글을 보고 백업·양식·용어집을 가려 가져온다 */
async function importAny(text) {
  const b = readBackup(text);
  if (b) {
    const have = new Set((await db.list()).map(r => r.id)), fresh = b.recs.filter(r => !have.has(r.id)), s = db.settings.get();
    for (const r of fresh) await db.save(r);
    db.settings.set({ terms: mix(s.terms, b.terms, 'term'), rules: mix(s.rules, b.rules, 'wrong').filter(r => Array.isArray(r.ctx)), forms: mix(s.forms, b.forms, 'name') });
    toast(`녹취 ${fresh.length}개를 되살렸습니다.`); if (!$('home').hidden) home(); return;
  }
  if (!hasForms(text)) {
    if (notGlossary(text)) return toast('용어집, 양식, 백업 파일이 아닌 것 같아 가져오지 않았습니다.');
    const g = parseGlossary(text), n = g.terms.length + g.rules.length;
    if (n && !/^\uFEFF?(분류\t)?(표기|잘못 들린 말)\t/.test(text) && !confirm(`용어 ${g.terms.length}개, 고칠 말 ${g.rules.length}개를 용어집에 넣을까요?`)) return;
    return importGlossary(text);
  }
  const s = db.settings.get(), F = parseForms(text).map(f => f.name === BASE ? { ...f, name: `${BASE} (내 양식)` } : f); db.settings.set({ forms: mix(F, s.forms, 'name') });
  toast(`양식 ${F.length}개를 가져왔습니다.`);
}
const download = (name, text, type = 'text/plain') => saveBlob(name, new Blob([text], { type }));

/* ---------- 설정 ---------- */
function settings() {
  const s = db.settings.get(), D = $('settings');
  const key = el('input', { type: 'password', value: s.key, placeholder: 'AIza…', ariaLabel: 'API 키', autocomplete: 'off' });
  const model = el('select', { ariaLabel: '모델', onchange: () => { db.settings.set({ model: model.value }); price(); } }, ...Object.entries(MODELS).map(([v, n]) => el('option', { value: v, textContent: n, selected: v === s.model })));
  const twice = el('input', { type: 'checkbox', checked: s.twice, onchange: () => { db.settings.set({ twice: twice.checked }); price(); } });
  const cost = el('p', { className: 'hint cost' }), price = () => { const p = { pro: model.value.includes('pro'), twice: twice.checked }; cost.textContent = `지금 설정이면 1시간에 회의록까지 ${won(perHour(p))}, 녹취록만 ${won(perHour({ ...p, only: true }))}`; }; price();
  const count = el('p', { className: 'hint' }), show = () => { const c = db.settings.get(); count.textContent = `용어 ${c.terms.length}개 · 자동으로 고칠 말 ${c.rules.length}개`; }; show();
  const formList = el('div'), forms = () => { const F = db.settings.get().forms; formList.replaceChildren(...(F.length ? F.map(f => el('div', { className: 'row' }, el('span', { textContent: f.name }), el('button', { className: 'link', textContent: '보기', onclick: () => { const a = el('textarea', { value: f.body, ariaLabel: f.name, rows: 14 }); openSheet(el('h2', { textContent: f.name }), a, el('div', { className: 'row' }, el('button', { textContent: '저장', onclick: () => { db.settings.set({ forms: db.settings.get().forms.map(x => x.name === f.name ? { name: f.name, body: a.value.trim() } : x) }); close(); forms(); } }), el('button', { className: 'danger', textContent: '양식 지우기', onclick: () => { db.settings.set({ forms: db.settings.get().forms.filter(x => x.name !== f.name) }); close(); forms(); } }), closeBtn())); } }))) : [el('p', { className: 'hint', textContent: '아직 없습니다.' })])); }; forms();
  const file = el('input', { type: 'file', accept: '.tsv,.txt,.json,text/*,application/json', multiple: true, ariaLabel: '용어집·양식·백업 파일', onchange: async () => {
    for (const f of [...file.files]) await importAny(await f.text()); file.value = ''; show(); forms();
  } });
  const add = el('textarea', { placeholder: '여기에 붙여넣기\n\n김민수, 한빛건설\n한빈 → 한빛 (건설, 계약)', ariaLabel: '용어 붙여넣기' });
  D.replaceChildren(el('h2', { textContent: '설정' }),
    el('h3', { textContent: '제미나이 API 키' }), el('p', { className: 'hint' }, '구글 AI Studio에서 만듭니다. 키는 이 기기에만 저장되고, 구글로만 전송됩니다. ', el('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener', textContent: '키 만들기' })),
    el('div', { className: 'row' }, key, el('button', { textContent: '저장', onclick: async e => { e.target.disabled = true; const m = await checkKey(key.value.trim()); e.target.disabled = false; if (m) return toast(m); db.settings.set({ key: key.value.trim() }); $('setup').hidden = true; toast('키를 저장했습니다.'); if (await shared()) { $('settings').close(); receive(); } } })),
    el('p', { className: 'hint', textContent: '결제를 설정한 유료 키로 보낸 내용은 구글의 AI 학습에 쓰이지 않습니다. 무료 키는 쓰일 수 있으니 업무 녹음에는 쓰지 마세요.' }), el('button', { className: 'link', textContent: '처리 과정·비용·정보 보호 보기', onclick: how }),
    el('h3', { textContent: '받아쓰기' }), model, el('p', { className: 'hint', textContent: '보통은 Flash면 충분합니다. Pro는 더 비싸고 느리니, Flash 결과가 많이 틀린 녹음에만 써 보세요.' }), el('label', { className: 'chk' }, twice, '두 번 듣고 비교하기'), el('p', { className: 'hint', textContent: '숫자나 계약이 걸린 회의는 켜세요. 가벼운 회의는 끄면 듣는 비용이 절반이지만, 틀린 곳이 표시되지 않습니다.' }), cost, el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: s.autosave, onchange: e => db.settings.set({ autosave: e.target.checked }) }), '변환이 끝나면 녹취 원본과 회의록을 파일로 저장하기'), el('p', { className: 'hint', textContent: '앱을 지워도 기록이 남게 하려면 켜 두세요. 폰의 다운로드 폴더에 저장됩니다.' }),
    el('h3', { textContent: '파일 불러오기' }), el('p', { className: 'hint', textContent: '용어집, 정리 양식, 백업 파일을 알아서 구분합니다. 다른 앱에서 두번듣기로 공유해도 됩니다.' }), file,
    el('h3', { textContent: '정리 양식' }), el('p', { className: 'hint', textContent: '회사 보고 양식처럼 정해진 틀로 자주 정리할 때 씁니다. 변환 전이나 더보기에서 고릅니다.' }), formList,
    el('h3', { textContent: '용어집' }), count, el('p', { className: 'hint', textContent: '사람 이름, 회사명, 전문용어가 자꾸 틀릴 때 넣어 두세요. 용어 목록은 제미나이로 전송됩니다.' }),
    add, el('p', { className: 'hint', textContent: '이름은 쉼표로 이어 적습니다. "잘못 들린 말 → 바른 말"은 자동으로 고치고, 괄호 안의 말이 근처에 있을 때만 고치게 할 수 있습니다.' }),
    el('div', { className: 'row' }, el('button', { textContent: '붙여넣은 용어 추가', onclick: () => { if (!add.value.trim()) return; importGlossary(add.value); add.value = ''; show(); } }), el('button', { className: 'plain', textContent: '용어집 내보내기', onclick: () => download('두번듣기_용어집.txt', '\uFEFF' + formatGlossary(db.settings.get())) })),
    el('button', { className: 'danger', textContent: '용어집 비우기', onclick: e => { if (e.target.dataset.sure) { db.settings.set({ terms: [], rules: [] }); show(); delete e.target.dataset.sure; e.target.textContent = '용어집 비우기'; } else { e.target.dataset.sure = 1; e.target.textContent = '한 번 더 누르면 비웁니다'; } } }),
    el('h3', { textContent: '백업' }), el('p', { className: 'hint', textContent: '폰을 바꾸거나 앱을 지우기 전에 만드세요. 녹취, 정리, 용어집, 양식이 들어가고 소리와 API 키는 들어가지 않습니다.' }), el('button', { className: 'plain', textContent: '백업 파일 만들기', onclick: async () => download(`두번듣기_백업_${new Date().toISOString().slice(0, 10)}.json`, makeBackup(await db.list(), db.settings.get()), 'application/json') }),
    el('div', { className: 'row' }, el('button', { className: 'ghost', textContent: '닫기', onclick: () => D.close() })));
  if (!D.open) D.showModal();
}
$('open-settings').onclick = $('setup-go').onclick = settings; $('back').onclick = home;
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) take(f); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !$('home').hidden) take(f); });
addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });

const shared = async () => (await caches.open('dl-shared')).match('shared');
/** 다른 앱에서 공유한 파일을 받는다. 키가 없으면 지우지 않고 두었다가 키를 넣은 뒤 이어서 한다 */
async function receive() {
  const r = await shared(); if (!r) return;
  const f = new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || '공유한 녹음.m4a'), { type: r.headers.get('content-type') });
  if (!db.settings.get().key && !isText(f)) { settings(); return toast('API 키를 넣으면 공유한 녹음을 이어서 변환합니다.'); }
  await (await caches.open('dl-shared')).delete('shared'); take(f);
}
(async () => {
  navigator.serviceWorker?.register('sw.js').catch(() => {}); navigator.storage?.persist?.();
  await home();
  if (new URLSearchParams(location.search).has('shared')) { history.replaceState(null, '', './'); receive(); }
})();
