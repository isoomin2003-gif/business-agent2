// 낮과 밤: 서버가 정한 서울의 날짜별 출몰시각 + 서버 시각으로 모든 접속자가 같은 하늘
// - 아침: 시민박명 시작부터 하늘이 서서히 밝아지고 일출 무렵(+20분) 낮 풍경
// - 저녁: 일몰 1시간 전부터 노을빛이 들어와 일몰 즈음 가장 짙고, 저녁 시민박명이 끝날 때까지 천천히 밤 풍경
// - 그림은 밤 그림 그대로 두고 위에 덧칠: 하늘(마스크 영역) → 낮 하늘/노을, 불빛(창문·반사·랜턴, 마스크) → 낮에는 꺼짐, 장면 전체 밝기·색
import { V } from './backdrops.js';

const W = 320, H = 180;
let data = null; // { today, tomorrow } — /api/sky
let override = null; // 점검용: 하늘 시각 고정
export const setSkyData = (d) => { data = d; };
export const setSkyClockOverride = (ms) => { override = ms; };

const ss = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const MIN = 60000;
/** ms 시각의 빛: day(낮 0~1), glow(노을·아침놀 0~1) */
export function lightAt(ms) {
  ms = override ?? ms;
  if (!data) return { day: 0, glow: 0 };
  const kstDay = new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
  const d = data.tomorrow?.date === kstDay ? data.tomorrow : data.today;
  if (!d) return { day: 0, glow: 0 };
  const D0 = Date.parse(d.civilDawn), R = Date.parse(d.sunrise), S = Date.parse(d.sunset), D1 = Date.parse(d.civilDusk);
  let day, glow;
  if (ms < (R + S) / 2) {
    day = ss((ms - D0) / (R + 20 * MIN - D0)); // 시민박명 → 일출 +20분
    glow = 0.55 * (ms < R ? ss((ms - D0) / (R - D0)) : 1 - ss((ms - R) / (40 * MIN))); // 아침놀은 짧고 옅게
  } else {
    day = 1 - ss((ms - (S - 15 * MIN)) / (D1 - (S - 15 * MIN))); // 일몰 15분 전부터 시민박명 끝까지 천천히 밤
    glow = ms < S ? ss((ms - (S - 60 * MIN)) / (60 * MIN)) : 1 - ss((ms - S) / (D1 - S)); // 일몰 1시간 전부터 → 일몰 때 가장 짙게
  }
  return { day: Math.max(0, Math.min(1, day)), glow: Math.max(0, Math.min(1, glow)) };
}
/**
 * 낮·노을·밤 그림을 따로 가진 장면(옥상)의 섞는 비율: 밤 그림 위에 노을 그림을 sunset만큼, 그 위에 낮 그림을 day만큼
 * - 낮: 낮 그림 100% / 일몰 1시간 전부터 노을 그림이 들어와 일몰 때 노을 그림 100%
 * - 일몰 뒤 시민박명이 끝날 때까지 노을 그림이 밤 그림으로 천천히 바뀜 (아침은 반대로)
 */
export function sceneWeights(ms) {
  const L = lightAt(ms);
  // 낮 ↔ 노을 그림이 반반 섞여 해가 둘로 보이는 시간을 짧게 (비율 0.25~0.75 사이만 섞음)
  // 노을 ↔ 밤은 시민박명 끝(시작)에 딱 밤이 되도록 아래쪽은 그대로 두고 위쪽만 당김
  return { day: ss((L.day * (1 - L.glow) - 0.25) / 0.5), sunset: ss((1 - (1 - L.glow) * (1 - L.day)) / 0.75), light: L };
}
/** 따로 그린 낮·노을 그림이 있어 색 덧칠을 하지 않는 장면 */
const OWN_ART = { rooftop: true, park: true };

/** 밤 불빛(램프·랜턴·반딧불)의 세기: 낮에는 약하게 */
export const nightness = (ms) => 1 - lightAt(ms).day * 0.85;

