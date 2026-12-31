// 처리 과정·비용·정보 보호 안내. 숫자와 약관 내용이 바뀌면 이 파일만 고친다.
import { el } from './doc.js';

/** 1시간 녹음의 대략적인 비용(원). 듣기·회의록·고르기는 26분 녹음으로 잰 값(2026-12)을 늘린 것, 나머지는 어림 */
const LISTEN = 256, WON = { names: 20, minutes: 50, pick: 120, form: 50, korean: 80 };
export function perHour({ pro, twice, only, easy, form, tr }) {
  const w = LISTEN * (pro ? 2.4 : 1) * (twice ? 2 : 1) + WON.names + (only ? 0 : WON.minutes + (twice && easy ? WON.pick : 0) + (form ? WON.form : 0) + (tr ? WON.korean : 0));
  return Math.round(w / 10) * 10;
}
export const won = n => `약 ${n.toLocaleString()}원`;

const step = (who, cls, title, text, out) => el('li', { className: cls }, el('b', { className: 'who', textContent: who }), el('div', {}, el('strong', { textContent: title }), el('p', { textContent: text }), el('small', { className: out ? 'out' : 'in', textContent: out || '휴대폰 안에서만 처리' })));
const flow = (...kids) => el('ol', { className: 'flow' }, ...kids);
const row = (a, b) => el('tr', {}, el('td', { textContent: a }), el('td', { textContent: b }));

