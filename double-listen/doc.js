// 회의록 문서. 앱 화면과 내보낸 HTML 파일이 이 파일 하나를 함께 쓴다.
// 다른 파일을 불러오지 않고, 글자는 항상 textContent로만 넣는다.
// 줄 종류(k): t 제목, o 개요, a 안건, l 안건 설명, p 주요 내용, s 세부, w 용어(*), n 참고(※), e 기타 사항, d 결정, g 챙길 일, z 용어 정리, 없음 = 양식으로 만든 줄
const clean = s => String(s ?? '').replace(/\s*\/\/\s*/g, ' ').replace(/\s+/g, ' ').trim();
const phrases = s => String(s ?? '').split(/\s*\/\/\s*/).map(clean).filter(Boolean);
const mk = (k, text, refs, more) => ({ k, x: clean(text), ph: phrases(text), refs: (refs || []).map(n => n - 1), ...more });
const NONE = { d: '이번 회의에서 확정된 사항 없음', g: '따로 챙길 일 없음' };

/** AI가 채운 회의록 자료를 줄로 편다. 일시·참석은 앱이 아는 값을 먼저 쓴다 */
export function minutesLines(d, info) {
  const arr = v => Array.isArray(v) ? v : [], out = [mk('t', d.title || '회의록')];
  for (const [lab, v] of [['일시', info.when || '(확인 필요)'], ['장소', d.place], ['참석', info.people || d.people], ['목적', d.purpose], ['한 줄 요약', d.summary]]) if (clean(v)) out.push(mk('o', v, [], { lab }));
  for (const t of arr(d.topics)) {
    out.push(mk('a', t.headline, t.refs)); if (clean(t.lead)) out.push(mk('l', t.lead, t.refs));
    for (const p of arr(t.points)) { out.push(mk('p', p.text, p.refs)); for (const n of arr(p.notes)) out.push(mk('n', n.text, n.refs)); for (const s of arr(p.details)) out.push(mk('s', s.text, s.refs)); }
  }
  for (const x of arr(d.etc)) out.push(mk('e', x.text, x.refs));
  for (const x of arr(d.decisions)) out.push(mk('d', x.text, x.refs));
  for (const x of arr(d.todos)) out.push(mk('g', x.text, x.refs, { who: clean(x.who), due: clean(x.due), open: !!x.open }));
  // 용어 설명은 본문에 처음 나온 줄 바로 아래에, 전체 목록은 맨 아래에
  for (const t of arr(d.terms)) {
    const term = clean(t.term), text = `${term} : ${clean(t.desc)}`; if (!term || !clean(t.desc)) continue;
    const re = new RegExp((/^[A-Za-z0-9]/.test(term) ? '(?<![A-Za-z0-9])' : '') + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (/[A-Za-z0-9]$/.test(term) ? '(?![A-Za-z0-9])' : ''), 'i');
    if (!out.some(l => !'wz'.includes(l.k) && re.test(l.x))) continue; // 본문에 없는 말은 설명하지 않는다
    let i = out.findIndex(l => 'lps'.includes(l.k) && re.test(l.x)); if (i >= 0) { while (out[i + 1]?.k === 'w') i++; out.splice(i + 1, 0, mk('w', text)); }
    out.push(mk('z', text));
  }
  return out;
}

