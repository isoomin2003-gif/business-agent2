// 내 방: 확정 배경 그림(장밋빛 벽, 창문, 벽걸이 CD 플레이어, '주간신문' 꽂이, 책상과 의자, 책장 12권, 올리브색 문, 러그) 위에 기능을 연결
import { rect, glow } from '../render/pixel.js';
import { drawBackdrop, redrawParts, drawRotatedDisc, drawColoredBooks, drawNewsPostit } from '../render/backdrops.js';
import { isPlaying, cdAngle } from '../audio/roommusic.js';
import { drawRoomItems, drawClockHands, clockRects } from '../render/roomitems.js';
import { nightness } from '../render/sky.js';

// 방에 놓인 소품 (탁상시계를 누르는 자리용) — main이 상점 상태가 바뀔 때마다 알려 줌
let roomPlaced = [];
export const setRoomPlaced = (placed) => { roomPlaced = placed || []; };

// 그림 속 CD 플레이어(창문 바로 오른쪽): 몸체·CD 중심·반지름 (320×180 좌표)
// 벽걸이 CD 플레이어는 몸체 가운데 기준 90%로 줄인 그림. 누르는 범위(CD_HIT)는 줄이기 전 크기 그대로 (휴대폰에서도 누르기 쉽게)
const CD = { x: 105.14, y: 58.14, w: 21.6, h: 20.7, cx: 115.49, cy: 67.14, r: 7.38 };
const CD_HIT = { x: 101, y: 54, w: 30, h: 41 };

export const room = {
  id: 'room',
  background(c, ctx) {
    drawBackdrop(c, 'room');
    drawColoredBooks(c, ctx?.bookMonths || []); // 올해 기록이 있는 달의 책만 색 (1~12월 고정 자리)
    drawRoomItems(c, ctx?.placed, ctx?.redraw); // 상점에서 산 소품 (벽 · 책장 위·창턱 · 바닥)
    drawNewsPostit(c, ctx?.newsAllRead); // 주간신문 포스트잇: 안 읽은 호가 있으면 빨강, 모두 읽었으면 회색
  },
  animate(c, t, s) {
    drawClockHands(c, s?.placed || roomPlaced, t); // 탁상시계: 서버 시각(한국 시간)으로 시침·분침
    // CD: 재생 중에는 그림 속 CD가 천천히 돌고, 멈추면 그 각도에서 정지
    const on = isPlaying();
    drawRotatedDisc(c, 'room', CD.cx, CD.cy, CD.r, cdAngle());
    if (on) {
      glow(c, CD.x + CD.w - 3, CD.y + CD.h - 4, 4, '126,224,138', 0.6); // 재생 표시등
      rect(c, CD.x + CD.w - 4, CD.y + CD.h - 5, 1, 1, '#7ee08a');
      for (let i = 0; i < 2; i++) { // 피어오르는 음표
        const k = ((t / 2200) + i * 0.5) % 1;
        const nx = CD.x + CD.w + 3 + Math.sin(k * 6 + i) * 3, ny = CD.y + 12 - k * 22;
        c.globalAlpha = 1 - k;
        rect(c, Math.round(nx), Math.round(ny), 2, 2, '#ffe39a'); rect(c, Math.round(nx) + 1, Math.round(ny) - 4, 1, 4, '#ffe39a'); rect(c, Math.round(nx) + 2, Math.round(ny) - 4, 1, 1, '#ffe39a');
        c.globalAlpha = 1;
      }
    }
    // 책상 스탠드의 따뜻한 빛이 아주 조금 일렁임
    glow(c, 164, 100, 30, '255,200,120', (0.06 + Math.sin(t / 900) * 0.02) * nightness(t)); // 낮에는 약하게
  },
  // 의자는 책상을 향해 놓여 있어(등받이가 화면 쪽) 앉은 아바타 앞으로 등받이 기둥·가로대를 다시 그림
  props: [
    { y: 133, draw(c) { redrawParts(c, 'room', [[138.6, 115.5, 3.4, 25.5], [153.4, 115.5, 3.4, 25.5], [141.8, 120.3, 11.8, 2.4], [141.8, 129.6, 11.8, 2.2]]); } },
  ],
  // 탁상시계(놓았을 때)를 먼저 — 책장 상판 위라 책장보다 앞에서 눌림
  get hotspots() { return [...clockRects(roomPlaced).map((r) => ({ id: 'clock', x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 1, label: '지금 몇 시?' })), ...ROOM_HOTSPOTS]; },
};

const ROOM_HOTSPOTS = [
    { id: 'cd', ...CD_HIT, get label() { return isPlaying() ? '음악 끄기' : '음악 틀기'; } },
    { id: 'news', x: 146, y: 52, w: 38, h: 34, label: '주간신문' }, // 신문꽂이 (그림은 95%로 줄였지만 누르는 범위는 그대로)
    { id: 'desk', x: 120, y: 92, w: 57, h: 50, label: '다이어리 쓰기' },
    { id: 'shelf', x: 199.5, y: 60, w: 58, h: 70, label: '내 책장' }, // 낮은 2단 책장 (위칸 1~6월, 아래칸 7~12월)
    { id: 'door', x: 270, y: 42, w: 42, h: 86, label: '밖으로 나가기' }, // 올리브색 문
];

