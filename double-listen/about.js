// 처리 과정·비용·정보 보호 안내. 숫자와 약관 내용이 바뀌면 이 파일만 고친다.
import { el } from './doc.js';
import { flashUp, WAYS } from './gemini.js';

/** 1시간 녹음의 대략적인 비용(원). 26분 녹음으로 잰 값(2026-12)을 늘린 것, form·korean은 어림. Flash 값은 2026년 요금이며 2027년부터 두 배 */
const HEAR = { flash: 228, lite: 100, pro: 620 }, WON = { names: 20, minutes: 50, pick: 120, form: 50, korean: 80 };
const kind = m => m.includes('pro') ? 'pro' : m.includes('lite') ? 'lite' : 'flash';
export function perHour({ way = 'mix', only, easy, form, tr }, when) {
  const k = flashUp(when), by = WAYS[way].by, w = by.reduce((n, m) => n + HEAR[kind(m)] * (kind(m) === 'flash' ? k : 1), 0) + k * (WON.names + (only ? 0 : WON.minutes + (by.length > 1 && easy ? WON.pick : 0) + (form ? WON.form : 0) + (tr ? WON.korean : 0)));
  return Math.round(w / 10) * 10;
}
/** 영업일마다 1시간씩 1년 쓸 때(주말·공휴일을 빼면 한 해 약 250일). 앞으로 낼 돈이므로 2027년 요금부터 적용한다 */
const DAYS = 250;
export const perYear = (o, when = new Date()) => DAYS * perHour(o, new Date(Math.max(when, new Date(2027, 0, 1))));
export const yearly = (o, when = new Date()) => `영업일마다 1시간 사용 시 1년 약 ${Math.round(perYear(o, when) / 1e4)}만 원${flashUp(when) > 1 ? '' : ' (2027년 요금 기준)'}`;
const plus = n => `+${n * flashUp()}원`;
export const won = n => `약 ${n.toLocaleString()}원`;

const step = (who, cls, title, text, out) => el('li', { className: cls }, el('b', { className: 'who', textContent: who }), el('div', {}, el('strong', { textContent: title }), el('p', { textContent: text }), el('small', { className: out ? 'out' : 'in', textContent: out || '휴대폰 안에서만 처리' })));
const flow = (...kids) => el('ol', { className: 'flow' }, ...kids);
const row = (a, b) => el('tr', {}, el('td', { textContent: a }), el('td', { textContent: b }));