/* ---------- 텍스트 ---------- */
const wide = s => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u203b\u2190-\u25ff\u2e80-\uffdc]/.test(c) ? 2 : 1), 0);
/** 뜻이 끊기는 곳에서 줄을 바꾸고, 둘째 줄을 첫 글자에 맞춘다 */
export function hang(lead, mark, ph, max = 64) {
  const pad = lead + ' '.repeat(wide(mark)), room = max - wide(pad), out = []; let cur = '';
  for (const s of ph) {
    if (cur && wide(cur + ' ' + s) > room && (wide(cur) >= room * .4 || wide(s) > room)) { out.push(cur); cur = ''; }
    for (const w of s.split(' ')) { if (cur && wide(cur + ' ' + w) > room) { out.push(cur); cur = w; } else cur += (cur ? ' ' : '') + w; }
  }
  out.push(cur); return lead + mark + out.join('\n' + pad);
}
const parts = l => l.ph?.length ? l.ph : [l.x];
const tail = l => `(${l.who || '담당 미정'} · ${l.due || '기한 미정'})`;
export function toText(doc, notes = true) {
  const L = doc.lines, note = l => notes ? (l.c || []).map(c => `\n      [코멘트] ${c.x}`).join('') : '';
  if (!L.some(l => l.k)) return L.map(l => l.x + note(l)).join('\n');
  const of = k => L.filter(l => k.includes(l.k)), out = [of('t').map(l => l.x + note(l)).join('\n')]; let n = 0;
  if (of('o').length) out.push('\n■ 회의 개요', ...of('o').map(l => hang(' ', '- ', [`${l.lab} : ${parts(l)[0]}`, ...parts(l).slice(1)]) + note(l)));
  const body = of('alpswn'); if (body.length || of('e').length) out.push('\n■ 안건별 정리');
  body.forEach(l => out.push((l.k === 'a' ? (n ? '\n' : '') + hang('', `${++n}. `, parts(l)) : l.k === 'l' ? hang('   ', '', parts(l)) : l.k === 'p' ? hang('   ', '▪ ', parts(l)) : hang('      ', { s: '└ ', w: '* ', n: '※ ' }[l.k], parts(l))) + note(l)));
  if (of('e').length) out.push('\n※ 기타 사항', ...of('e').map(l => hang('   ', '▪ ', parts(l)) + note(l)));
  out.push('\n■ 결정 사항', ...(of('d').length ? of('d').map(l => hang(' ', '▪ ', parts(l)) + note(l)) : [' ▪ ' + NONE.d]));
  out.push('\n■ 챙길 일', ...(of('g').length ? of('g').map(l => hang(' ', '▪ ', [...(l.open ? ['(미결) ' + parts(l)[0], ...parts(l).slice(1)] : parts(l)), tail(l)]) + note(l)) : [' ▪ ' + NONE.g]));
  if (of('z').length) out.push('\n■ 용어 정리', ...of('z').map(l => hang(' ', '* ', parts(l)) + note(l)));
  return out.join('\n') + '\n';
}

