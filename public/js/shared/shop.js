// 상점 상품 목록 (서버·브라우저 공통)
// - 상시 9종: 아바타 착용품 3 · 방 소품 3 · 반려동물 3
// - 월 한정: 매달 방 소품 1 + 착용품 2 (그달에만 살 수 있고, 산 물건은 다음 달에도 계속 씀)
// - 가격: 방 소품·착용품 3코인, 반려동물 10코인
// kind: 'wear'(slot: 착용 자리) | 'room'(spot: 방에 놓는 자리 종류 wall·desk·floor) | 'pet'
export const PRICE = { wear: 3, room: 3, pet: 10 };
const W = (id, name, slot, use, month = null) => ({ id, name, kind: 'wear', slot, use, month, price: PRICE.wear });
const R = (id, name, spot, use, month = null) => ({ id, name, kind: 'room', spot, use, month, price: PRICE.room });
const P = (id, name, use) => ({ id, name, kind: 'pet', use, month: null, price: PRICE.pet });

export const ITEMS = [
  // 상시
  W('cap', '남색 볼캡', 'hat', '아바타 모자'), W('ribbon-pin', '연보라 리본핀', 'pin', '아바타 머리핀'), W('round-glasses', '동그란 안경', 'glasses', '아바타 안경'),
  R('vine-pot', '덩굴 화분', 'desk', '방 소품 · 책장 위·창턱'), R('amber-lamp', '호박빛 탁상등', 'desk', '방 소품 · 책장 위·창턱'), R('cream-clock', '크림색 탁상시계', 'desk', '책장 위에 놓으면 지금 시간을 알려주는 작은 탁상시계예요.'),
  P('cow', '얼룩 송아지', '반려동물 · 데리고 다니기'), P('calico-cat', '삼색 고양이', '반려동물 · 데리고 다니기'), P('cheese-cat', '치즈 고양이', '반려동물 · 파란 목걸이를 한 치즈 고양이'),
  // 월 한정 (방 소품 1 + 착용품 2)
  R('m01-lucky-bag', '새해 복주머니 벽걸이', 'wall', '방 소품 · 벽', 1), W('m01-earmuffs', '겨울 귀마개', 'earmuffs', '아바타 귀마개', 1), W('m01-cream-scarf', '크림색 목도리', 'scarf', '아바타 목도리', 1),
  R('m02-pink-mailbox', '분홍 편지함', 'floor', '방 소품 · 바닥', 2), W('m02-strawberry-pin', '딸기 리본핀', 'pin', '아바타 머리핀', 2), W('m02-heart-bag', '하트 숄더백', 'bag', '아바타 가방', 2),
  R('m03-green-lamp', '초록 독서등', 'desk', '방 소품 · 책장 위·창턱', 3), W('m03-school-bag', '새 학기 책가방', 'bag', '아바타 가방', 3), W('m03-pencil-pin', '연필 머리핀', 'pin', '아바타 머리핀', 3),
  R('m04-picnic-basket', '체크 피크닉 바구니', 'floor', '방 소품 · 바닥', 4), W('m04-blossom-pin', '벚꽃 머리핀', 'pin', '아바타 머리핀', 4), W('m04-picnic-hat', '봄 소풍 모자', 'hat', '아바타 모자', 4),
  R('m05-carnation-vase', '빨간 카네이션 꽃병', 'desk', '방 소품 · 책장 위·창턱', 5), W('m05-carnation-brooch', '카네이션 브로치', 'brooch', '아바타 브로치', 5), W('m05-green-headband', '연두 리본 머리띠', 'headband', '아바타 머리띠', 5),
  R('m06-hydrangea-pot', '푸른 수국 화분', 'floor', '방 소품 · 바닥', 6), W('m06-rain-hat', '노란 비 모자', 'hat', '아바타 모자', 6), W('m06-raindrop-pin', '빗방울 머리핀', 'pin', '아바타 머리핀', 6),
  R('m07-mint-fan', '민트 탁상 선풍기', 'desk', '방 소품 · 책장 위·창턱', 7), W('m07-watermelon-bag', '수박 크로스백', 'bag', '아바타 가방', 7), W('m07-check-scarf', '빨간 체크 스카프', 'scarf', '아바타 스카프', 7),
  R('m08-surfboard', '미니 서핑보드 장식', 'floor', '방 소품 · 바닥', 8), W('m08-straw-hat', '리본 밀짚모자', 'hat', '아바타 모자', 8), W('m08-shell-necklace', '조개 목걸이', 'necklace', '아바타 목걸이', 8),
  R('m09-moon-rabbit-lamp', '달토끼 무드등', 'desk', '방 소품 · 책장 위·창턱', 9), W('m09-bunny-ears-pin', '토끼 귀 머리핀', 'headband', '아바타 머리 장식', 9), W('m09-crescent-bag', '초승달 가방', 'bag', '아바타 가방', 9),
  R('m10-acorn-lamp', '도토리 탁상등', 'desk', '방 소품 · 책장 위·창턱', 10), W('m10-maple-brooch', '단풍잎 브로치', 'brooch', '아바타 브로치', 10), W('m10-check-beret', '가을 체크 베레모', 'hat', '아바타 모자', 10),
  R('m11-pumpkin-lantern', '호박 랜턴', 'floor', '방 소품 · 바닥', 11), W('m11-cat-ear-beanie', '검은 고양이 귀 비니', 'hat', '아바타 모자', 11), W('m11-bat-bowtie', '보라색 박쥐 나비넥타이', 'bowtie', '아바타 나비넥타이', 11),
  R('m12-mini-tree', '빨간 리본 미니 트리', 'floor', '방 소품 · 바닥', 12), W('m12-xmas-scarf', '크리스마스 체크 목도리', 'scarf', '아바타 목도리', 12), W('m12-star-pin', '금빛 별 머리핀', 'pin', '아바타 머리핀', 12),
];
export const ITEM = Object.fromEntries(ITEMS.map((it) => [it.id, it]));
export const PERMANENT = ITEMS.filter((it) => !it.month);
export const monthlyItems = (month) => ITEMS.filter((it) => it.month === month);
/** 지금(한국 시간 month월) 살 수 있는가: 상시 상품 또는 이달의 한정 */
export const onSale = (id, month) => { const it = ITEM[id]; return !!it && (!it.month || it.month === month); };
export const iconUrl = (id) => `/img/items/${id}.png?v=1`;