// 장면별 마스크 (흰 부분 = 하늘 / 불빛)
const masks = {};
function mask(name) {
  if (!masks[name]) { const im = new Image(); im.src = `/img/scenes/masks/${name}.png?v=${V}`; masks[name] = im; }
  const im = masks[name];
  return im.complete && im.naturalWidth ? im : null;
}
const OUTDOOR = {};
const SKY = {
  day: [[0, '#4f9fe3'], [0.65, '#8fc8f0'], [1, '#cfe9f6']],
  dusk: [[0, '#3b3f86'], [0.45, '#b4597c'], [0.8, '#f08a5d'], [1, '#ffc27a']],
};
let cache = { key: '', cv: null };
function layer(scene, L, cw, chh) {
  const sky = mask(`${scene}-sky`), lights = mask(`${scene}-lights`);
  const key = `${scene}|${cw}|${L.day.toFixed(3)}|${L.glow.toFixed(3)}|${!!sky}${!!lights}`; // 마스크를 다 받으면 다시 만듦
  if (cache.key === key) return cache.cv;
  const cv = cache.cv && cache.cv.width === cw ? cache.cv : document.createElement('canvas');
  cv.width = cw; cv.height = chh;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cw, chh);
  if (sky) {
    // 하늘: 낮 하늘을 day만큼, 그 위에 노을을 glow만큼 → 하늘 마스크로 오림
    const grad = (stops, y0, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
    const horizon = chh * (OUTDOOR[scene] ? 0.56 : 0.42);
    c.globalAlpha = L.day; c.fillStyle = grad(SKY.day, 0, horizon); c.fillRect(0, 0, cw, chh);
    c.globalAlpha = L.glow * 0.9; c.fillStyle = grad(SKY.dusk, 0, horizon); c.fillRect(0, 0, cw, chh);
    c.globalAlpha = 1; c.globalCompositeOperation = 'destination-in'; c.drawImage(sky, 0, 0, cw, chh);
    c.globalCompositeOperation = 'source-over';
  }
  if (lights && L.day > 0) {
    // 밤 불빛(창문·호수 반사·랜턴)은 낮에 꺼짐: 불빛 자리를 차분한 건물·물빛으로
    const off = document.createElement('canvas'); off.width = cw; off.height = chh;
    const o = off.getContext('2d');
    o.fillStyle = scene === 'park' ? '#46607a' : '#4a5670'; o.fillRect(0, 0, cw, chh);
    o.globalCompositeOperation = 'destination-in'; o.drawImage(lights, 0, 0, cw, chh);
    c.globalAlpha = L.day * 0.85; c.drawImage(off, 0, 0); c.globalAlpha = 1;
  }
  cache = { key, cv };
  return cv;
}

/** 1) 하늘·불빛 (배경을 그린 직후, 아바타보다 먼저) */
export function applySky(c, scene, ms) {
  const L = lightAt(ms);
  if (OWN_ART[scene]) return L;
  if (L.day < 0.003 && L.glow < 0.003) return L; // 밤: 그림 그대로
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(layer(scene, L, c.canvas.width, c.canvas.height), 0, 0);
  c.restore();
  return L;
}

/** 2) 장면 전체의 빛 (아바타·소품까지 다 그린 뒤): 낮에는 밝고 산뜻하게, 노을 무렵 따뜻하게, 방·상점은 창으로 들어오는 빛 */
export function applyGrade(c, scene, ms) {
  const L = lightAt(ms);
  if (OWN_ART[scene]) return L; // 옥상은 낮·노을 그림을 그대로 씀 → 아바타·닉네임에 색이 덧입혀지지 않음
  if (L.day < 0.003 && L.glow < 0.003) return L;
  const cw = c.canvas.width, chh = c.canvas.height, indoor = !OUTDOOR[scene];
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'soft-light';
  c.fillStyle = `rgba(255,248,236,${(indoor ? 0.35 : 0.6) * L.day})`; c.fillRect(0, 0, cw, chh);
  c.globalCompositeOperation = 'screen';
  c.fillStyle = `rgba(110,125,150,${(indoor ? 0.12 : 0.22) * L.day})`; c.fillRect(0, 0, cw, chh);
  c.globalCompositeOperation = 'soft-light';
  c.fillStyle = `rgba(255,140,80,${(indoor ? 0.3 : 0.5) * L.glow})`; c.fillRect(0, 0, cw, chh);
  if (indoor) {
    const win = scene === 'room' ? [61, 48] : [198, 30];
    const g = c.createRadialGradient(win[0] / W * cw, win[1] / H * chh, 0, win[0] / W * cw, win[1] / H * chh, cw * 0.45);
    const warm = L.glow > L.day ? '255,170,110' : '255,246,225';
    g.addColorStop(0, `rgba(${warm},${0.28 * Math.max(L.day, L.glow * 0.8)})`); g.addColorStop(1, `rgba(${warm},0)`);
    c.globalCompositeOperation = 'screen'; c.fillStyle = g; c.fillRect(0, 0, cw, chh);
  }
  c.restore();
  return L;
}
