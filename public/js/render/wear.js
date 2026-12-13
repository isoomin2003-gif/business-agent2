// 상점 착용품·반려동물 그리기
// - 착용품은 아바타 층 그림(240×460 틀, 발바닥 = 맨 아래)의 머리·목·가슴·옆구리 자리에 맞춰 겹침 (avatar.js의 avatarHi가 호출)
//   자리(px)는 아바타 틀에서 잰 값: 머리카락 윗선 y≈25, 눈 y≈150(x 85·150), 목 y≈190, 맨투맨 y 195~305(x 55~185)
// - 앞모습·뒷모습·옆모습(오른쪽을 봄; 왼쪽은 그릴 때 통째로 뒤집음)마다 보이는 것만, 보이는 쪽에
// - 반려동물은 아바타 발 옆 바닥에 (걸을 때 살짝 통통 튐)
import { ITEM, iconUrl } from '../shared/shop.js';

const imgs = new Map();
export function itemImg(id) {
  if (!imgs.has(id)) { const im = new Image(); im.src = iconUrl(id); imgs.set(id, im); }
  return imgs.get(id);
}
const ok = (im) => im && im.complete && im.naturalWidth > 0;
/** 착용품 그림이 모두 준비됐는지 (아직이면 완성 그림을 캐시하지 않음) */
export const wearReady = (ids) => ids.every((id) => ok(itemImg(id)));
/** 착용품 그림이 도착하면 한 번 알려 줌 */
export function whenWearLoaded(ids, fn) {
  const ims = ids.map(itemImg).filter((im) => !ok(im));
  if (ims.length) Promise.all(ims.map((im) => im.decode().catch(() => {}))).then(fn);
}

// 자리별 배치: cx·cy = 가운데(또는 top/bottom 기준), w = 그림 폭(px, 240 틀 기준)
// view: front | back | side. null이면 그 방향에서는 안 보임
const SLOT = {
  hat:      { front: { cx: 120, bottom: 112, w: 206 }, back: { cx: 120, bottom: 112, w: 206 }, side: { cx: 108, bottom: 112, w: 196 } },
  headband: { front: { cx: 120, bottom: 98, w: 188 }, back: { cx: 120, bottom: 98, w: 188 }, side: { cx: 110, bottom: 98, w: 170 } },
  earmuffs: { front: { cx: 120, bottom: 178, w: 226 }, back: { cx: 120, bottom: 178, w: 226 }, side: { cx: 98, bottom: 178, w: 170 } },
  pin:      { front: { cx: 172, cy: 78, w: 62 }, back: { cx: 68, cy: 78, w: 62, flip: true }, side: { cx: 82, cy: 74, w: 58 } },
  glasses:  { front: { cx: 120, cy: 150, w: 132 }, back: null, side: { cx: 150, cy: 150, w: 62 } },
  scarf:    { front: { cx: 120, top: 178, w: 128 }, back: { cx: 120, top: 178, w: 128, crop: 0.36 }, side: { cx: 116, top: 178, w: 104 } },
  necklace: { front: { cx: 120, top: 190, w: 64 }, back: null, side: { cx: 130, top: 190, w: 48 } },
  bowtie:   { front: { cx: 120, cy: 204, w: 82 }, back: null, side: { cx: 136, cy: 204, w: 50 } },
  brooch:   { front: { cx: 152, cy: 240, w: 40 }, back: null, side: { cx: 146, cy: 240, w: 34 } },
  bag:      { front: { cx: 186, cy: 282, w: 76 }, back: { cx: 54, cy: 282, w: 76, flip: true }, side: { cx: 104, cy: 284, w: 72 } },
};
// 물건마다 다른 크기 (자리 기본값 대신)
const ITEM_FIT = {
  'm09-bunny-ears-pin': { front: { cx: 120, bottom: 104, w: 150 }, back: { cx: 120, bottom: 104, w: 150 }, side: { cx: 104, bottom: 104, w: 140 } }, // 집게가 머리 위, 귀는 위로
};

