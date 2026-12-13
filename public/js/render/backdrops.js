// 장소 배경 그림 (확정본): 내 방·옥상·공원. 그림은 1672×941(거의 16:9)이고, 화면 좌표 320×180에 그대로 맞춰 그림
// - 클릭 영역·걷는 바닥·좌석은 모두 같은 320×180 좌표로 정해, 창 크기가 바뀌어도 그림과 클릭 위치가 함께 확대·축소됨
export const SCALE = 4; // 캔버스 내부 해상도 = 320×180 × 4 (그림을 선명하게, 아바타 픽셀은 4의 배수로 또렷하게)
export const W = 320, H = 180;

// 그림을 바꾸면 V를 올림: 예전에 받아 둔 그림(브라우저 캐시) 대신 새 그림을 바로 받음
export const V = '20261213c';
const files = { room: `/img/scenes/room.webp?v=${V}`, rooftop: `/img/scenes/rooftop.webp?v=${V}`, park: `/img/scenes/park.webp?v=${V}` };
export const IMGS = {};
const loads = [];
for (const [id, src] of Object.entries(files)) {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  IMGS[id] = img;
  loads.push(img.decode ? img.decode().catch(() => new Promise((r) => { img.onload = r; img.onerror = r; })) : new Promise((r) => { img.onload = r; img.onerror = r; }));
}
// 방 책장의 책 12권(낮은 2단 책장, 한 칸에 6권) = 1~12월: 색을 입힌 책등 그림(천 부분만, 라벨·책갈피 끈·윤곽은 투명)과 위치. 위칸 왼쪽 1월 → 아래칸 오른쪽 12월
const booksImg = new Image(); booksImg.src = `/img/scenes/room-books.png?v=${V}`;
let booksMeta = null;
loads.push(booksImg.decode().catch(() => {}), fetch(`/img/scenes/room-books.json?v=${V}`).then((r) => r.json()).then((j) => { booksMeta = j; }).catch(() => {}));
export const BOOK_SLOTS = () => booksMeta?.books.length || 0;
/** 책 12권의 자리 (320×180 좌표, 1월 → 12월) — 책장 창에서 책을 누르는 영역 */
export function bookRects() {
  if (!booksMeta) return [];
  const [iw, ih] = booksMeta.image, kx = W / iw, ky = H / ih;
  return booksMeta.books.map((b, i) => ({ month: i + 1, x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky }));
}
/** 책장 부분 (320×180 좌표) — 낮은 2단 책장(x 208~261, 상판 y≈64, 바닥 y≈129) + 상판 위에 놓인 소품까지 */
export const SHELF_BOX = { x: 196.5, y: 46, w: 63, h: 86 }; // 책장 x 201.7~254.9 (책등 한 권만큼 책상 쪽으로)

// 주간신문 꽂이의 포스트잇: 배경 그림은 빨간색. 모두 읽었으면 같은 자리에 회색 조각을 덮음 (원본 px)
const postitImg = new Image(); postitImg.src = `/img/scenes/room-postit-read.png?v=${V}`;
loads.push(postitImg.decode().catch(() => {}));
const POSTIT = { x: 899, y: 283, w: 31, h: 21 }; // 신문은 95%로 줄였지만 포스트잇은 원래 크기
/** allRead가 true면 회색 포스트잇 (안 읽은 호가 하나라도 있거나 아직 모르면 빨간 그대로) */
export function drawNewsPostit(c, allRead) {
  if (!allRead || !postitImg.complete || !postitImg.naturalWidth) return;
  const kx = W / 1672, ky = H / 941;
  const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true;
  c.drawImage(postitImg, POSTIT.x * kx, POSTIT.y * ky, POSTIT.w * kx, POSTIT.h * ky);
  c.imageSmoothingEnabled = smooth;
}
/**
 * 기록이 있는 달의 책등에만 색. books: [1~12] 또는 [{ month, color }]
 * color는 서버에 계정·연도·월마다 저장된 책 색('m11' = 11월 자리의 기본 색, 방 그림에 칠해 둔 분홍)
 */
export function drawColoredBooks(c, books) {
  const months = (books || []).map((b) => (typeof b === 'number' ? b : b.month));
  if (!booksMeta || !booksImg.complete || !months.length) return;
  const [iw, ih] = booksMeta.image, kx = W / iw, ky = H / ih;
  const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true;
  for (const m of months) { const b = booksMeta.books[m - 1]; if (b) c.drawImage(booksImg, b.ax, 0, b.w, b.h, b.x * kx, b.y * ky, b.w * kx, b.h * ky); }
  c.imageSmoothingEnabled = smooth;
}