export function about(D, cfg, at) {
  const base = { way: cfg.way }, all = perHour(base), only = perHour({ ...base, only: true });
  const nav = el('p', { className: 'jump' }, ...[['처리 과정', 'a-flow'], ['비용', 'a-cost'], ['정보 보호', 'a-safe']].map(([t, id]) => el('button', { className: 'link', textContent: t, onclick: () => D.querySelector('#' + id).scrollIntoView({ block: 'start' }) })));
  D.replaceChildren(el('h2', { textContent: '어떻게 처리되나요?' }), nav,
    el('h3', { id: 'a-flow', textContent: '1. 녹취록 만들기 (공통)' }),
    flow(step('휴대폰', 'me', '녹음하기', '휴대폰에 있는 녹음 앱으로 녹음하고, 공유로 이 앱에 보냅니다.'),
      step('이 앱', 'app', '작게 줄이고 나누기', '보내기 좋게 압축하고, 25분이 넘으면 조용한 곳에서 나눕니다.'),
      step('제미나이', 'gem', cfg.twice ? '두 번 받아쓰기' : '한 번 받아쓰기', cfg.twice ? '같은 녹음을 두 모델이 따로 듣고 글로 옮깁니다. 서로 다르게 들은 곳이 틀리기 쉬운 곳입니다.' : '녹음을 듣고 글로 옮깁니다. 지금은 두 번 듣기가 꺼져 있습니다.', '녹음이 구글로 전송됨'),
      cfg.twice ? step('이 앱', 'app', '두 결과 비교하기', '서로 다른 곳을 노랗게 표시하고, 용어집의 자주 틀리는 말을 고칩니다.') : null,
      step('제미나이', 'gem', '이름 고치기', '기본 용어집, 내가 더한 용어, 참석자 이름을 보고 잘못 적힌 이름을 찾습니다. 헷갈리는 이름은 바꾸지 않고 물어봅니다.', '녹취 글과 용어 목록이 구글로 전송됨')),
    el('h3', { textContent: '2. 회의록 만들기 (고른 방법에 따라)' }),
    el('div', { className: 'ways' },
      el('div', {}, el('h4', { textContent: '간편하게' }), flow(step('제미나이', 'gem', '안건별로 정리', '결정 사항, 챙길 일, 용어 설명까지 씁니다.', '녹취 글이 구글로 전송됨'), step('이 앱', 'app', '숫자 확인', '녹취에 없는 숫자가 있으면 알려 줍니다.'))),
      el('div', {}, el('h4', { textContent: '구독으로 아끼기' }), flow(step('나', 'me', '내 AI에 보내기', '앱이 써 둔 지시문과 녹취록을 쓰고 있는 AI에 붙여넣습니다.', '녹취 글이 그 AI 회사로 전송됨'), step('내 AI', 'cla', '안건별로 정리', '클로드·ChatGPT·제미나이 구독 안에서 정리합니다. 추가 비용이 없습니다.', '그 AI에서 처리'), step('이 앱', 'app', '회의록으로 바꾸기', 'AI가 써 준 결과를 붙여넣으면 고칠 수 있는 회의록이 되고, 숫자를 확인합니다.')))),
    el('h3', { textContent: '3. 확인하기' }),
    flow(step('나', 'me', '노란 곳 듣고 고르기', '누르면 앞뒤 5초가 재생되고, 둘 중에 고르거나 직접 적습니다. 가벼운 회의는 AI에게 맡기고 건너뛸 수 있습니다.')),
    el('h3', { id: 'a-cost', textContent: '비용 (1시간 녹음 기준)' }),
    el('p', { className: 'hint', textContent: `듣는 방법: ${WAYS[cfg.way].name}. 구독료가 아니라 제미나이 API를 쓴 만큼 내는 돈이며, 말의 양에 따라 달라집니다.${flashUp() > 1 ? '' : ' 지금은 출시 할인 기간이라, 2027년 1월 1일부터 Flash 모델의 사용료가 두 배가 됩니다.'}` }),
    el('table', {}, row('간편하게', `${won(all)}. ${yearly(base)}`), row('구독으로 아끼기 (이 앱이 들을 때)', `${won(only)}. ${yearly({ ...base, only: true })}`), row('구독으로 아끼기 (변환된 글로 할 때)', '0원'), row('다르게 들린 부분을 AI가 고르면', cfg.twice ? plus(WON.pick) : '두 번 들을 때만 가능'), row('다른 양식을 하나 더 만들면', plus(WON.form)), row('영어 번역을 붙이면 (모두 영어일 때)', plus(WON.korean))),
    el('h3', { textContent: '듣는 방법별 비용' }), el('p', { className: 'hint', textContent: '설정에서 바꿀 수 있습니다. 회의록까지 만들 때의 금액입니다.' }),
    el('table', {}, ...Object.entries(WAYS).map(([v, w]) => row(w.name, `${won(perHour({ way: v }))}. ${yearly({ way: v })}`))),
    el('p', { className: 'hint', textContent: '실제로 든 금액은 녹취 화면의 이름 아래에 나옵니다.' }),
    el('h3', { id: 'a-sub', textContent: '구독 중인 AI별 1시간 비용' }), el('p', { className: 'hint', textContent: '구독료 말고 더 드는 돈입니다. 정리는 세 곳 모두 구독 안에서 되므로, 누가 녹음을 듣느냐에 따라 달라집니다.' }),
    el('table', {}, el('tr', {}, el('th', { textContent: '구독' }), el('th', { textContent: '0원으로 하려면' }), el('th', { textContent: '이 앱이 들으면' })), ...[['클로드 (월 약 3만 원)', '녹음 앱에서 변환한 글을 넣기. 클로드는 녹음을 듣지 못함', won(only)], ['ChatGPT (월 약 2만 9천 원)', '변환한 글을 넣거나, ChatGPT에 녹음을 올려 받아쓰기', won(only)], ['제미나이 (월 약 2만 9천 원)', '변환한 글을 넣거나, 제미나이 앱에 녹음을 올려 받아쓰기 (3시간까지로 알려짐)', won(only)]].map(r => el('tr', {}, ...r.map(x => el('td', { textContent: x }))))),
    el('p', { className: 'hint', textContent: `이 앱이 들을 때: ${yearly({ ...base, only: true })}. 구독료는 가장 낮은 개인 유료 요금제의 2026년 12월 가격이며, 결제 방법과 환율에 따라 다릅니다. 구독마다 하루 사용량 제한이 있어 긴 회의가 많으면 막힐 수 있습니다.` }),
    el('p', { textContent: '첫 화면에서 “구독으로 아끼기”를 고르세요. 듣기까지 구독으로 할 수도 있습니다. 그러면 비용은 0원이지만, 두 번 들어 틀린 곳을 찾기와 그 부분 다시 듣기는 할 수 없습니다. 숫자나 계약이 걸린 회의는 이 앱으로 두 번 듣는 편이 안전합니다.' }),
    el('p', { textContent: '주의: 구독 앱은 설정에 따라 대화가 AI 학습에 쓰일 수 있습니다. 업무 회의를 넣기 전에 각 앱의 설정에서 학습 사용을 끄세요. 유료 구독만으로는 자동으로 꺼지지 않을 수 있습니다.' }),
    el('h3', { id: 'a-safe', textContent: '정보 보호: 유료 API 키와 무료 키의 차이' }),
    el('table', {}, el('tr', {}, el('th', { textContent: '' }), el('th', { textContent: '유료 키' }), el('th', { textContent: '무료 키' })),
      ...[['AI 학습·제품 개선', '쓰지 않음', '쓰일 수 있음'], ['사람이 볼 수 있나', '부정 사용이 의심될 때 권한 있는 구글 직원만', '검토자가 읽을 수 있음'], ['보관', '부정 사용 확인용으로 55일', '기간을 따로 확인해야 함'], ['업무 녹음', '회사 규정이 허용하면 가능', '쓰지 마세요']].map(r => el('tr', {}, ...r.map(x => el('td', { textContent: x }))))),
    el('p', { textContent: '유료 키는 제미나이 앱 구독과 다른 것으로, 구글 AI Studio에서 결제를 설정한 프로젝트의 키입니다. 유료 키를 쓰면 보호 수준이 올라가지만, 녹음이 구글로 나가는 것은 같습니다. 그래서 회사 밖으로 보내면 안 되는 회의는 유료 키로도 올리지 마세요.' }),
    el('ul', { className: 'tips' }, ...['AI Studio의 로그나 데이터세트를 구글과 “공유”하면 유료여도 제품 개선에 쓰일 수 있으니 공유하지 마세요.', 'AI Studio 로그에 녹취가 남을 수 있습니다. 필요 없으면 로그 설정에서 끄세요.', '녹음에는 상대방의 목소리도 들어 있습니다. 상대방에게 알렸는지도 확인하세요.', '이 앱에는 서버가 없습니다. 키, 녹취, 회의록은 이 휴대폰에만 저장됩니다.'].map(x => el('li', { textContent: x }))),
    el('p', { className: 'hint' }, '2026년 12월에 구글 문서로 확인한 내용입니다. 바뀔 수 있으니 ', el('a', { href: 'https://ai.google.dev/gemini-api/terms', target: '_blank', rel: 'noopener', textContent: '구글 약관' }), '도 확인하세요.'),
    el('button', { className: 'ghost', textContent: '닫기', onclick: () => D.close() }));
  D.showModal(); D.scrollTop = 0; if (at) D.querySelector('#' + at).scrollIntoView({ block: 'start' });
}

