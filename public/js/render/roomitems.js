// 내 방에 놓은 상점 소품: 벽 · 책장 위·창턱 · 바닥 자리(shared/shop.js의 ROOM_SPOTS)에 가구 크기에 맞춰 그림
// - 크림색 탁상시계: 배경에는 바늘 없는 시계판을 그리고, 시침·분침은 매 프레임 서버 시각(한국 시간)으로 따로 그림
import { ROOM_SPOTS } from '../shared/shop.js';
import { itemImg } from './wear.js';

const CLOCK = 'cream-clock';
const clockFace = new Image(); clockFace.src = '/img/items/cream-clock-face.png?v=1';
// 시계 그림(165×192) 안의 시계판 가운데와 바늘 길이 (그림 높이에 대한 비율)
const FACE = { cx: 84 / 165, cy: 100 / 192, minute: 32 / 192, hour: 21 / 192, width: 7 / 192 };

/** 놓인 소품의 그림 자리 (320×180 좌표) */
function rectOf(p, im) {
  const s = ROOM_SPOTS[p.spot]?.[p.i];
  if (!s || !im?.naturalWidth) return null;
  const h = s.h, w = (im.naturalWidth / im.naturalHeight) * h;
  return { x: s.x - w / 2, y: s.y - h, w, h, spot: s };
}

/** placed: [{ id, spot, i }] (서버가 정한 자리). 그림을 아직 못 받았으면 받은 뒤 onLoad */
export function drawRoomItems(c, placed, onLoad) {
  for (const p of placed || []) {
    const im = p.id === CLOCK ? clockFace : itemImg(p.id);
    if (!ROOM_SPOTS[p.spot]?.[p.i]) continue;
    if (!im.complete || !im.naturalWidth) { if (onLoad) im.decode().then(onLoad).catch(() => {}); continue; }
    const r = rectOf(p, im);
    const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    if (p.spot !== 'wall') { c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.ellipse(r.spot.x, r.spot.y - 0.4, r.w * 0.42, 0.7, 0, 0, Math.PI * 2); c.fill(); }
    c.drawImage(im, r.x, r.y, r.w, r.h);
    c.imageSmoothingEnabled = smooth;
  }
}

/** 한국 시간(Asia/Seoul) 시·분·초 — ms는 서버와 맞춘 시각 */
export function kstClock(ms) {
  const d = new Date(ms + 9 * 3600e3);
  return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds() };
}
/** '오후 3:24 · 한국 시간' */
export function kstTimeLabel(ms) {
  const { h, m } = kstClock(ms);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')} · 한국 시간`;
}

/** 놓인 탁상시계들의 자리 (누르는 곳·시간 표시 위치) */
export function clockRects(placed) {
  if (!clockFace.naturalWidth) return [];
  return (placed || []).filter((p) => p.id === CLOCK).map((p) => rectOf(p, clockFace)).filter(Boolean);
}

/** 탁상시계의 시침·분침 (매 프레임) */
export function drawClockHands(c, placed, ms) {
  const rects = clockRects(placed);
  if (!rects.length) return;
  const { h, m, s } = kstClock(ms);
  const mAng = ((m + s / 60) / 60) * Math.PI * 2, hAng = (((h % 12) + m / 60) / 12) * Math.PI * 2;
  for (const r of rects) {
    const cx = r.x + r.w * FACE.cx, cy = r.y + r.h * FACE.cy;
    c.save();
    c.lineCap = 'round'; c.strokeStyle = '#3a2430';
    c.lineWidth = r.h * FACE.width;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(hAng) * r.h * FACE.hour, cy - Math.cos(hAng) * r.h * FACE.hour); c.stroke();
    c.lineWidth = r.h * FACE.width * 0.8;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(mAng) * r.h * FACE.minute, cy - Math.cos(mAng) * r.h * FACE.minute); c.stroke();
    c.fillStyle = '#3a2430'; c.beginPath(); c.arc(cx, cy, r.h * FACE.width * 0.7, 0, Math.PI * 2); c.fill();
    c.restore();
  }
}