// 상점: 한국 시간 그달의 배경(shop/01~12)과 진열대 두 개의 '앞에 그릴 조각'(진열대 뒤로 지나가는 아바타를 가림). 들어갈 때만 받음
export const SHOP_OCC = { left: [56, 50, 95, 74], right: [181, 50, 69, 74] }; // 320×180 좌표 [x, y, w, h]
const shopImgs = {};
const loadImg = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(im); im.src = src; });
/** 상점 m월 배경·진열대 조각을 받아 IMGS.shop / SHOP_PARTS에 둠 */
export const SHOP_PARTS = {};
export async function loadShop(m) {
  const mm = String(m).padStart(2, '0');
  if (!shopImgs[mm]) shopImgs[mm] = Promise.all([loadImg(`/img/scenes/shop/${mm}.webp?v=${V}`), loadImg(`/img/scenes/shop/occ-${mm}-left.png?v=${V}`), loadImg(`/img/scenes/shop/occ-${mm}-right.png?v=${V}`)]);
  const [bg, left, right] = await shopImgs[mm];
  IMGS.shop = bg; SHOP_PARTS.left = left; SHOP_PARTS.right = right; SHOP_PARTS.month = m;
  return bg;
}

// 공원 소원 나무 쪽지 그림 (붉은 실 고리 + 크림색 종이). 맨 위 = 고리 꼭대기, 고리 가운데는 그림 폭의 52.6%
export const WISH_NOTE = new Image(); WISH_NOTE.src = `/img/scenes/wish-note.png?v=${V}`;
loads.push(WISH_NOTE.decode().catch(() => {}));

// 옥상·공원의 낮·노을 그림 (밤 그림과 같은 구도·같은 위치로 겹쳐 그림). 첫 화면을 늦추지 않게 기다리지 않고 받음
for (const id of ['rooftop-day', 'rooftop-sunset', 'park-day', 'park-sunset']) { const im = new Image(); im.decoding = 'async'; im.src = `/img/scenes/${id}.webp?v=${V}`; IMGS[id] = im; }

/** 세 그림을 모두 불러왔을 때 */
export const ready = Promise.all(loads);
export const loaded = (id) => IMGS[id]?.complete && IMGS[id].naturalWidth > 0;

/** 배경 그림을 320×180 좌표 전체에 그림 (확대·축소는 부드럽게). alpha < 1이면 그만큼 비치게 겹쳐 그림 */
export function drawBackdrop(c, id, alpha = 1) {
  const img = IMGS[id];
  if (!loaded(id)) { if (alpha >= 1) { c.fillStyle = '#1b1426'; c.fillRect(0, 0, W, H); } return; }
  if (alpha <= 0.002) return;
  const smooth = c.imageSmoothingEnabled, a = c.globalAlpha;
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.globalAlpha = Math.min(1, alpha);
  c.drawImage(img, 0, 0, W, H);
  c.imageSmoothingEnabled = smooth; c.globalAlpha = a;
}

/** 배경의 일부(좌표 사각형들)를 그 위에 다시 그림 → 의자 등받이처럼 앉은 아바타 앞에 있어야 하는 부분 */
export function redrawParts(c, id, rects, alpha = 1) {
  const img = IMGS[id];
  if (!loaded(id) || alpha <= 0.002) return;
  const kx = img.naturalWidth / W, ky = img.naturalHeight / H;
  const smooth = c.imageSmoothingEnabled, a = c.globalAlpha;
  c.imageSmoothingEnabled = true; c.globalAlpha = Math.min(1, alpha);
  for (const [x, y, w, h] of rects) c.drawImage(img, x * kx, y * ky, w * kx, h * ky, x, y, w, h);
  c.imageSmoothingEnabled = smooth; c.globalAlpha = a;
}
/** 낮·노을·밤 그림이 있는 장면: 밤 그림 위에 노을·낮 그림을 비율(w = sceneWeights)만큼 겹쳐 그림 */
export function drawTimeLayers(c, id, w) {
  drawBackdrop(c, `${id}-sunset`, w.sunset);
  drawBackdrop(c, `${id}-day`, w.day);
}
/** 같은 방식으로 배경 일부를 다시 그림 (공원 벤치처럼 아바타 앞에 오는 부분도 지금 시각의 그림으로) */
export function redrawTimeParts(c, id, rects, w) {
  redrawParts(c, id, rects);
  redrawParts(c, `${id}-sunset`, rects, w.sunset);
  redrawParts(c, `${id}-day`, rects, w.day);
}

/** 배경의 둥근 부분을 중심 기준으로 돌려 그림 (방 CD 플레이어의 CD가 실제로 돌아가게) */
export function drawRotatedDisc(c, id, cx, cy, r, angle) {
  const img = IMGS[id];
  if (!loaded(id)) return;
  const kx = img.naturalWidth / W, ky = img.naturalHeight / H;
  c.save();
  c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
  c.translate(cx, cy); c.rotate(angle);
  c.imageSmoothingEnabled = true;
  c.drawImage(img, (cx - r) * kx, (cy - r) * ky, 2 * r * kx, 2 * r * ky, -r, -r, 2 * r, 2 * r);
  c.restore();
}
