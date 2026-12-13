// 공원: 확정 배경 그림(풍성한 초록 소원나무, 달빛 호수, 벤치 왼쪽의 낮은 목재 조명, 5인용 긴 벤치, 집 모양 표지판) 위에 기능을 연결
import { rect, glow } from '../render/pixel.js';
import { drawBackdrop, drawTimeLayers, redrawTimeParts, WISH_NOTE } from '../render/backdrops.js';
import { TREE_NOTES } from '../shared/limits.js';
import { sceneWeights } from '../render/sky.js';

// 소원 쪽지가 달리는 25개 자리 (x, y = 끈이 가지에 묶이는 점). 종이는 그 아래로 내려옴
// 위쪽·가운데·양옆 가지에 4줄로 엇갈려 배치: 줄 간격 10~11 ≥ 쪽지 전체 높이(붉은 실 고리 1.9 + 종이 7.85), 같은 줄 간격 ≥ 10 > 종이 폭 2.65 → 25개가 모두 걸려도 겹치지 않음
// (그림의 밤하늘에 걸치지 않도록 픽셀로 확인한 자리)
// 쪽지 그림 크기: 전체 높이 9.75(예전 쪽지와 같음) = 붉은 실 고리 1.9 + 종이 7.85, 종이 폭 2.65. LOOP_X = 그림 폭 중 고리 가운데 위치
export const NOTE_W = 2.65, NOTE_H = 7.85, STRING = 1.9, LOOP_X = 0.526;
// 새 공원 그림의 풍성한 나무: 아래쪽 잎·가지에 4줄 (실 매듭과 종이 뒤가 짙은 잎인 자리만 그림에서 골라 둠)
const GRID = [
  [67, [57, 67, 77, 87, 97]],
  [77, [42, 52, 62, 72, 82, 96, 109]],
  [87, [33, 43, 53, 63, 73, 83, 94, 104, 114]],
  [97, [43, 95, 105, 115]],
].flatMap(([y, xs]) => xs.map((x) => ({ x, y })));
// 걸리는 순서: 나무 가운데부터 시작해 이미 걸린 쪽지들과 가장 먼 자리를 차례로 → 쪽지가 몇 개뿐이어도 꼭대기에 몰리지 않고 나무 전체에 흩어짐
export const NOTE_SLOTS = (() => {
  const left = GRID.slice(), out = [];
  let next = left.reduce((a, b) => (Math.hypot(b.x - 78, b.y - 82) < Math.hypot(a.x - 78, a.y - 82) ? b : a));
  while (next) {
    out.push(next); left.splice(left.indexOf(next), 1);
    next = left.reduce((best, c) => { const d = Math.min(...out.map((o) => Math.hypot(c.x - o.x, (c.y - o.y) * 1.3))); return !best || d > best.d ? { c, d } : best; }, null)?.c;
  }
  return out;
})();

/** 나무에 보일 소원들(최신순, treeSeq 포함) → 쪽지 자리. 기본 자리 = (건 순서-1) % 25, 이미 찼으면 다음 빈자리 */
export function noteSlots(wishes) {
  const used = new Set(), out = [];
  for (const w of wishes.slice(0, TREE_NOTES)) {
    let slot = ((Number(w.treeSeq) || 1) - 1) % TREE_NOTES;
    while (used.has(slot)) slot = (slot + 1) % TREE_NOTES;
    used.add(slot); out.push({ slot, color: (Number(w.treeSeq) || 0) % 4, wishId: w.id }); // 크림·연노랑·연분홍·하늘색 차례로
  }
  return out;
}

/** 붉은 실 고리의 꼭대기가 가지(x, y)에 닿고, 그 아래로 크림색 종이가 내려온 쪽지 (사용자가 고른 그림) */
function drawNote(c, x, y) {
  if (!WISH_NOTE.complete || !WISH_NOTE.naturalWidth) return; // 그림을 다 받으면 배경을 다시 그림(backdrops의 ready)
  const h = STRING + NOTE_H, w = (WISH_NOTE.naturalWidth / WISH_NOTE.naturalHeight) * h;
  const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(WISH_NOTE, x - w * LOOP_X, y - 0.2, w, h); // 고리 꼭대기가 가지에 살짝 걸치게
  c.imageSmoothingEnabled = smooth;
}

