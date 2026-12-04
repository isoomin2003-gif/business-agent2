// 상점: 그달(한국 시간)의 배경 그림 위에 기능을 연결
// - 왼쪽 긴 진열대 = 상시 상품, 오른쪽 작은 테이블 = 이달의 한정 3종, 오른쪽 위 계산대 = 결제, 아래 유리문 = 나가기
// - 진열대 위쪽 바닥(y < 80)을 누르면 진열대 뒤로 걸어감
// - 진열대 두 개는 아바타보다 앞에 다시 그려(발이 진열대 다리선 y 124보다 위 = 진열대 뒤) 진열대 뒤로 지나갈 때 가려짐
import { drawBackdrop, SHOP_OCC, SHOP_PARTS } from '../render/backdrops.js';
import { glow } from '../render/pixel.js';
import { nightness } from '../render/sky.js';

const part = (name) => (c) => {
  const im = SHOP_PARTS[name];
  if (!im || !im.naturalWidth) return;
  const [x, y, w, h] = SHOP_OCC[name];
  const smooth = c.imageSmoothingEnabled; c.imageSmoothingEnabled = true;
  c.drawImage(im, x, y, w, h);
  c.imageSmoothingEnabled = smooth;
};

export const shop = {
  id: 'shop',
  background(c) { drawBackdrop(c, 'shop'); },
  animate(c, t) {
    glow(c, 276, 40, 16, '255,200,120', (0.07 + Math.sin(t / 800) * 0.02) * nightness(t)); // 계산대 스탠드 (낮에는 약하게)
  },
  props: [
    { y: 124, draw: part('left') },
    { y: 124, draw: part('right') },
  ],
  hotspots: [
    { id: 'shelf', x: 56, y: 80, w: 96, h: 44, label: '상시 진열대' },
    { id: 'table', x: 181, y: 88, w: 69, h: 36, label: '이달의 한정 테이블' },
    { id: 'counter', x: 208, y: 34, w: 84, h: 38, label: '계산대' },
    { id: 'door', x: 120, y: 142, w: 80, h: 34, label: '내 방으로 나가기' },
  ],
};