/** 제미나이 API 키 만드는 법. 구글 화면의 이름이 바뀌면 여기만 고친다 */
export function keyGuide(D) {
  const st = (n, title, ...body) => el('li', {}, el('b', { className: 'who', textContent: n }), el('div', {}, el('strong', { textContent: title }), ...body.map(x => typeof x === 'string' ? el('p', { textContent: x }) : x))), hour = perHour({});
  D.replaceChildren(el('h2', { textContent: '제미나이 API 키 만드는 방법' }), el('p', { className: 'hint', textContent: 'API 키는 이 앱이 내 구글 계정으로 제미나이를 쓰게 해 주는 비밀번호 같은 것입니다. 처음 한 번만 만들면 되고, 5분쯤 걸립니다.' }),
    el('ol', { className: 'flow keys' },
      st('1', '구글 AI Studio 열기', '아래 링크를 열고 구글 계정으로 로그인합니다. 처음이면 약관에 동의합니다.', el('p', {}, el('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener', textContent: 'AI Studio의 API 키 화면 열기' }))),
      st('2', '키 만들기', '목록에 키가 이미 있으면 그것을 써도 됩니다. 없으면 “API 키 만들기(Create API key)”를 누릅니다.'),
      st('3', '결제 설정하기 (업무용이면 꼭)', '같은 화면의 결제 등급 칸에서 “결제 설정(Set up billing)”을 누르고 카드를 등록합니다. 최소 5달러를 미리 충전하는 방식이며, 그래야 보낸 내용이 구글의 AI 학습에 쓰이지 않습니다.', `지금 요금이면 5달러로 1시간짜리 회의를 약 ${Math.floor(5 * 1450 / hour)}번 변환할 수 있습니다.`),
      st('4', '키를 복사해 앱에 넣기', '키를 복사하고, 이 앱의 설정 → 제미나이 API 키에 붙여넣은 뒤 저장을 누릅니다.')),
    el('h3', { textContent: '자주 묻는 것' }),
    ...[['다른 사람이 이 앱을 쓰면 내 돈이 나가나요?', '아니요. 키는 넣은 휴대폰에만 저장되어, 그 휴대폰에서 변환할 때만 요금이 나갑니다. 다른 사람은 각자 자기 키를 넣어야 합니다. 다만 내 휴대폰을 빌려주거나 같은 키를 다른 기기에 넣으면 그 사용분도 내 요금입니다.'],
      ['제미나이 앱을 유료로 구독 중인데 키가 또 필요한가요?', '네. 앱 구독과 API는 요금이 따로입니다. 키를 만들기 싫으면 첫 화면에서 “구독으로 아끼기”를 골라 구독만으로 쓸 수 있습니다.'],
      ['ChatGPT나 클로드의 API 키를 넣어도 되나요?', '안 됩니다. 녹음을 듣는 일은 제미나이 키로만 됩니다. 회의록 정리는 ChatGPT나 클로드 구독으로 할 수 있습니다.'],
      ['키를 남이 알게 되면요?', '그 사람이 쓴 만큼 내게 요금이 나옵니다. 메신저로 보내거나 화면을 캡처하지 마세요. 새어 나갔다면 AI Studio에서 그 키를 지우고 새로 만드세요.'],
      ['변환이 갑자기 안 됩니다.', '충전한 금액이 다 떨어졌을 수 있습니다. AI Studio의 결제 화면에서 잔액을 확인하세요.']].flatMap(([q, a]) => [el('p', { className: 'q', textContent: q }), el('p', { className: 'hint', textContent: a })]),
    el('p', { className: 'hint' }, '2026년 12월 기준입니다. 단추 이름이 다르면 ', el('a', { href: 'https://ai.google.dev/gemini-api/docs/api-key', target: '_blank', rel: 'noopener', textContent: '구글의 안내' }), '를 보세요.'),
    el('button', { className: 'ghost', textContent: '닫기', onclick: () => D.close() }));
  D.showModal(); D.scrollTop = 0;
}