export function about(D, cfg) {
  const base = { pro: cfg.model.includes('pro'), twice: cfg.twice }, all = perHour(base), only = perHour({ ...base, only: true });
  const nav = el('p', { className: 'jump' }, ...[['처리 과정', 'a-flow'], ['비용', 'a-cost'], ['정보 보호', 'a-safe']].map(([t, id]) => el('button', { className: 'link', textContent: t, onclick: () => D.querySelector('#' + id).scrollIntoView({ block: 'start' }) })));
  D.replaceChildren(el('h2', { textContent: '어떻게 처리되나요?' }), nav,
    el('h3', { id: 'a-flow', textContent: '1. 녹취록 만들기 (공통)' }),
    flow(step('휴대폰', 'me', '녹음하기', '휴대폰에 있는 녹음 앱으로 녹음하고, 공유로 이 앱에 보냅니다.'),
      step('이 앱', 'app', '작게 줄이고 나누기', '보내기 좋게 압축하고, 25분이 넘으면 조용한 곳에서 나눕니다.'),
      step('제미나이', 'gem', cfg.twice ? '두 번 받아쓰기' : '한 번 받아쓰기', cfg.twice ? '같은 녹음을 따로따로 두 번 듣고 글로 옮깁니다.' : '녹음을 듣고 글로 옮깁니다. 지금은 두 번 듣기가 꺼져 있습니다.', '녹음이 구글로 전송됨'),
      cfg.twice ? step('이 앱', 'app', '두 결과 비교하기', '서로 다른 곳을 노랗게 표시하고, 용어집의 자주 틀리는 말을 고칩니다.') : null,
      step('제미나이', 'gem', '이름 고치기', '용어집과 참석자 이름을 보고 잘못 적힌 이름을 찾습니다. 둘 다 없으면 건너뜁니다.', '녹취 글과 용어 목록이 구글로 전송됨')),
    el('h3', { textContent: '2. 회의록 만들기 (둘 중 하나)' }),
    el('div', { className: 'ways' },
      el('div', {}, el('h4', { textContent: '회의록까지 만들기' }), flow(step('제미나이', 'gem', '안건별로 정리', '결정 사항, 챙길 일, 용어 설명까지 씁니다.', '녹취 글이 구글로 전송됨'), step('이 앱', 'app', '숫자 확인', '녹취에 없는 숫자가 있으면 알려 줍니다.'))),
      el('div', {}, el('h4', { textContent: '녹취록만 만들기' }), flow(step('나', 'me', '클로드로 보내기', '단추를 눌러 공유 목록에서 Claude를 고릅니다.', '녹취 글이 Anthropic으로 전송됨'), step('클로드', 'cla', '안건별로 정리', '쓰고 있는 클로드 구독 안에서 회의록을 만듭니다. 제미나이 비용은 들지 않습니다.', '클로드에서 처리')))),
    el('h3', { textContent: '3. 확인하기' }),
    flow(step('나', 'me', '노란 곳 듣고 고르기', '누르면 앞뒤 5초가 재생되고, 둘 중에 고르거나 직접 적습니다. 가벼운 회의는 AI에게 맡기고 건너뛸 수 있습니다.')),
    el('h3', { id: 'a-cost', textContent: '비용 (1시간 녹음 기준)' }),
    el('p', { className: 'hint', textContent: `지금 설정: ${cfg.model.includes('pro') ? 'Pro' : 'Flash'} · ${cfg.twice ? '두 번' : '한 번'} 듣기. 제미나이 요금이며 말의 양에 따라 달라집니다.` }),
    el('table', {}, row('녹취록만 만들기', won(only)), row('회의록까지 만들기', won(all)), row('다르게 들린 부분을 AI가 고르면', cfg.twice ? `+${WON.pick}원` : '두 번 들을 때만 가능'), row('다른 양식을 하나 더 만들면', `+${WON.form}원`), row('영어 번역을 붙이면 (모두 영어일 때)', `+${WON.korean}원`),
      row(cfg.twice ? '한 번만 들으면' : '두 번 들으면', `회의록까지 ${won(perHour({ ...base, twice: !cfg.twice }))}`), row(base.pro ? 'Flash로 바꾸면' : 'Pro로 바꾸면', `회의록까지 ${won(perHour({ ...base, pro: !base.pro }))}`)),
    el('p', { className: 'hint', textContent: '실제로 든 금액은 녹취 화면의 이름 아래에 나옵니다.' }),
    el('h3', { id: 'a-safe', textContent: '정보 보호: 유료 키와 무료 키의 차이' }),
    el('table', {}, el('tr', {}, el('th', { textContent: '' }), el('th', { textContent: '유료 키' }), el('th', { textContent: '무료 키' })),
      ...[['AI 학습·제품 개선', '쓰지 않음', '쓰일 수 있음'], ['사람이 볼 수 있나', '부정 사용이 의심될 때 권한 있는 구글 직원만', '검토자가 읽을 수 있음'], ['보관', '부정 사용 확인용으로 55일', '기간을 따로 확인해야 함'], ['업무 녹음', '회사 규정이 허용하면 가능', '쓰지 마세요']].map(r => el('tr', {}, ...r.map(x => el('td', { textContent: x }))))),
    el('p', { textContent: '유료 키는 구글 AI Studio에서 결제를 설정한 프로젝트의 키입니다. 유료 키를 쓰면 보호 수준이 올라가지만, 녹음이 구글로 나가는 것은 같습니다. 그래서 회사 밖으로 보내면 안 되는 회의는 유료 키로도 올리지 마세요.' }),
    el('ul', { className: 'tips' }, ...['AI Studio의 로그나 데이터세트를 구글과 “공유”하면 유료여도 제품 개선에 쓰일 수 있으니 공유하지 마세요.', 'AI Studio 로그에 녹취가 남을 수 있습니다. 필요 없으면 로그 설정에서 끄세요.', '녹음에는 상대방의 목소리도 들어 있습니다. 상대방에게 알렸는지도 확인하세요.', '이 앱에는 서버가 없습니다. 키, 녹취, 회의록은 이 휴대폰에만 저장됩니다.'].map(x => el('li', { textContent: x }))),
    el('p', { className: 'hint' }, '2026년 12월에 구글 문서로 확인한 내용입니다. 바뀔 수 있으니 ', el('a', { href: 'https://ai.google.dev/gemini-api/terms', target: '_blank', rel: 'noopener', textContent: '구글 약관' }), '도 확인하세요.'),
    el('button', { className: 'ghost', textContent: '닫기', onclick: () => D.close() }));
  D.showModal(); D.scrollTop = 0;
}
