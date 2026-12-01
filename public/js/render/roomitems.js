// 내 방에 놓은 상점 소품: 벽 · 책장 위·창턱 · 바닥 자리(shared/shop.js의 ROOM_SPOTS)에 가구 크기에 맞춰 그림
import { ROOM_SPOTS } from '../shared/shop.js';
import { itemImg } from './wear.js';

/** placed: [{ id, spot, i }] (서버가 정한 자리). 그림을 아직 못 받았으면 받은 뒤 onLoad */
export function drawRoomItems(c, placed, onLoad) {
  for (const p of placed || []) {
    const s = ROOM_SPOTS[p.spot]?.[p.i];
    const im = itemImg(p.id);
    if (!s) continue;
    if (!im.complete || !im.naturalWidth) { if (onLoad) im.decode().then(onLoad).catch(() => {}); continue; }
    const h = s.h, w = (im.naturalWidth / im.naturalHeight) * h;
    const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    if (p.spot !== 'wall') { c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.ellipse(s.x, s.y - 0.4, w * 0.42, 0.7, 0, 0, Math.PI * 2); c.fill(); }
    c.drawImage(im, s.x - w / 2, s.y - h, w, h);
    c.imageSmoothingEnabled = smooth;
  }
}