// ── 모자: 모자마다 크기와 자리를 한 줄로 적으면, 머리 모양(폭)에 맞춰 계산 ──
//  w      : 모자 그림 전체 폭 ÷ 머리 폭(이마 높이에서 잰 머리카락 폭). 머리숱이 많은 머리는 모자도 그만큼 커짐
//  bottom : 모자 그림의 맨 아래(챙 끝·밴드 아래)가 오는 높이 (틀 px, 눈 y≈150 · 눈썹 y≈135)
//  band   : 모자 그림(원본 px)에서 머리를 감싸는 몸통이 끝나는 줄 → 이 줄보다 위의 머리카락은 모자 속이라 지움
//  dx     : 좌우로 더 옮김 (틀 px, +는 오른쪽)
//  side / back : 옆모습·뒷모습에서 바꿀 값 (flip: 좌우 뒤집기 — 볼캡 챙이 걷는 쪽을 보게)
// 새 모자를 추가할 때는 아래에 한 줄만 더 적으면 됨. 적지 않은 모자는 DEFAULT_HAT로
export const HAT_FIT = {
  cap:                  { w: 1.06, bottom: 131, band: 88, dx: -6, side: { flip: true, dx: 4 }, back: { flip: true, dx: 6 } },
  'm04-picnic-hat':     { w: 1.18, bottom: 134, band: 92, dx: 2 },
  'm06-rain-hat':       { w: 1.12, bottom: 133, band: 92 },
  'm08-straw-hat':      { w: 1.26, bottom: 127, band: 66 },
  'm10-check-beret':    { w: 1.12, bottom: 124, band: 112, dx: 8 },
  'm11-cat-ear-beanie': { w: 1.04, bottom: 126, band: 116 },
};
const DEFAULT_HAT = { w: 1.12, bottom: 130, band: null };
/** 모자 자리 계산 → { x, y, w, h, flip, cut } (cut: 이 줄 위의 머리카락은 모자 속으로 들어가 지움) */
export function hatPlacement(id, im, view, head) {
  const base = HAT_FIT[id] || DEFAULT_HAT;
  const v = { ...base, ...(base[view] || {}) };
  const hd = head || { cx: 120, w: 167 };
  const w = hd.w * v.w, k = w / im.naturalWidth, h = im.naturalHeight * k;
  const x = hd.cx + (v.dx || 0) - w / 2;
  const y = v.bottom - h;
  const band = v.band ?? im.naturalHeight * 0.66;
  return { x, y, w, h, flip: !!v.flip, cut: y + band * k - 4 };
}
// 그리는 순서: 목·가슴 → 가방 → 머리 위 (모자가 머리핀·머리띠를 덮지 않게 머리 장식이 모자 뒤에)
const ORDER = ['scarf', 'necklace', 'bowtie', 'brooch', 'bag', 'glasses', 'earmuffs', 'headband', 'hat', 'pin'];

/** 아바타 틀(240×460) 캔버스 c에 착용품을 그림. view: 'front' | 'back' | 'side', head: 머리 크기(avatar.js headBox) */
export function drawWearOn(c, wear, view, head = null) {
  const list = (wear || []).filter((id) => ITEM[id]?.kind === 'wear').sort((a, b) => ORDER.indexOf(ITEM[a].slot) - ORDER.indexOf(ITEM[b].slot));
  // 모자를 쓰면: 모자 몸통 속으로 들어가는 머리카락(이마 줄보다 위)을 먼저 지움 → 모자 위·옆으로 머리카락이 삐져나오지 않음
  // (이마 줄 아래의 앞머리·옆머리는 그대로 모자 챙 아래로 보임)
  const hatId = list.find((id) => ITEM[id].slot === 'hat');
  if (hatId && ok(itemImg(hatId))) {
    const p = hatPlacement(hatId, itemImg(hatId), view, head);
    c.save(); c.globalCompositeOperation = 'destination-out';
    c.fillRect(0, -200, 240, p.cut + 200);
    c.restore();
  }
  for (const id of list) {
    if (ITEM[id].slot === 'hat') {
      const im = itemImg(id); if (!ok(im)) continue;
      const p = hatPlacement(id, im, view, head);
      c.save(); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      if (p.flip) { c.translate(p.x + p.w, 0); c.scale(-1, 1); c.drawImage(im, 0, p.y, p.w, p.h); } else c.drawImage(im, p.x, p.y, p.w, p.h);
      c.restore();
      continue;
    }
    const s = (ITEM_FIT[id] || SLOT[ITEM[id].slot])?.[view];
    const im = itemImg(id);
    if (!s || !ok(im)) continue;
    const w = s.w, h = (im.naturalHeight / im.naturalWidth) * w;
    const sw = w;
    const x = s.cx - sw / 2;
    const y = s.top != null ? s.top : s.bottom != null ? s.bottom - h : s.cy - h / 2;
    c.save();
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    const srcH = s.crop ? im.naturalHeight * s.crop : im.naturalHeight;
    const dh = s.crop ? h * s.crop : h;
    if (s.flip) { c.translate(x + sw, 0); c.scale(-1, 1); c.drawImage(im, 0, 0, im.naturalWidth, srcH, 0, y, sw, dh); }
    else c.drawImage(im, 0, 0, im.naturalWidth, srcH, x, y, sw, dh);
    c.restore();
  }
}

/**
 * 반려동물: 아바타 발(x, y) 옆 바닥에. 320×180 좌표 기준 키 7.5 (아바타 18의 약 40%)
 * dir: 걷는 방향(-1·0·1) → 아바타 뒤쪽을 따라옴. moving이면 살짝 튐
 */
export function drawPet(c, x, y, pet, { dir = 0, moving = false, t = 0, sit = false } = {}) {
  const im = pet && ITEM[pet]?.kind === 'pet' ? itemImg(pet) : null;
  if (!ok(im)) return;
  const h = 7.5, w = (im.naturalWidth / im.naturalHeight) * h;
  const side = dir > 0 ? -1 : 1; // 오른쪽으로 걸으면 왼쪽 뒤에서 따라옴, 그 밖엔 오른쪽 옆
  const px = x + side * (sit ? 9 : 8.5);
  const py = y + (sit ? 1 : 0.6) - (moving ? Math.abs(Math.sin(t / 120)) * 1.1 : 0);
  c.save();
  c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(px, y + (sit ? 1 : 0.6) - 0.3, w * 0.38, 0.5, 0, 0, Math.PI * 2); c.fill();
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  // 그림의 송아지·고양이는 왼쪽을 봄 → 오른쪽으로 걸을 때 뒤집음
  if (dir > 0) { c.translate(px, 0); c.scale(-1, 1); c.drawImage(im, -w / 2, py - h, w, h); }
  else c.drawImage(im, px - w / 2, py - h, w, h);
  c.restore();
}