/* ---------- 워드(docx) ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
/** 압축 없이 묶는 작은 zip */
function zip(files) {
  const enc = new TextEncoder(), chunks = [], dir = []; let at = 0;
  const num = (...v) => { const b = new Uint8Array(v.reduce((n, [s]) => n + s, 0)), d = new DataView(b.buffer); let p = 0; for (const [s, x] of v) { s === 2 ? d.setUint16(p, x, true) : d.setUint32(p, x, true); p += s; } return b; };
  for (const [name, text] of files) {
    const n = enc.encode(name), b = enc.encode(text); let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ c >>> 8; c = ~c >>> 0;
    const meta = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, c], [4, b.length], [4, b.length], [2, n.length], [2, 0]];
    const head = num([4, 0x04034b50], ...meta); dir.push(num([4, 0x02014b50], [2, 20], ...meta, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), n);
    chunks.push(head, n, b); at += head.length + n.length + b.length;
  }
  const size = dir.reduce((n, b) => n + b.length, 0);
  return new Blob([...chunks, ...dir, num([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function toDocx(doc, notes = true) {
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', com = [], L = doc.lines, of = k => L.filter(l => l.k && k.includes(l.k));
  const run = (s, o = {}) => `<w:r><w:rPr>${o.b ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.sz ? `<w:sz w:val="${o.sz * 2}"/>` : ''}</w:rPr>${s === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${xml(s)}</w:t>`}</w:r>`;
  // 둘째 줄이 첫 글자에 맞도록 내어쓰기를 쓴다
  const para = (runs, o = {}, c = []) => {
    const ids = notes ? (c || []).map(x => { com.push(x); return com.length - 1; }) : [];
    return `<w:p><w:pPr>${o.next ? '<w:keepNext/>' : ''}${o.hang ? `<w:tabs><w:tab w:val="left" w:pos="${o.left}"/></w:tabs>` : ''}<w:spacing w:before="${o.before || 0}" w:after="${o.after ?? 80}" w:line="300" w:lineRule="auto"/><w:ind w:left="${o.left || 0}" w:hanging="${o.hang || 0}"/></w:pPr>${ids.map(i => `<w:commentRangeStart w:id="${i}"/>`).join('')}${runs}${ids.map(i => `<w:commentRangeEnd w:id="${i}"/><w:r><w:commentReference w:id="${i}"/></w:r>`).join('')}</w:p>`;
  };
  const item = (mark, s, left, o = {}, c) => para(run(mark, o) + run('\t') + run(s, o), { left, hang: o.hang || 280, ...o }, c), head = s => para(run(s, { b: 1, sz: 13, color: '2F6BFF' }), { before: 320, after: 100, next: 1 });
  const cell = (w, inner, fill) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${inner}</w:tc>`;
  const table = (W, rows) => `<w:tbl><w:tblPr><w:tblW w:w="${W.reduce((a, b) => a + b)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="D5DAE3"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${W.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map(r => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r}</w:tr>`).join('')}</w:tbl>`;
  let b = '', n = 0;
  if (!L.some(l => l.k)) b = L.map(l => para(run(l.x), { after: 0 }, l.c)).join('');
  else {
    b += of('t').map(l => para(run(l.x, { b: 1, sz: 18 }), { after: 160 }, l.c)).join('');
    if (of('o').length) b += head('회의 개요') + table([1700, 7938], of('o').map(l => cell(1700, para(run(l.lab, { b: 1 }), { before: 40, after: 40 }), 'EEF3FF') + cell(7938, para(run(l.x), { before: 40, after: 40 }, l.c))));
    if (of('alpswn').length) b += head('안건별 정리');
    for (const l of of('alpswn')) b += l.k === 'a' ? item(`${++n}.`, l.x, 400, { b: 1, sz: 12, hang: 400, before: 200, next: 1 }, l.c) : l.k === 'l' ? para(run(l.x, { color: '475569' }), { left: 400 }, l.c) : l.k === 'p' ? item('▪', l.x, 680, {}, l.c) : item({ s: '└', w: '*', n: '※' }[l.k], l.x, 1020, { sz: 9.5, color: '475569' }, l.c);
    if (of('e').length) b += para(run('※ 기타 사항', { b: 1, sz: 12 }), { before: 200, next: 1 }) + of('e').map(l => item('▪', l.x, 680, {}, l.c)).join('');
    b += head('결정 사항') + (of('d').map(l => item('▪', l.x, 280, {}, l.c)).join('') || para(run(NONE.d)));
    b += head('챙길 일') + (of('g').length ? table([5838, 1900, 1900], [['할 일', '담당', '기한'].map((s, i) => cell([5838, 1900, 1900][i], para(run(s, { b: 1 }), { before: 40, after: 40 }), 'EEF3FF')).join(''), ...of('g').map(l => cell(5838, para((l.open ? run('(미결) ', { b: 1, color: '9A4A00' }) : '') + run(l.x), { before: 40, after: 40 }, l.c)) + cell(1900, para(run(l.who || '담당 미정'), { before: 40, after: 40 })) + cell(1900, para(run(l.due || '기한 미정'), { before: 40, after: 40 })))]) : para(run(NONE.g)));
    if (of('z').length) b += head('용어 정리') + of('z').map(l => item('*', l.x, 280, {}, l.c)).join('');
  }
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', ct = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${ct}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${ct}styles+xml"/><Override PartName="/word/comments.xml" ContentType="${ct}comments+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${X}<w:document ${NS}><w:body>${b}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ['word/styles.xml', `${X}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="맑은 고딕" w:eastAsia="맑은 고딕" w:hAnsi="맑은 고딕" w:cs="맑은 고딕"/><w:sz w:val="21"/><w:lang w:val="en-US" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/><w:pPr><w:wordWrap w:val="0"/></w:pPr></w:style></w:styles>`],
    ['word/comments.xml', `${X}<w:comments ${NS}>${com.map((c, i) => `<w:comment w:id="${i}" w:author="검토" w:date="${new Date(c.at || 0).toISOString().slice(0, 19)}Z" w:initials="검"><w:p>${run(c.x)}</w:p></w:comment>`).join('')}</w:comments>`],
    ['word/_rels/document.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}styles" Target="styles.xml"/><Relationship Id="rId2" Type="${rel}comments" Target="comments.xml"/></Relationships>`],
  ]);
}