export const park = {
  id: 'park',
  skyHeight: 64,
  // 낮·노을·밤은 같은 구도로 따로 그린 그림 세 장을 서울의 일출·일몰 시각에 맞춰 겹쳐 바꿈 (색 덧칠 없음)
  background(c) { drawBackdrop(c, 'park'); }, // 밤 그림 (바탕)
  /** 배경 바로 위(아바타보다 먼저): 노을·낮 그림 → 그 위에 소원 쪽지 (어느 시각에도 쪽지가 그림에 가려지지 않게) */
  timeOfDay(c, t, ctx) {
    drawTimeLayers(c, 'park', sceneWeights(t));
    // 실제 사용자가 쓴 소원이 있을 때만 쪽지를 매담 (아무도 없으면 그림처럼 빈 가지)
    for (const n of ctx?.treeNotes || []) { const p = NOTE_SLOTS[n.slot]; if (p) drawNote(c, p.x, p.y); }
  },
  animate(c, t) {
    const n = 1 - sceneWeights(t).light.day; // 조명 불빛·반딧불은 밤에만 (낮 그림은 조명이 꺼져 있음)
    glow(c, 125.5, 133, 14, '255,214,140', (0.16 + Math.sin(t / 1100) * 0.03) * n); // 벤치 왼쪽 낮은 목재 조명
    // 반딧불: 호수와 잔디 위를 천천히 떠다님
    for (let i = 0; i < 10; i++) {
      const x = (i * 37 + Math.sin(t / 1500 + i) * 20 + 320) % 320;
      const y = 112 + ((i * 23) % 50) + Math.sin(t / 900 + i * 2) * 6;
      const a = ((Math.sin(t / 400 + i * 1.7) + 1) / 2) * (n < 0.5 ? 0 : (n - 0.5) * 2);
      c.globalAlpha = a; rect(c, x, y, 1, 1, '#e8ff8a'); glow(c, x, y, 4, '232,255,138', 0.4 * a); c.globalAlpha = 1;
    }
  },
  // 목재 조명은 아바타보다 앞에 다시 그리지 않음 (겹치면 아바타가 앞에 보임)
  props: [
    // 벤치 뒤 잔디를 걷는 아바타 앞으로 벤치(등받이·좌판·다리)를 다시 그림. 벤치에 앉은 사람(y 123)은 벤치 위에 그려짐
    { y: 121.5, draw(c) { redrawTimeParts(c, 'park', [[145.5, 111.5, 105, 10.5], [142.5, 122, 112, 5.5], [145.5, 127, 8, 11], [244.5, 127, 8, 11]], sceneWeights(Date.now())); } },
  ],
  /** 누른 곳에 걸린 소원 쪽지 (쪽지마다 따로 눌러 읽기) */
  // pad: 휴대폰은 종이 주변까지. 이웃 쪽지와 누를 영역이 겹치면 종이 가운데가 더 가까운 쪽지
  noteAt(ctx, x, y, pad = 0) {
    let best = null;
    for (const n of ctx?.treeNotes || []) {
      const p = NOTE_SLOTS[n.slot];
      if (!p || !n.wishId) continue;
      const cx = p.x, cy = p.y + STRING + NOTE_H / 2;
      // 종이가 좁아서 휴대폰(pad>0)은 좌우를 더 넉넉히: 종이 폭 2.65 + 양옆 0.5 + pad×1.6 (pad 2면 폭 약 9.7 — 같은 줄 이웃 쪽지 간격 10보다 좁음)
      if (Math.abs(x - cx) > NOTE_W / 2 + 0.5 + pad * 1.6 || y < p.y - 0.5 - pad || y > p.y + STRING + NOTE_H + pad) continue;
      const d = Math.hypot(x - cx, (y - cy) * 0.6);
      if (!best || d < best.d) best = { d, id: n.wishId };
    }
    return best?.id || null;
  },
  /** 발 위치의 바닥: 앞쪽 산책로(흙) 또는 잔디 — 그림의 산책로 띠 */
  surfaceAt(x, y) {
    return y >= 150 && y <= 166 ? 'path' : 'grass'; // 앞쪽 산책로 띠 (y 150~166)
  },
  hotspots: [
    { id: 'tree', x: 30, y: 52, w: 98, h: 56, label: '소원 나무' }, // 풍성한 잎과 아래쪽 가지
    { id: 'tree', x: 55, y: 100, w: 40, h: 42, label: '소원 나무' }, // 줄기·뿌리
    { id: 'exit', x: 292, y: 112, w: 26, h: 36, label: '내 방으로' }, // 집 모양 표지판
  ],
};