// 방에 놓는 자리 (320×180 좌표, x = 가운데, y = 바닥선, h = 그릴 높이). 종류마다 앞에서부터 빈자리에 놓임
export const ROOM_SPOTS = {
  wall: [{ x: 165, y: 47, h: 13 }, { x: 116, y: 53, h: 12 }],
  desk: [{ x: 212.5, y: 64.4, h: 11.5 }, { x: 228.5, y: 64.4, h: 11 }, { x: 244.5, y: 64.4, h: 11 }, { x: 50, y: 82.5, h: 10 }, { x: 88, y: 82.5, h: 10 }], // 낮은 책장 상판 위 3 · 창턱 2 (자리 번호는 예전과 같아 이미 놓은 소품도 상판 위로)
  floor: [{ x: 189, y: 129, h: 18 }, { x: 100, y: 128, h: 17 }, { x: 40, y: 129, h: 17 }, { x: 268, y: 129, h: 14 }],
};
export const SPOT_LABEL = { wall: '벽', desk: '책장 위·창턱', floor: '바닥' };

// 다이어리 보상 (같은 날 조건이 겹치면 가장 큰 보상 하나만 — 사용자와 정한 규칙)
export const REWARD = { first: 10, daily: 1, monthFirst: 5, streak7: 8 };
/**
 * 새로 저장한 날(date)의 보상. dates: 그 계정의 모든 일기 날짜(이번 날짜 포함, 'YYYY-MM-DD')
 * 첫 작성 10 / 일일 1 / 그달 첫 작성 5 / 7일 연속(7·14·21…일째마다) 8 중 가장 큰 것 하나
 */
export function diaryReward(date, dates) {
  const set = new Set(dates);
  const before = [...set].filter((d) => d < date);
  const cands = [{ kind: 'daily', amount: REWARD.daily }];
  if (!before.length) cands.push({ kind: 'first', amount: REWARD.first });
  if (!before.some((d) => d.slice(0, 7) === date.slice(0, 7))) cands.push({ kind: 'month_first', amount: REWARD.monthFirst });
  let streak = 1;
  for (let t = Date.parse(`${date}T00:00:00Z`) - 86_400_000; set.has(new Date(t).toISOString().slice(0, 10)); t -= 86_400_000) streak++;
  if (streak % 7 === 0) cands.push({ kind: 'streak7', amount: REWARD.streak7, streak });
  return cands.reduce((a, b) => (b.amount > a.amount ? b : a));
}