/* ---------- HTML 파일 ---------- */
/** HTML 파일에 담을 글꼴. files: [[굵기, base64]] */
export const fontCss = files => files.map(([w, d]) => `@font-face{font-family:Pretendard;font-weight:${w};src:url(data:font/woff2;base64,${d}) format("woff2")}`).join('\n');
/** 혼자서 열리는 HTML. 그 안에서도 고치고, 코멘트하고, 다른 형태로 바꿀 수 있다 */
export function toHtml(doc, file, src) {
  // 녹음과 이어지는 시간 정보는 담지 않는다
  const data = JSON.stringify({ doc: { ...doc, lines: doc.lines.map(({ refs, ...l }) => l) }, file }).replace(/</g, '\\u003c'), js = src.js.replace(/^export /gm, '');
  return `<!doctype html>\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${xml(doc.lines.find(l => l.k === 't')?.x || file)}</title>\n${src.font ? `<style id="doc-font">${src.font}</style>\n` : ''}<style id="doc-css">${src.css}</style></head>\n<body class="docpage"><div id="doc"></div>\n<script type="application/json" id="doc-data">${data}<\/script>\n<script type="module" id="doc-js">${js}\n${src.started ? '' : `{ const D = JSON.parse(document.getElementById('doc-data').textContent); mountDoc(document.getElementById('doc'), D.doc, { file: D.file, src: { css: document.getElementById('doc-css').textContent, js: document.getElementById('doc-js').textContent, font: document.getElementById('doc-font')?.textContent, started: true }, alone: true }); }`}<\/script></body></html>`;
}

/** 사람이 손댄 문서인가 (다시 만들 때 물어보려고) */
export const edited = doc => !!doc.touched || doc.lines.some(l => l.mine || l.c?.length);

