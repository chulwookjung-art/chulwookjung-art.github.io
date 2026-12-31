// 화면과 무관한 순수 로직: 결과 해석, 두 결과 비교, 용어집 교정. test/core.test.mjs에서 시험한다.

const FILLER = new Set('어 음 네 예 아 응 그 뭐 이제 인제 이게 좀 조금 막 에 에이 참 저 자 고 하 허 어허 어어 흠 um uh mhm yeah yep oh okay ok hmm uh-huh 웃음'.split(' '));
// 숫자 사이의 소수점은 남긴다 (3.7과 37은 다른 값)
export const norm = s => s.toLowerCase().replace(/(?<!\d)\.|\.(?!\d)/g, '').replace(/[^0-9a-z가-힣%$&.]/g, '');

const COUNT = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
// 뜻이 같은 표기를 하나로: 한 시간=1시간, 조사·말투 차이. 비교에만 쓰고 글은 바꾸지 않는다.
const canon = s => s.replace(/\(웃음\)|\[웃음\]/g, ' ').replace(/(^|\s)(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?=(시간|명|번|개|달|주|가지|곳|분)([^가-힣]|$|정도|쯤|이|은|을|만|에|의))/g, (_, a, n) => a + COUNT[n])
  .split(/\s+/).map(norm).filter(w => w && !FILLER.has(w))
  .map(w => w.length > 1 && /[가-힣]$/.test(w) ? w.replace(/(으로|에서|은|는|이|가|을|를|의|에|도|로|와|과|요)$/, '') || w : w)
  .map(w => ({ 건: '거', 것: '거', 고런: '그런', 고것: '그것', 그럼: '그러면' })[w] || w).join('');
/** 표시할 필요가 없는 차이인가. 숫자·영어·부정어가 걸리면 언제나 표시한다. */
function trivial(x, alt, near) {
  if (canon(x) === canon(alt)) return true;
  const one = !norm(x) ? alt : !norm(alt) ? x : null; if (one === null) return false;
  const c = norm(one);
  if (/[0-9a-z%$]/.test(c) || /^(안|못|비)$/.test(c)) return false;
  return c.length <= 1 || (c.length >= 2 && near.includes(c)); // 한쪽에만 있는 외마디, 또는 말더듬(바로 옆에 같은 말)
}

