// 정리·확인에 쓰는 순수 로직. test/notes.test.mjs에서 시험한다.
import { norm, clock } from './core.js';

/** "#양식 이름" 줄로 나뉜 글에서 양식들을 읽는다 */
export const hasForms = text => /^\uFEFF?#양식\s+\S/m.test(text);
export const parseForms = text => text.replace(/^\uFEFF/, '').split(/^#양식\s+/m).slice(1).map(b => { const i = b.indexOf('\n'); return i < 0 ? { name: b.trim(), body: '' } : { name: b.slice(0, i).trim(), body: b.slice(i + 1).trim() }; }).filter(f => f.name && f.body);

/** 삼성 녹음 앱 파일 이름(…_261230_165416)에서 녹음한 때를 읽는다. 없으면 null */
export function dateFromName(name) {
  const m = name.match(/(?:^|\D)(\d{2})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(?:\D|$)/); if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number), t = new Date(2000 + y, mo - 1, d, h, mi);
  if (t.getMonth() !== mo - 1 || t.getDate() !== d || h > 23 || mi > 59) return null;
  return `20${m[1]}년 ${mo}월 ${d}일 ${'일월화수목금토'[t.getDay()]}요일 ${m[4]}:${m[5]}`;
}

const NEG = /(^|\s)못|(^|\s)안(?=\s|$|[되돼된될됩됐하해한할합했가나오와맞좋])|없|않|아니|말고|불가|미정/;
const WHEN = /[월일년]($|\s|에|까|부|은|이|을)|요일|오늘|내일|모레|어제|다음\s*주|이번\s*주|상반기|하반기|분기/;
const TITLE = /회장|사장|부회장|전무|상무|이사|본부장|부장|차장|과장|팀장|그룹장|실장|소장|대표|프로님|교수|박사/;
const NUM = /\d|(^|\s)(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|백|천|만|억|조)(\s|개|명|번|달|시|주|기|호)|[십백천만억]\s?(원|불|달러|개|명|톤)|[일이삼사오육칠팔구수][십백천만억]|[십백천]만|[백천만]억|스무|스물|서른|마흔|쉰|예순|일흔|여든|아흔/;
/** 틀리면 위험한 곳(숫자·이름·날짜·부정어·영어)인가 */
export function isMust(t, terms = []) {
  const both = [t.x || '', t.alt || ''];
  if (both.some(s => NUM.test(s) || TITLE.test(s) || /[A-Za-z]{2}/.test(s.replace(/\b(uh|um|yeah|yes|yep|oh|okay|ok|mhm|so|and|the|a|to|of|it|is|was|that|we|you)\b/gi, '')))) return true;
  if (NEG.test(both[0]) !== NEG.test(both[1]) || WHEN.test(both[0]) !== WHEN.test(both[1])) return true;
  return terms.some(k => [k.term, ...(k.sound || '').split(';')].some(w => norm(w).length > 1 && both.some(s => norm(s).includes(norm(w)))));
}

/** 영어로 말한 줄인가 (번역할 대상) */
export const isEnglish = s => { const e = (s.match(/[A-Za-z]/g) || []).length, k = (s.match(/[가-힣]/g) || []).length; return e > 12 && e > k * 3; };

/** 줄마다 번호를 붙인 글. AI가 근거 줄을 번호로 답하게 한다 */
export const numbered = rows => rows.map((r, i) => `L${i + 1} [${clock(r.t)}] ${r.who}: ${r.x}`).join('\n');

const WORDS = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 하나: 1, 둘: 2, 셋: 3, 넷: 4, 하루: 1, 이틀: 2, 사흘: 3, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const MONTHS = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/g, ORDER = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
export function numbersIn(s) {
  const out = new Set((s.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n => String(parseFloat(n.replace(/,/g, '')))));
  for (const m of s.toLowerCase().matchAll(/(?<![가-힣a-z])(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|하나|둘|셋|넷|하루|이틀|사흘|one|two|three|four|five|six|seven|eight|nine|ten)(?![a-z])/g)) out.add(String(WORDS[m[1]]));
  for (const m of s.toLowerCase().matchAll(MONTHS)) out.add(String(ORDER.indexOf(m[1].slice(0, 3)) + 1));
  return out;
}
/**
 * 정리한 줄의 숫자가 녹취에 있는지 본다. 근거로 댄 줄에 있으면 통과,
 * 녹취의 다른 곳에만 있으면 'other', 아무 데도 없으면 'none'
 */
