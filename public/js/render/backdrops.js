// 장소 배경 그림 (확정본): 내 방·옥상·공원. 그림은 1672×941(거의 16:9)이고, 화면 좌표 320×180에 그대로 맞춰 그림
// - 클릭 영역·걷는 바닥·좌석은 모두 같은 320×180 좌표로 정해, 창 크기가 바뀌어도 그림과 클릭 위치가 함께 확대·축소됨
export const SCALE = 4; // 캔버스 내부 해상도 = 320×180 × 4 (그림을 선명하게, 아바타 픽셀은 4의 배수로 또렷하게)
export const W = 320, H = 180;

// 그림을 바꾸면 V를 올림: 예전에 받아 둔 그림(브라우저 캐시) 대신 새 그림을 바로 받음
export const V = '20261201';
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
// 방 책장의 책 12권(한 단에 4권) = 1~12월: 색을 입힌 책등 그림(책등 윤곽 밖은 투명)과 위치. 순서는 윗줄 왼쪽부터 1월 → 아랫줄 오른쪽 12월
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
/** 책장 부분 (320×180 좌표) */
export const SHELF_BOX = { x: 203, y: 32, w: 62, h: 92 };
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

/** 세 그림을 모두 불러왔을 때 */
export const ready = Promise.all(loads);
export const loaded = (id) => IMGS[id]?.complete && IMGS[id].naturalWidth > 0;

/** 배경 그림을 320×180 좌표 전체에 그림 (확대·축소는 부드럽게) */
export function drawBackdrop(c, id) {
  const img = IMGS[id];
  if (!loaded(id)) { c.fillStyle = '#1b1426'; c.fillRect(0, 0, W, H); return; }
  const smooth = c.imageSmoothingEnabled;
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, W, H);
  c.imageSmoothingEnabled = smooth;
}

/** 배경의 일부(좌표 사각형들)를 그 위에 다시 그림 → 의자 등받이처럼 앉은 아바타 앞에 있어야 하는 부분 */
export function redrawParts(c, id, rects) {
  const img = IMGS[id];
  if (!loaded(id)) return;
  const kx = img.naturalWidth / W, ky = img.naturalHeight / H;
  const smooth = c.imageSmoothingEnabled;
  c.imageSmoothingEnabled = true;
  for (const [x, y, w, h] of rects) c.drawImage(img, x * kx, y * ky, w * kx, h * ky, x, y, w, h);
  c.imageSmoothingEnabled = smooth;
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