/** "[mm:ss] 화자1: 내용" 줄들을 [{t, s, x}]로. 형식을 벗어난 줄은 앞 줄에 붙인다. */
export function parseTranscript(text) {
  const out = [];
  // AI가 줄바꿈 없이 이어 쓸 때가 있어, 줄 가운데의 시각 표시에서도 나눈다
  for (const raw of text.replace(/[ \t]*(\**\[(?:\d+:)?\d+:\d\d(?:\.\d+)?\]\**\s*\**화자\s*\d+)/g, '\n$1').split('\n')) {
    const line = raw.replace(/\*\*/g, '').trim();
    if (!line || /^```/.test(line)) continue;
    const m = line.match(/^\[(?:(\d+):)?(\d+):(\d+)(?:\.\d+)?\]\s*(?:화자\s*(\d+)\s*[:：])?\s*(.*)$/);
    if (m) out.push({ t: (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3], s: m[4] || out.at(-1)?.s || '1', x: m[5].trim() });
    else if (out.length) out.at(-1).x += ' ' + line;
    else out.push({ t: 0, s: '1', x: line });
  }
  return out.filter(l => l.x);
}

/** 화자마다 가장 길게 혼자 말한 3~10초를 고른다. 같은 회의의 다른 부분에서 같은 사람을 찾는 견본으로 쓴다. */
export function pickVoices(lines, known = []) {
  const best = {};
  lines.forEach((l, i) => {
    const next = lines[i + 1]; if (!next || known.includes(l.s) || l.x.length < 12) return;
    const d = Math.min(next.t - l.t, 30); if (d >= 3 && d > (best[l.s]?.d || 0)) best[l.s] = { d, t: l.t };
  });
  return Object.entries(best).map(([s, { d, t }]) => ({ s, a: t + .3, b: t + Math.min(d, 10) - .3 }));
}

/** 같은 화자가 이어 말한 줄을 읽기 좋은 문단으로 묶는다. 묶기 전의 시각은 m: [[글자 자리, 줄 시작부터 몇 초]]에 남긴다 */
export function mergeLines(lines, max = 220) {
  const out = [];
  for (const l of lines) {
    const p = out.at(-1);
    if (p && p.s === l.s && p.x.length + l.x.length < max && l.t - p.end < 20) { p.m.push([p.x.length + 1, l.t - p.t]); p.x += ' ' + l.x; p.end = l.t; }
    else out.push({ ...l, end: l.t, m: [[0, 0]] });
  }
  return out.map(({ t, s, x, m }) => ({ t, s, x, ...(m.length > 1 ? { m } : {}) }));
}
/** 줄 안의 at번째 글자를 말한 때를 어림한다. next = 다음 줄이 시작하는 때 */
export function whenSaid(l, at, len, next) {
  const m = l.m || [[0, 0]], i = Math.max(0, m.findLastIndex(q => q[0] <= at)), [c, d] = m[i], end = m[i + 1], n = Math.max(1, (end ? end[0] : len) - c), gap = Math.max(0, (end ? l.t + end[1] : next) - l.t - d);
  return l.t + d + Math.min(gap, n / 5) * Math.min(1, (at - c) / n); // 말은 1초에 다섯 글자쯤이고, 그 뒤는 쉰 것으로 본다
}

/** Myers 비교. 같은 글자 구간을 [a, b, 길이]로 돌려준다. 너무 다르면(메모리가 차이의 제곱으로 는다) null. */
export function matchRuns(a, b, limit = 4000) {
  const n = a.length, m = b.length, max = n + m, v = new Int32Array(2 * max + 2), trace = [];
  let d = 0;
  outer: for (; d <= max; d++) {
    if (d > limit) return null;
    trace.push(v.slice(max - d, max + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[max + k - 1] < v[max + k + 1]) ? v[max + k + 1] : v[max + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[max + k] = x;
      if (x >= n && y >= m) break outer;
    }
  }
  const pairs = [];
  let x = n, y = m;
  for (; d >= 0 && (x > 0 || y > 0); d--) {
    const row = trace[d], at = k => row[k + d] ?? -1, k = x - y;
    const pk = d === 0 ? 0 : (k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1);
    const px = d === 0 ? 0 : at(pk), py = d === 0 ? 0 : px - pk;
    while (x > px && y > py && a[x - 1] === b[y - 1]) { x--; y--; pairs.push([x, y]); }
    x = px; y = py;
  }
  const runs = [];
  for (const [i, j] of pairs.reverse()) {
    const r = runs.at(-1);
    if (r && r[0] + r[2] === i && r[1] + r[2] === j) r[2]++; else runs.push([i, j, 1]);
  }
  return runs;
}

const wordsOf = lines => {
  const words = []; let chars = '';
  lines.forEach((l, li) => l.x.split(/\s+/).filter(Boolean).forEach(w => {
    const c = norm(w); words.push({ w, li, a: chars.length, b: chars.length + c.length }); chars += c;
  }));
  return { words, chars };
};

/**
 * 첫 번째 결과를 바탕으로, 두 번째 결과와 다른 곳을 표시한다.
 * 두 결과가 너무 다르면 null. 줄마다 toks: 문자열(같은 곳) 또는 {k:'diff', x:첫 결과, alt:둘째 결과}
 */
export function compare(linesA, linesB) {
  const A = wordsOf(linesA), B = wordsOf(linesB);
  // 1~2글자만 우연히 맞은 구간은 '같은 곳'으로 보지 않는다
  const found = matchRuns(A.chars, B.chars); if (!found) return null;
  const runs = found.filter(r => r[2] >= 3 || A.chars.length < 12);
  runs.push([A.chars.length, B.chars.length, 0]);
  const hunks = [];
  let pa = 0, pb = 0;
  const wordRange = (W, s, e) => { // 글자 범위에 걸친 낱말 범위. 빈 범위면 그 자리의 낱말 경계
    let i = W.words.findIndex(w => w.b > s); if (i < 0) i = W.words.length;
    let j = i; while (j < W.words.length && W.words[j].a < e) j++;
    return [i, j];
  };
  const mapEdge = (pos, from, to, end) => { // A 위치 ↔ B 위치
    for (const r of runs) if (pos >= r[from] && pos <= r[from] + r[2]) return r[to] + pos - r[from];
    return end;
  };
  for (const [ra, rb, len] of runs) {
    if (ra > pa || rb > pb) {
      let [a0, a1] = [pa, ra], [b0, b1] = [pb, rb];
      for (let i = 0; i < 6; i++) { // 양쪽 모두 낱말 경계에 맞을 때까지 넓힌다
        const [i0, i1] = wordRange(A, a0, a1), [j0, j1] = wordRange(B, b0, b1);
        const na0 = i1 > i0 ? Math.min(a0, A.words[i0].a) : (A.words[i0] && A.words[i0].a < a0 ? A.words[i0].a : a0);
        const na1 = i1 > i0 ? Math.max(a1, A.words[i1 - 1].b) : (na0 < a0 ? A.words[i0].b : a1);
        const nb0 = j1 > j0 ? Math.min(b0, B.words[j0].a) : (B.words[j0] && B.words[j0].a < b0 ? B.words[j0].a : b0);
        const nb1 = j1 > j0 ? Math.max(b1, B.words[j1 - 1].b) : (nb0 < b0 ? B.words[j0].b : b1);
        const ma0 = Math.min(na0, nb0 < b0 ? mapEdge(nb0, 1, 0, na0) : na0), ma1 = Math.max(na1, nb1 > b1 ? mapEdge(nb1, 1, 0, na1) : na1);
        const mb0 = Math.min(nb0, na0 < a0 ? mapEdge(na0, 0, 1, nb0) : nb0), mb1 = Math.max(nb1, na1 > a1 ? mapEdge(na1, 0, 1, nb1) : nb1);
        const same = ma0 === a0 && ma1 === a1 && mb0 === b0 && mb1 === b1;
        [a0, a1, b0, b1] = [ma0, ma1, mb0, mb1];
        if (same) break;
      }
      const h = hunks.at(-1);
      if (h && a0 <= h[1] && b0 <= h[3]) { h[1] = Math.max(h[1], a1); h[3] = Math.max(h[3], b1); }
      else hunks.push([a0, a1, b0, b1]);
    }
    pa = ra + len; pb = rb + len;
  }
  const out = linesA.map(l => ({ t: l.t, s: l.s, ...(l.m ? { m: l.m } : {}), toks: [] }));
  const push = (li, tok) => {
    const T = out[li].toks;
    if (typeof tok === 'string' && typeof T.at(-1) === 'string') T[T.length - 1] += ' ' + tok; else T.push(tok);
  };
  let w = 0;
  for (const [a0, a1, b0, b1] of hunks) {
    const [i0, i1] = a1 > a0 ? wordRange(A, a0, a1) : [wordRange(A, a0, a0)[0], wordRange(A, a0, a0)[0]];
    const alt = b1 > b0 ? B.words.slice(...wordRange(B, b0, b1)).map(x => x.w).join(' ') : '';
    const mine = A.words.slice(i0, i1);
    const x = mine.map(q => q.w).join(' ');
    const near = norm(A.words.slice(Math.max(0, i0 - 3), i0).concat(A.words.slice(i1, i1 + 3)).map(q => q.w).join(''));
    if (norm(x) === norm(alt) || trivial(x, alt, near)) continue;
    while (w < i0) { push(A.words[w].li, A.words[w].w); w++; }
    if (i0 < w) continue;
    if (!mine.length) { push(A.words[Math.max(0, i0 - 1)]?.li ?? 0, { k: 'diff', x: '', alt }); continue; }
    // 여러 줄에 걸치면 줄마다 나누고, 다른 후보는 첫 줄에 보인다
    let first = true; const g = A.words[i0].li !== A.words[i1 - 1].li ? { g: i0, n: new Set(A.words.slice(i0, i1).map(q => q.li)).size } : {};
    for (let i = i0; i < i1;) {
      const li = A.words[i].li; let j = i; while (j < i1 && A.words[j].li === li) j++;
      push(li, { k: 'diff', x: A.words.slice(i, j).map(q => q.w).join(' '), alt: first ? alt : '', ...g, ...(first ? {} : { cont: true }) });
      first = false; i = j;
    }
    w = i1;
  }
  while (w < A.words.length) { push(A.words[w].li, A.words[w].w); w++; }
  return out.map(l => ({ ...l, toks: withSpaces(l.toks) }));
}

// 띄어쓰기를 문자열 조각 안에 담아, 조각을 그냥 이어 붙이면 원래 문장이 되게 한다
function withSpaces(toks) {
  const out = [];
  toks.forEach((t, i) => {
    if (i) {
      if (typeof t === 'string') t = ' ' + t;
      else if (typeof out.at(-1) === 'string') out[out.length - 1] += ' ';
      else out.push(' ');
    }
    out.push(t);
  });
  return out;
}

/**
 * 용어집을 너그럽게 읽는다. 한 글에 섞여 있어도 된다.
 *  - 표 파일: '표기' 머리글(용어) / '잘못 들린 말' 머리글(자동 교정)
 *  - 손으로 쓴 줄: "한빈 → 한빛", "한빈 = 한빛 (건설, 계약)", "김민수", "김민수, 이영희"
 */
export function parseGlossary(text) {
  const terms = [], rules = []; let head = null;
  const list = s => (s || '').split(',').map(c => c.trim()).filter(Boolean);
  for (const line of text.replace(/\uFEFF/g, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const c = line.split('\t').map(v => v.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"'));
    if (c.length > 1 && (c[0] === '잘못 들린 말' || c[0] === '헷갈리는 말' || c.includes('표기'))) { head = c; continue; }
    if (head && c.length > 1) {
      if (head[0] === '잘못 들린 말') { if (c[0] && c[1]) rules.push({ wrong: c[0], right: c[1], ctx: list(c[2]) }); }
      else if (head[0] === '헷갈리는 말') { if (c[0] && c[1]) rules.push({ wrong: c[0], right: c[1], ctx: list(c[2]), ask: true, ...(c[3] ? { why: c[3] } : {}) }); }
      else { const v = c[head.indexOf('표기')]; if (v) terms.push({ term: v, sound: c[head.indexOf('들리는 말')] || '', ...(c[head.indexOf('뜻')] ? { desc: c[head.indexOf('뜻')] } : {}) }); }
      continue;
    }
    const m = line.match(/^\s*(.+?)\s*(?:→|->|=>|=)\s*(.+?)\s*(?:\(([^)]*)\))?\s*$/);
    if (m) rules.push({ wrong: m[1], right: m[2], ctx: list(m[3]) });
    else if (c.length > 1) terms.push({ term: c[0], sound: c[1] });
    else list(line).forEach(term => terms.push({ term, sound: '' }));
  }
  return { terms: terms.filter(x => x.term), rules };
}
export const formatGlossary = ({ terms, rules }) => ['표기\t들리는 말\t뜻', ...terms.map(x => `${x.term}\t${x.sound}\t${x.desc || ''}`), '', '잘못 들린 말\t바른 표기\t문맥어', ...rules.filter(x => !x.ask).map(x => `${x.wrong}\t${x.right}\t${x.ctx.join(',')}`), '', '헷갈리는 말\t혹시 이 말\t문맥어\t이유', ...rules.filter(x => x.ask).map(x => `${x.wrong}\t${x.right}\t${x.ctx.join(',')}\t${x.why || ''}`)].join('\n') + '\n';

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 한 글자 규칙은 낱말이 거기서 끝나거나 조사가 붙을 때만 쓴다 ('구매'의 '구'를 고치지 않게)
const JOSA = /^(?![가-힣])|^(은|는|이|가|을|를|의|에|도|만|로|와|과|하고|에서|까지|부터)(?![가-힣])/;
// 사전마다 찾는 식을 한 번만 만든다 (줄마다 다시 만들지 않게)
const built = new WeakMap();
const finder = rules => {
  if (!built.has(rules)) { const byWord = new Map(rules.map(r => [r.wrong, r])); built.set(rules, { byWord, re: new RegExp('(?<![가-힣A-Za-z])(' + [...byWord.keys()].sort((a, b) => b.length - a.length).map(esc).join('|') + ')(?![A-Za-z])', 'g') }); }
  return built.get(rules);
};
/** 문맥어가 근처(60자)에 있는가. !로 시작하는 말이 바로 옆(12자)에 있으면 아니다 */
const fits = (ctx, near, beside) => { const yes = ctx.filter(c => c[0] !== '!'); return !ctx.some(c => c[0] === '!' && beside.includes(c.slice(1))) && (!yes.length || yes.some(c => near.includes(c))); };
/** 오인식 사전으로 고칠 자리들: [{i, len, right}] */
export function findRules(text, rules) {
  if (!rules.length) return [];
  const { byWord, re } = finder(rules);
  const hits = [];
  for (const m of text.matchAll(re)) {
    const r = byWord.get(m[1]), end = m.index + m[1].length;
    const near = text.slice(Math.max(0, m.index - 60), m.index) + ' ' + text.slice(end, end + 60);
    if (((m[1].length > 1 && !(r.ask && /[가-힣]$/.test(m[1]))) || JOSA.test(text.slice(end))) && fits(r.ctx, near, text.slice(Math.max(0, m.index - 12), m.index) + ' ' + text.slice(end, end + 12))) hits.push({ i: m.index, len: m[1].length, right: r.right, ...(r.ask ? { ask: true, why: r.why } : {}) });
  }
  return hits;
}
const applyHits = (s, hits) => hits.reduceRight((t, h) => t.slice(0, h.i) + h.right + t.slice(h.i + h.len), s);

/** 고칠 자리를 줄에 반영한다. 원문은 from에 남긴다. 헷갈리기 쉬운 말(ask)은 고치지 않고 두 후보로 표시해 사람이 고르게 한다. 결과가 갈린 곳은 양쪽 후보에 모두 적용한다. */
export function applyRules(lines, rules) {
  const all = lines.map(l => plain(l.toks));
  return lines.map((l, li) => {
    const before = (all[li - 1] || '').slice(-60) + ' ', after = ' ' + (all[li + 1] || '').slice(0, 60);
    const full = before + all[li] + after, hits = findRules(full, rules);
    let pos = before.length; const toks = [];
    for (const t of l.toks) {
      const s = typeof t === 'string' ? t : t.x;
      const mine = hits.filter(h => h.i >= pos && h.i + h.len <= pos + s.length).map(h => ({ ...h, i: h.i - pos }));
      pos += s.length;
      if (typeof t !== 'string') {
        if (t.k !== 'diff') { toks.push(t); continue; }
        const x = applyHits(s, mine.filter(h => !h.ask)), alt = applyHits(t.alt, findRules(t.alt + ' ' + all[li], rules).filter(h => !h.ask && h.i + h.len <= t.alt.length));
        toks.push(norm(x) === norm(alt) && x !== s ? { k: 'fix', x, from: s } : { ...t, x, alt });
        continue;
      }
      let at = 0;
      for (const h of mine) {
        if (h.i > at) toks.push(s.slice(at, h.i));
        const from = s.substr(h.i, h.len); toks.push(h.ask ? { k: 'diff', x: from, alt: h.right, must: true, why: h.why || '비슷하게 들리는 말입니다' } : { k: 'fix', x: h.right, from }); at = h.i + h.len;
      }
      if (at < s.length) toks.push(s.slice(at));
    }
    return { ...l, toks };
  });
}

const digits = s => (s.match(/\d+/g) || []).join(',');
/**
 * AI가 제안한 이름 교정을 검사해 반영한다. 용어집에 있는 표기로만, 숫자는 그대로일 때만,
 * 제안한 문장 조각이 실제로 있을 때만 고친다.
 */
export function applyPatches(lines, patches, terms) {
  const known = new Map(terms.map(t => [t.term, (t.sound || '').split(';').map(norm)])); let n = 0;
  const out = lines.map(l => ({ ...l, toks: [...l.toks] })), names = new Set([...known.keys()].map(norm));
  for (const p of patches) {
    const { quote = '', wrong = '', right = '' } = p || {};
    if (!known.has(right) || norm(wrong).length < 2 || norm(wrong) === norm(right) || known.get(right).includes(norm(wrong)) || digits(wrong) !== digits(right)) continue;
    if (!quote.includes(wrong)) continue;
    search: for (const l of out) for (let i = 0; i < l.toks.length; i++) {
      const s = l.toks[i]; if (typeof s !== 'string') continue;
      const at = s.indexOf(quote); if (at < 0) continue;
      const a = at + quote.indexOf(wrong), rest = [s.slice(0, a), names.has(norm(wrong)) ? { k: 'diff', x: wrong, alt: right, must: true, why: '둘 다 용어집에 있는 이름입니다' } : { k: 'fix', x: right, from: wrong }, s.slice(a + wrong.length)].filter(Boolean);
      l.toks.splice(i, 1, ...rest); n++; break search;
    }
  }
  return { lines: out, n };
}

/** 빠진 구간이 있을 수 있는지 살핀다. */
export function gaps(linesA, linesB, dur) {
  const warn = [], len = L => L.reduce((n, l) => n + norm(l.x).length, 0), last = linesA.at(-1)?.t ?? 0;
  if (dur - last > 90) warn.push(`마지막 ${Math.round((dur - last) / 60 * 10) / 10}분에 받아쓴 말이 없습니다. 조용한 구간인지 확인하세요.`);
  if (linesB) { const a = len(linesA), b = len(linesB); if (Math.min(a, b) < Math.max(a, b) * .8) warn.push('두 번 들은 결과의 길이가 많이 다릅니다. 한쪽에서 빠진 구간이 있을 수 있습니다.'); }
  return warn;
}

/** 표시를 뺀 글 그대로 */
export const plain = toks => toks.map(t => typeof t === 'string' ? t : t.x).join('');
/** 확인하지 않은 곳은 낱말 뒤에 (?), 한 번만 들린 말은 [말?] */
export const lineText = l => l.toks.map(t => typeof t === 'string' ? t : t.k === 'diff' && !t.ok ? (t.x ? `${t.x}(?)` : t.alt ? `[${t.alt}?]` : '') : t.x).join('').replace(/\s+/g, ' ').trim();
/** 갈린 말 하나와 묶인 조각들 [{q, l}]. 여러 줄에 걸친 말은 번호(g)가 같다 */
export const groupOf = (lines, t) => lines.flatMap(l => l.toks.filter(q => q === t || (t.g != null && q.k === 'diff' && q.g === t.g)).map(q => ({ q, l })));
/** 묶음을 첫 번째(1) 또는 두 번째(2) 결과로 맞춘다. 몇 번을 불러도 결과가 같다. 말이 바뀐 줄의 옛 번역은 지운다 */
export const setSide = (group, side) => group.forEach(({ q, l }) => { if ((q.side || 1) !== side) { [q.x, q.alt] = [q.alt, q.x]; q.side = side; delete l.ko; } q.ok = true; delete q.auto; });
/** AI가 고른 쪽을 반영한다. 그 사이 사람이 고른 곳은 건드리지 않는다 */
export const choose = (group, side) => { if (group.some(d => d.q.ok || !d.l.toks.includes(d.q))) return; setSide(group, side); group.forEach(d => { d.q.auto = true; }); };
/** AI가 고른 곳을 고르기 전으로 되돌린다 */
export const unchoose = lines => lines.forEach(l => l.toks.forEach(q => { if (q.auto) { setSide([{ q, l }], 1); delete q.ok; delete q.side; } }));
/** AI에게 고르게 할 갈린 곳들. skipMust면 틀리면 안 되는 곳은 남긴다. 앞 조각이 이미 고쳐진 나머지 조각은 사람이 보게 둔다 */
export function splits(lines, skipMust) {
  const D = lines.flatMap(l => l.toks.filter(t => t.k === 'diff')), old = new Set(D.filter((t, i) => t.g == null && D[i + 1]?.cont && D[i + 1].g == null)); // 묶음 번호가 없던 때의 녹취는 여러 줄에 걸친 곳을 사람이 보게 둔다
  return lines.flatMap((l, li) => l.toks.flatMap((t, ti) => {
    if (t.k !== 'diff' || t.ok || t.cont || old.has(t)) return []; const group = groupOf(lines, t); if (group.length < (t.n || 1)) return []; if (skipMust && group.some(d => d.q.must)) return [];
    const at = l.toks.map((q, i) => i === ti ? '【 】' : typeof q === 'string' ? q : q.x).join(''), near = (q, a, b) => q ? plain(q.toks).slice(a, b) : '';
    return [{ group, ...(t.why ? { why: t.why } : {}), a: group.map(d => d.q.x).join(' ').trim(), b: t.alt, line: [near(lines[li - 1], -120), at, near(lines[li + 1], 0, 120)].filter(Boolean).join(' / ') }];
  }));
}
/** 갈린 곳에 두 결과를 함께 적은 글: {첫 번째|두 번째}, 꼭 확인할 곳은 뒤에 !, ↑는 두 번째 결과가 앞줄에 이어 적혀 있다는 뜻 */
export const bothText = l => l.toks.map(t => typeof t === 'string' ? t : t.k === 'diff' && !t.ok ? t.why ? `{${t.x}|혹시 ${t.alt}}!` : `{${t.x}|${t.cont && !t.alt ? '↑' : t.alt}}${t.must ? '!' : ''}` : t.x).join('').replace(/\s+/g, ' ').trim();
export const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0'); return (h ? h + ':' : '') + p(Math.floor(s / 60) % 60) + ':' + p(s % 60); };

const TAIL = /(으로|에서|까지|부터|이라고|라고|은|는|이|가|을|를|의|에|도|만|로|와|과|랑|이나)$/;
const VERB = /(다|요|죠|까|며|면|고|지만|는데|거든|니까|해서|어서|아서)$/;
/** 사람이 고친 말에서 용어집에 넣을 만한 것만 고른다. 숫자, 말투, 긴 문장은 뺀다 */
export function lesson(wrong, right) {
  let [w, r] = [wrong, right].map(s => (s || '').trim().replace(/[.,!?]+$/, '')); const W = w.split(/\s+/), R = r.split(/\s+/); while (W.length === R.length && R.length > 1 && VERB.test(R.at(-1))) { W.pop(); R.pop(); } [w, r] = [W.join(' '), R.join(' ')]; // 뒤에 붙은 말투는 떼고 이름만 본다
  const a = w.match(TAIL)?.[0], b = r.match(TAIL)?.[0], kin = j => ({ 가: '이', 는: '은', 를: '을', 와: '과', 로: '으로' })[j] || j;
  if (b && a && kin(a) === kin(b) && norm(r).length > b.length + 1 && norm(w).length > a.length + 1) { w = w.slice(0, -a.length); r = r.slice(0, -b.length); }
  const ok = s => norm(s).length >= 2 && norm(s).length <= 24 && s.split(/\s+/).length <= 3 && !/\d|\[불명확/.test(s);
  return ok(w) && ok(r) && norm(w) !== norm(r) && !VERB.test(r) && !FILLER.has(r) && !FILLER.has(w) ? { wrong: w, right: r } : null;
}