export function checkNumbers(lines, rows, given = '') {
  const all = numbersIn(rows.map(r => r.x).join('\n')), ok = numbersIn(given);
  return lines.map(l => {
    if (l.k === 'w' || l.k === 'z') return { ...l, bad: [], other: [] }; // 용어 풀이는 녹취가 아니라 일반 지식이다
    const text = `${l.x.replace(/^\s*(\d+[.)]|[①-⑳])\s+/, '')} ${l.due || ''}`, cited = numbersIn(l.refs.map(i => rows[i]?.x || '').join('\n')), bad = [], other = [];
    const known = n => cited.has(n) || ok.has(n), val = s => String(parseFloat(s.replace(/,/g, '')));
    for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
      if (known(val(m[0]))) continue;
      const day = m[0].match(/^(\d{1,2})\.(\d{1,2})$/), date = day && +day[1] <= 12 && +day[2] <= 31 && !all.has(val(m[0])) && /^\s?(일|\(|까지|~)/.test(text.slice(m.index + m[0].length));
      for (const raw of date ? day.slice(1) : [m[0]]) if (!known(val(raw))) (all.has(val(raw)) ? other : bad).push(raw); // 2.15일 = 2월 15일
    }
    return { ...l, bad, other };
  });
}
/** 백업 파일. 키는 절대 넣지 않는다 */
export const makeBackup = (recs, s) => JSON.stringify({ app: 'double-listen', v: 1, recs: recs.map(({ voices, ...r }) => r), terms: s.terms, rules: s.rules, forms: s.forms });
export function readBackup(text) {
  let d; try { d = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  if (d?.app !== 'double-listen' || !Array.isArray(d.recs)) return null;
  return { ...d, recs: d.recs.filter(r => Number.isFinite(r?.id) && typeof r.name === 'string' && Array.isArray(r.parts)) };
}

export const BASE = '회의록';
/** 용어집으로 읽으면 안 되는 글(깨진 백업, 녹취, HTML)인가 */
export const notGlossary = s => /^\uFEFF?\s*[{[<]/.test(s) || (s.match(/^\[\d+:\d+/gm) || []).length > 1;
/** 클로드에게 넘길 녹취록. info: {name, when, duration, people, topic, warn[]}, rows: [{t, who, x}] */
export const claudeText = (info, rows) => ['이 녹취록을 meeting-html-minutes 스킬로 회의록으로 정리해 줘.', '', `[두번듣기 녹취록] ${info.name}`, `녹음한 때: ${info.when || '모름'}`, info.duration ? `길이: ${clock(info.duration)}` : '', info.people?.length ? `참석자: ${info.people.join(', ')}` : '', info.topic ? `주제: ${info.topic}` : '',
  '표시: {가|나}는 두 번 들은 결과가 다른 곳, 뒤에 !가 붙으면 숫자·이름·날짜·부정어처럼 틀리면 안 되는 곳. {가|↑}는 두 번째 결과가 앞줄 표시 안에 이어 적혀 있는 곳. {가|혹시 나}는 가로 들렸지만 이름이 헷갈리기 쉬워 나일 수도 있는 곳', ...(info.warn || []).map(w => `주의: ${w}`)].filter((x, i) => x || i === 1).join('\n') + '\n\n' + rows.map(r => `[${clock(r.t)}] ${r.who}: ${r.x}`).join('\n') + '\n';
/** 받아쓴 그대로의 원본 글. 나중에 고쳐도 바뀌지 않는다 */
export const rawText = (r, when) => [`[녹취 원본] ${r.name}`, `녹음한 때: ${when || '모름'}`, `길이: ${clock(r.duration)}`, '※ AI가 처음 받아쓴 그대로이며, 확인하거나 고친 내용은 들어 있지 않습니다.', '',
  ...r.parts.flatMap((p, i) => p.raw ? [...(r.parts.length > 1 && i && p.group !== 'all' ? [`--- ${clock(p.a)}부터는 화자 번호가 앞부분과 다를 수 있습니다 ---`] : []), ...p.raw.map(l => `[${clock(Math.min(p.a + l.t, p.b))}] 화자${l.s}: ${l.x}`)] : [`[${clock(p.a)}~${clock(p.b)}] (변환하지 못한 구간)`])].join('\n') + '\n';

/** 글 파일을 읽는다. 메모장에서 저장한 옛 한글 파일(euc-kr)과 UTF-16도 읽는다 */
export function decodeText(bytes) {
  const as = (enc, fatal) => new TextDecoder(enc, { fatal }).decode(bytes);
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return as('utf-16le').replace(/^\uFEFF/, '');
  try { return as('utf-8', true).replace(/^\uFEFF/, ''); } catch { return as('euc-kr'); }
}
/** 다른 앱에서 변환한 녹취 글을 [{t, who, x}]로 읽는다. 삼성·오터·이 앱·AI 받아쓰기 모양을 안다. head: 앞에 붙은 머리글, sure: 녹취 모양이 분명한가 */
export function readTranscript(text) {
  const sec = s => s.split(':').reduce((n, v) => n * 60 + +v, 0), head = []; let rows = [];
  const list = text.replace(/[\u2060\u200b\uFEFF]/g, '').split(/\r?\n/).map(s => s.replace(/\*\*/g, '').trim().replace(/^[-*•]\s+(?=\[\d)/, '')).filter(s => s && !/^```/.test(s)); // AI가 붙인 굵게·글머리표는 뗀다
  // 삼성: 발화자 1 (00:12) / 오터: 이름  0:12. 시각으로 끝나는 보통 문장과 가리려고, 오터 모양은 여러 번 나올 때만 이름으로 본다
  const mark = s => { const m = s.match(/^([^:：.,!?[\]]{1,30}?)\s*(?:\(((?:\d+:)?\d+:\d\d)\)|\s((?:\d+:)?\d+:\d\d))$/); return m && { who: m[1].trim(), t: sec(m[2] || m[3]), paren: !!m[2], sure: !!m[2] && /^(발화자|화자|참석자|Speaker)\s*\d+$/i.test(m[1].trim()), wide: /(\s{2,}|\t)[\d:]+$/.test(s) }; };
  const seen = {}; for (const s of list) { const m = mark(s); if (m && !m.sure) seen[m.who] = (seen[m.who] || 0) + 1; }
  const many = Object.values(seen).some(n => n > 1);
  for (const s of list) {
    let m;
    if (m = s.match(/^\[((?:\d+:)?\d+:\d\d)(?:\.\d+)?\]\s*(.*)$/)) { // [00:12] 화자1: 말
      const w = m[2].match(/^([^:：]{1,20})[:：](.*)$/), clockish = w && /\d$/.test(w[1]) && /^\d/.test(w[2]) && !/^(화자|발화자|참석자|Speaker)/i.test(w[1]); // '3:30에 봅시다'의 콜론은 이름이 아니다
      rows.push(w && !clockish ? { t: sec(m[1]), who: w[1].trim(), x: w[2].trim() } : { t: sec(m[1]), who: rows.at(-1)?.who || '화자?', x: m[2] });
    }
    else if ((m = mark(s)) && (m.sure || seen[m.who] > 1 || (many && m.wide) || (m.paren && m.who.length <= 10 && !/\s\S+\s/.test(m.who) && m.t >= (rows.at(-1)?.t ?? 0)))) rows.push({ t: m.t, who: m.who, x: '', src: s });
    else if (rows.length) rows.at(-1).x += (rows.at(-1).x ? ' ' : '') + s;
    else if (!/AI로 생성된/.test(s)) head.push(s);
  }
  for (let i = rows.length - 1; i > 0; i--) if (!rows[i].x && rows[i].src && !(seen[rows[i].who] > 1) && !/\d$/.test(rows[i].who)) { rows[i - 1].x += (rows[i - 1].x ? ' ' : '') + rows[i].src; rows.splice(i, 1); } // 말이 없으면 이름이 아니라 앞사람의 말이다
  rows = rows.map(({ src, ...r }) => r); const sure = rows.length > 1;
  if (!rows.length || head.join(' ').length > 80) rows.unshift(...head.splice(0).map(x => ({ t: 0, who: '화자?', x }))); // 머리글로 보기엔 길면 버리지 않고 본문으로 둔다
  return { rows: rows.filter(r => r.x), head, sure };
}