/* ---------- 화면 ---------- */
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter(k => k != null)); return e; };
export const saveBlob = (name, blob) => { const u = URL.createObjectURL(blob); el('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 9e3); };

/**
 * 회의록을 그린다. opt: file 파일 이름, src {css, js},
 * onChange() 고칠 때마다, hint 안내, again() 다시 만들기,
 * alone 따로 저장된 HTML 파일인가 (저장하지 않은 내용을 알리고, 닫을 때 묻는다)
 */
export function mountDoc(root, doc, opt = {}) {
  let edit = false, notes = true, talk = null, draft = '', one = null, dirty = false, edits = 0, naming = false, helping = false, file = opt.file || '회의록';
  const HINT = opt.hint || '글은 두 번, 담당과 기한은 한 번 누르면 고칩니다. 말풍선은 코멘트입니다.';
  const changed = () => { dirty = true; edits++; unsaved.hidden = !opt.alone; opt.onChange?.(); }, L = () => doc.lines, of = k => L().filter(l => l.k && k.includes(l.k));
  /** 적던 코멘트를 남긴다. '남기기'를 누르지 않고 저장해도 사라지지 않게 */
  const leave = () => { if (talk && draft.trim()) { talk.c = [...(talk.c || []), { x: draft.trim(), at: Date.now() }]; changed(); } talk = null; draft = ''; };
  const KIDS = { a: 'lpswn', l: 'wn', p: 'swn', s: 'wn' }, below = l => { const i = L().indexOf(l); let n = 1; while (KIDS[l.k] && L()[i + n]?.k && KIDS[l.k].includes(L()[i + n].k)) n++; return n; }; // 딸린 줄까지 몇 줄인가
  const kill = l => { leave(); const i = L().indexOf(l), prev = L()[i - 1], cut = L().splice(i, below(l)); doc.touched = true; changed(); draw();
    clearTimeout(kill.t); undo.hidden = false; undo.firstChild.textContent = cut.length > 1 ? `딸린 줄까지 ${cut.length}줄을 지웠습니다` : '지웠습니다'; kill.t = setTimeout(() => { undo.hidden = true; }, 8000);
    undo.lastChild.onclick = () => { undo.hidden = true; L().splice(L().indexOf(prev) + 1, 0, ...cut); changed(); draw(); };
  };
  const undo = el('div', { className: 'unsaved undo', hidden: true }, el('span'), el('button', { className: 'pill', textContent: '되돌리기' })); undo.setAttribute('role', 'status');
  const add = (after, ...ls) => { let i = after == null ? L().length : L().indexOf(after) + (ls[0].k === after.k ? below(after) : 1); if (after && 'ps'.includes(ls[0].k || '-')) while ('wn'.includes(L()[i]?.k || '-')) i++; L().splice(i, 0, ...ls); changed(); draw(); const s = root.querySelectorAll('[contenteditable]'); [...s].find(x => !x.textContent)?.focus(); };
  const blank = (k, more) => ({ k, x: '', ph: [], mine: true, ...more });

  /** 빈 줄을 지운다. 아래 내용이 남아 있는 안건·주요 내용은 지우지 않는다 (앞 안건에 붙어 버리므로) */
  const tidy = () => { const A = L(), keep = i => { const kids = { a: KIDS.a, p: KIDS.p }[A[i].k]; for (let j = i + 1; kids && A[j]?.k && kids.includes(A[j].k); j++) if (A[j].x.trim()) return true; return false; }; A.forEach((l, i) => { if (l.k && !l.x.trim() && keep(i)) l.x = l.k === 'a' ? '(안건 제목 없음)' : '(내용 없음)'; }); let gone = false; doc.lines = A.filter(l => { if (!l.k) return true; if (l.x.trim()) return !(gone && 'wn'.includes(l.k)) && !(gone = false); gone = 'ls'.includes(l.k) || (gone && 'wn'.includes(l.k)); return false; }); }; // 지운 줄에 딸린 *·※도 함께 지운다

  /* 다른 이름으로 저장: 컴퓨터에서는 저장 위치를 고르고, 폰에서는 이름을 적어 내려받는다 */
  const page = name => new Blob([toHtml(doc, name, opt.src)], { type: 'text/html' }), saved = (name, at) => { file = name; naming = false; if (at === edits) { dirty = false; unsaved.hidden = true; } draw(); say(`${name}.html로 저장했습니다.`); };
  const askName = () => { naming = true; draw(); const i = root.querySelector('.naming input'); i?.focus(); i?.select(); i?.scrollIntoView({ block: 'center' }); };
  const saveAs = async () => {
    root.querySelector('[contenteditable]:focus')?.blur(); leave(); if (edit) { edit = false; tidy(); changed(); } draw();
    if (!window.showSaveFilePicker) return askName();
    try {
      const h = await showSaveFilePicker({ suggestedName: file + '.html', types: [{ description: 'HTML 문서', accept: { 'text/html': ['.html'] } }] }), name = h.name.replace(/\.html?$/i, ''), at = edits;
      const w = await h.createWritable(); await w.write(page(name)); await w.close(); saved(name, at);
    } catch (e) { if (e.name !== 'AbortError') askName(); }
  };
  const unsaved = el('div', { className: 'unsaved', hidden: true }, el('span', { textContent: '아직 저장하지 않았습니다' }), el('button', { className: 'pill blue', textContent: '다른 이름으로 저장', onclick: saveAs }));

  /** 두 번 누르면 그 글만 바로 고친다. 담당과 기한은 한 번만 눌러도 된다 */
  let tap = { t: 0 };
  const twice = (e, l, key, empty) => { e.onclick = ev => { const hit = key !== 'x' || tap.l === l && tap.key === key && ev.timeStamp - tap.t < 450; tap = { l, key, t: ev.timeStamp }; if (!hit) return; one = { l, key }; const n = text(l, key, empty); e.replaceWith(n); n.focus(); const s = getSelection(); s.selectAllChildren(n); s.collapseToEnd(); }; if (key !== 'x') { e.tabIndex = 0; e.setAttribute('role', 'button'); e.setAttribute('aria-label', `${l[key] || empty}, 눌러서 입력`); e.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); e.click(); } }; } return e; };
  /** 고칠 수 있는 글 */
  const text = (l, key = 'x', empty = '') => {
    const only = !edit && one?.l === l && one.key === key;
    if (!edit && !only) return twice(key === 'x' && l.k ? el('span', { className: 'tx' }, ...parts(l).flatMap((s, i) => [i ? ' ' : '', el('span', { className: 'ph', textContent: s })])) : el('span', { className: 'tx', textContent: l[key] || empty }), l, key, empty);
    const e = el('span', { className: 'tx', textContent: l[key] || '' }); e.setAttribute('contenteditable', 'plaintext-only'); if (e.contentEditable !== 'plaintext-only') e.contentEditable = 'true';
    e.setAttribute('role', 'textbox'); e.setAttribute('aria-label', '고치기'); e.dataset.empty = empty || '내용';
    e.oninput = () => { const v = e.textContent.replace(/\s*\n\s*/g, ' '); if (v === l[key]) return; l[key] = v; l.mine = true; l.bad = []; l.other = []; if (key === 'x') l.ph = []; changed(); };
    const old = { ...l }, back = () => { if (l[key] === old[key]) return; Object.assign(l, old); changed(); };
    e.onkeydown = ev => { if (ev.isComposing) return; if (ev.key === 'Enter') { ev.preventDefault(); e.blur(); } if (ev.key === 'Escape' && only) { back(); e.textContent = l[key] || ''; e.blur(); } };
    // 이 글만 되돌려 그린다. 전체를 다시 그리면 이어서 누른 단추가 먹지 않는다
    if (only) e.onblur = () => { one = null; if (key === 'x' && !l.x.trim()) back(); if (!l.bad?.length && !l.other?.length) e.closest('.li')?.querySelectorAll('.chk').forEach(x => x.remove()); if (key !== 'x') { l[key] = (l[key] || '').trim(); e.parentElement.className = 'st ' + (l[key] ? 'bl' : 'of'); } e.replaceWith(text(l, key, empty)); };
    return e;
  };
  const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s; };
  const TALK = 'M20 4H4v12h4v4l5-4h7z', CROSS = 'M6 6l12 12M18 6L6 18';
  const side = l => el('span', { className: 'side' },
    el('button', { className: 'say' + (l.c?.length ? ' on' : ''), ariaLabel: '코멘트', title: '코멘트', onclick: () => { const again = talk === l; leave(); talk = again ? null : l; draw(); root.querySelector('.talk input')?.focus(); } }, icon(TALK)),
    !l.k || 'toa'.includes(l.k) ? null : el('button', { className: 'say del', ariaLabel: `지우기: ${l.x.slice(0, 20)}`, title: '지우기', onclick: () => kill(l) }, icon(CROSS)));
  const under = l => {
    const out = [];
    if (l.bad?.length) out.push(el('p', { className: 'chk', textContent: `녹취에 없는 숫자: ${l.bad.join(', ')}` }));
    if (l.other?.length) out.push(el('p', { className: 'chk', textContent: `근거 줄이 아닌 다른 곳에 나온 숫자: ${l.other.join(', ')}` }));
    for (const c of l.c || []) out.push(el('p', { className: 'cm' }, el('span', { textContent: c.x }), el('button', { textContent: '지우기', ariaLabel: `코멘트 지우기: ${c.x}`, onclick: () => { l.c = l.c.filter(x => x !== c); changed(); draw(); } })));
    if (talk === l) {
      const i = el('input', { type: 'text', value: draft, placeholder: '코멘트 적기', ariaLabel: '코멘트', oninput: () => { draft = i.value; } }), go = () => { leave(); draw(); };
      i.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); }; out.push(el('p', { className: 'talk' }, i, el('button', { className: 'pill blue', textContent: '남기기', onclick: go })));
    }
    if (edit) {
      const T = { a: '안건 지우기' }, more = { p: ['주요 내용', 'p'], l: ['주요 내용', 'p'], s: ['세부', 's'], e: ['기타 사항', 'e'], d: ['결정 사항', 'd'], g: ['챙길 일', 'g'], n: ['참고', 'n'], w: ['용어', 'w'], z: ['용어', 'z'] }[l.k];
      out.push(el('p', { className: 'tools' }, more ? el('button', { textContent: `＋ ${more[0]}`, onclick: () => add(l, blank(more[1])) }) : null, l.k === 'p' ? el('button', { textContent: '＋ 세부', onclick: () => add(l, blank('s')) }) : null, 'ps'.includes(l.k || '-') ? el('button', { textContent: '＋ ※ 참고', onclick: () => add(l, blank('n')) }) : null, 'lps'.includes(l.k || '-') ? el('button', { textContent: '＋ * 용어', onclick: () => add(l, blank('w')) }) : null, !l.k ? el('button', { textContent: '＋ 줄', onclick: () => add(l, { x: '', mine: true }) }) : null, l.k && l.k !== 'a' ? null : el('button', { textContent: T[l.k] || '지우기', onclick: () => kill(l) })));
    }
    return out;
  };
  const row = (l, cls, mark, ...extra) => el('div', { className: 'li ' + cls }, el('div', { className: 'main' }, mark ? el('i', { textContent: mark }) : null, el('div', { className: 'bd' }, text(l), ...extra)), side(l), ...under(l));
  const card = (cls, title, count, ...kids) => el('section', { className: 'card ' + cls }, title ? el('div', { className: 'ch' }, el('h2', { textContent: title }), count != null ? el('span', { className: 'cnt', textContent: count }) : null) : null, ...kids);
  const pill = (s, onclick, cls = '') => el('button', { className: 'pill ' + cls, textContent: s, onclick });
  const say = m => { bar.textContent = m; clearTimeout(say.t); say.t = setTimeout(() => { bar.textContent = HINT; }, 3000); }, bar = el('p', { className: 'hint', textContent: HINT }); bar.setAttribute('role', 'status');

  function draw() {
    const K = L().some(l => l.k), title = of('t')[0], sum = L().find(l => l.lab === '한 줄 요약'), bad = L().reduce((n, l) => n + (l.bad?.length || 0) + (l.other?.length || 0), 0), cms = L().reduce((n, l) => n + (l.c?.length || 0), 0);
    const help = el('details', { className: 'help', open: helping, ontoggle: e => { helping = e.target.open; } }, el('summary', { textContent: '단추마다 언제 쓰나요?' }), el('dl', {}, ...[['고치기', '줄을 새로 넣거나 안건을 통째로 지울 때'], ['PDF', '더 고치지 않고 보고하거나 인쇄할 때'], ['워드', '받는 사람이 내용을 고쳐야 할 때'], ['텍스트·복사', '메일이나 메신저에 붙여넣을 때'], opt.src ? ['다른 이름으로 저장', '고친 내용과 코멘트를 남겨 두고 나중에 이어서 볼 때'] : null, opt.again ? ['다시 만들기', '녹취를 고친 뒤 회의록에 새로 반영할 때. 회의록에서 고친 내용은 사라집니다'] : null, ['내보낼 때 코멘트 포함', '검토용이면 켜고, 최종본이면 끄기']].filter(Boolean).flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })])));
    const acts = el('div', { className: 'acts' },
      pill(edit ? '고치기 끝' : '고치기', () => { edit = !edit; if (!edit) { tidy(); changed(); } draw(); }, 'blue'),
      pill('PDF', () => { if (edit) { edit = false; draw(); } document.documentElement.classList.toggle('no-notes', !notes); print(); }),
      pill('워드', () => { saveBlob(file + '.docx', toDocx(doc, notes)); say('워드 파일로 저장했습니다.'); }),
      pill('텍스트', () => { saveBlob(file + '.txt', new Blob(['\uFEFF' + toText(doc, notes)], { type: 'text/plain' })); say('텍스트 파일로 저장했습니다.'); }),
      opt.src ? pill('다른 이름으로 저장', saveAs) : null,
      pill('복사', async () => { try { await navigator.clipboard.writeText(toText(doc, notes)); say('복사했습니다.'); } catch { say('이 브라우저에서는 복사할 수 없습니다. 텍스트로 저장해 주세요.'); } }),
      opt.again ? pill('다시 만들기', () => { opt.again(); }) : null,
      cms ? el('label', { className: 'inc' }, el('input', { type: 'checkbox', checked: notes, onchange: e => { notes = e.target.checked; } }), '내보낼 때 코멘트 포함') : null);
    const name = el('input', { type: 'text', value: file, ariaLabel: '파일 이름' }), go = () => { const n = name.value.replace(/\.html?$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim(); if (!n) return name.focus(); saveBlob(n + '.html', page(n)); saved(n, edits); };
    name.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); };
    const box = naming ? el('div', { className: 'naming' }, name, el('button', { className: 'pill blue', textContent: '저장', onclick: go }), el('button', { className: 'pill', textContent: '취소', onclick: () => { naming = false; draw(); } })) : null;
    const kids = [];
    if (K) {
      const topics = []; for (const l of of('alpswn')) l.k === 'a' || !topics.length ? topics.push([l]) : topics.at(-1).push(l);
      const O = of('o').filter(l => l !== sum), E = of('e'), D = of('d'), G = of('g'), kpi = (n, s, c) => el('div', { className: 'kpi ' + c }, el('b', { textContent: n }), el('span', { textContent: s }));
      kids.push(
        el('div', { className: 'kpis' }, kpi(topics.length, '안건', 'bl'), kpi(D.length, '결정', 'ok'), kpi(G.filter(g => !g.open).length, '챙길 일', ''), kpi(G.filter(g => g.open).length, '미결', 'wa')),
        sum ? card('ins', '한 줄 요약', null, row(sum, 'big', '')) : null,
        card('', '회의 개요', null, ...O.map(l => el('div', { className: 'ov' }, el('span', { className: 'lab', textContent: l.lab }), row(l, '', '')))),
        ...topics.map((t, i) => card('topic', null, null, ...t.map(l => l.k === 'a' ? row(l, 'hl', String(i + 1)) : l.k === 'l' ? row(l, 'lead', '') : l.k === 'p' ? row(l, 'pt', '▪') : l.k === 's' ? row(l, 'sb', '└') : row(l, 'sb ' + (l.k === 'n' ? 'ref' : 'gl'), l.k === 'n' ? '※' : '*')))),
        edit ? el('p', { className: 'tools' }, el('button', { textContent: '＋ 안건', onclick: () => add(of('alpswno').at(-1), blank('a'), blank('l'), blank('p')) })) : null,
        E.length ? card('topic', '※ 기타 사항', E.length, ...E.map(l => row(l, 'pt', '▪'))) : edit ? el('p', { className: 'tools' }, el('button', { textContent: '＋ 기타 사항', onclick: () => add(null, blank('e')) })) : null,
        el('div', { className: 'two' },
          card('', '결정 사항', D.length, ...(D.length ? D.map(l => row(l, 'pt', '✓')) : [el('p', { className: 'none', textContent: NONE.d })]), edit && !D.length ? el('p', { className: 'tools' }, el('button', { textContent: '＋ 결정 사항', onclick: () => add(null, blank('d')) })) : null),
          card('', '챙길 일', G.length, ...(G.length ? G.map(l => row(l, 'pt', '▪', el('span', { className: 'meta' }, edit ? el('button', { className: 'st ' + (l.open ? 'wa' : 'of'), textContent: l.open ? '미결' : '할 일', title: '눌러서 바꾸기', onclick: () => { l.open = !l.open; l.mine = true; changed(); draw(); } }) : l.open ? el('span', { className: 'st wa', textContent: '미결' }) : null, el('span', { className: 'st ' + (l.who ? 'bl' : 'of') }, text(l, 'who', '담당 미정')), el('span', { className: 'st ' + (l.due ? 'bl' : 'of') }, text(l, 'due', '기한 미정'))))) : [el('p', { className: 'none', textContent: NONE.g })]), edit && !G.length ? el('p', { className: 'tools' }, el('button', { textContent: '＋ 챙길 일', onclick: () => add(null, blank('g')) })) : null)),
        of('z').length ? card('', '용어 정리', of('z').length, ...of('z').map(l => row(l, 'pt', '*'))) : null);
    } else kids.push(card('', null, null, ...L().map(l => row(l, 'raw', ''))));
    root.className = 'doc';
    root.replaceChildren(el('header', {}, el('span', { className: 'tag', textContent: doc.name || '회의록' }), title ? el('h1', {}, text(title)) : null, acts, box, bar, help, doc.left ? el('p', { className: 'chk', textContent: `녹취에서 확인하지 않은 곳이 ${doc.left}개 있을 때 만들었습니다.` }) : null, doc.auto ? el('p', { className: 'chk', textContent: `두 번 들은 결과가 달라 AI가 고른 곳이 ${doc.auto}개 들어 있습니다. 중요한 숫자는 확인하세요.` }) : null, bad ? el('p', { className: 'chk', textContent: `숫자 ${bad}개를 확인해 주세요.` }) : null), ...kids.filter(Boolean), undo, unsaved);
  }
  draw();
  if (opt.alone) addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
}
