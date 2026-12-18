// 'AI 작곡' 실제 악기 연주기: AI가 쓴 악보(JSON)를 실제 악기 녹음 샘플로 연주해 WAV 샘플로 만듭니다.
//  - 악기 소리: server/samples (FluidR3_GM 사운드폰트에서 음 하나씩 잘라 낸 녹음, MIT 라이선스 · CREDITS.md 참고)
//  - 방향: 일기를 쓰거나 옥상에서 쉬는 공간에 녹아드는 따뜻하고 아늑한 생활형 게임 BGM (잔잔한 로파이·어쿠스틱·오르골·재즈 피아노)
//    · 음마다 세기에 따라 부드럽게 다듬은 음색(펠트 피아노처럼 둥글게, 오르골·종소리의 날카로운 고음은 눌러서)
//    · 동시에 울리는 악기는 멜로디 + 반주 하나 + (베이스 또는 패드) + 가벼운 타악기까지. 현악기·패드는 B 구간에만 여리게
//    · 멜로디가 바쁜 마디는 반주를 비워 여백을 두고, 반복할 때마다 반주 모양·세기가 조금씩 달라짐
//    · 프레이즈 단위의 자연스러운 강약, 사람 손 같은 작은 흔들림, 끝은 천천히 느려지며 펼친 화음으로 마무리, 잔향은 가볍게
//  - 출력 형식은 기존과 같음 (22050Hz 모노 → toWav). 실패하면 compose.js가 기존 파형 합성(synth.js)으로 대신 만듦
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_RATE, MIN_SEC, MAX_SEC, TARGET_SEC, SCALES } from './synth.js';

let DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples');
const KEYS = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const CHORD_SCALE = { major: SCALES.major, minor: SCALES.minor, dorian: SCALES.dorian, pentatonic: SCALES.major, minor_pentatonic: SCALES.minor };

// ───────────── 악기 목록 ─────────────
// (strings 멜로디, strum·pulse 반주, beat 드럼은 예전 악보와의 호환용: 받아들이되 부드러운 방식으로 연주)
export const LEAD_INSTRUMENTS = ['piano', 'epiano', 'musicbox', 'celesta', 'vibes', 'kalimba', 'marimba', 'glock', 'bells', 'nylon', 'steel', 'harp', 'flute', 'strings'];
export const HARMONY_INSTRUMENTS = ['piano', 'epiano', 'nylon', 'steel', 'harp', 'vibes', 'marimba', 'strings', 'none'];
export const PATTERNS = ['sustain', 'arpeggio', 'broken', 'fingerpick', 'bounce', 'offbeat', 'strum', 'pulse'];
export const BASS_INSTRUMENTS = ['bass', 'cello', 'piano', 'none'];
export const PAD_INSTRUMENTS = ['warmpad', 'strings', 'none'];
export const DRUM_STYLES = ['none', 'brush', 'shaker', 'soft', 'lofi', 'jingle', 'beat'];
// AI에게 권하는 목록 (호환용 이름은 뺌)
export const PROMPT_LISTS = {
  lead: LEAD_INSTRUMENTS.filter((x) => x !== 'strings'), color: [...LEAD_INSTRUMENTS.filter((x) => x !== 'strings'), 'none'],
  harmony: HARMONY_INSTRUMENTS, pattern: PATTERNS.filter((x) => x !== 'strum' && x !== 'pulse'), bass: BASS_INSTRUMENTS, pad: PAD_INSTRUMENTS, drums: DRUM_STYLES.filter((x) => x !== 'beat'),
};
export const INSTRUMENT_KO = { piano: '피아노', epiano: '전자 피아노', musicbox: '오르골', celesta: '첼레스타', vibes: '비브라폰', kalimba: '칼림바', marimba: '마림바', glock: '글로켄슈필', bells: '종소리', nylon: '클래식 기타', steel: '어쿠스틱 기타', harp: '하프', flute: '플루트', strings: '현악기', warmpad: '따뜻한 패드', cello: '첼로', bass: '콘트라베이스' };

// 악기마다: 멜로디 기준 옥타브(1도 음의 MIDI)·가장 높은 음(top), 음을 뗀 뒤 여운(초), 계속 울리는 악기(sustain)·저절로 울리다 사라지는 악기(ring),
// 음량 보정(gain), 음색(tone: 세게 칠 때의 밝기 상한 Hz — 여리게 칠수록 더 둥글게), 소리가 피어나는 시간(attack 초)
const SPEC = {
  piano:    { base: 60, top: 88, release: 0.7, gain: 0.95, tone: 3000, attack: 0.007 },
  epiano:   { base: 60, top: 88, release: 0.5, gain: 0.85, tone: 3000, attack: 0.004 },
  musicbox: { base: 72, top: 86, release: 1.3, gain: 0.9, tone: 3600, ring: true, attack: 0.004 },
  celesta:  { base: 72, top: 91, release: 1.0, gain: 0.75, tone: 3800, ring: true },
  vibes:    { base: 60, top: 89, release: 1.4, gain: 0.85, tone: 3600, ring: true },
  kalimba:  { base: 60, top: 88, release: 0.8, gain: 0.95, tone: 3200, ring: true },
  marimba:  { base: 60, top: 88, release: 0.5, gain: 0.8, tone: 3200, ring: true },
  glock:    { base: 72, top: 88, release: 1.0, gain: 0.55, tone: 2800, ring: true },
  bells:    { base: 60, top: 84, release: 1.6, gain: 0.6, tone: 2800, ring: true },
  nylon:    { base: 60, top: 86, release: 0.6, gain: 0.85, tone: 3200 },
  steel:    { base: 60, top: 86, release: 0.5, gain: 0.72, tone: 2200 },
  harp:     { base: 60, top: 90, release: 1.1, gain: 0.9, tone: 3600, ring: true },
  flute:    { base: 72, top: 93, release: 0.2, gain: 0.6, tone: 3400, sustain: true, attack: 0.045 },
  strings:  { base: 60, top: 88, release: 0.9, gain: 0.55, tone: 2200, sustain: true, attack: 0.4 },
  warmpad:  { base: 60, top: 84, release: 1.0, gain: 0.6, tone: 2000, sustain: true, attack: 0.5 },
  cello:    { base: 36, top: 60, release: 0.45, gain: 0.62, tone: 1500, sustain: true, attack: 0.06 },
  bass:     { base: 36, top: 60, release: 0.25, gain: 0.62, tone: 850 },
};
const DRUM_SPEC = { release: 0.25, gain: 1, tone: 7000 };
// 악보의 옛 악기 이름(파형) → 실제 악기 (예전 형식의 악보도 새 방식으로 연주)
const LEGACY_LEAD = { square: 'epiano', pulse: 'epiano', triangle: 'piano', sine: 'piano', musicbox: 'musicbox', pluck: 'nylon' };

const pick = (v, list, d) => (list.includes(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const GUITARS = ['nylon', 'steel'];

// 편곡 스타일: AI가 문장 전체의 분위기로 고름 (판단이 어렵거나 값이 없으면 gamebgm)
//  - acoustic (따뜻한 어쿠스틱): 차분함·감성·따뜻함·위로·추억·편안함 → 부드러운 피아노 + 한 음씩 튕기는 클래식 기타
//  - gamebgm (감성 게임 BGM): 몽환·아기자기·신남·설렘·동화 → 오르골·첼레스타·칼림바 + 부드러운 피아노, 맑은 건반 장식, 패드·베이스·가벼운 타악기
// 스타일은 AI가 빠뜨린 값의 기본 편성만 정함. AI가(사용자 요청에 따라) 직접 고른 악기·반주는 그대로 따름
export const STYLES = ['acoustic', 'gamebgm'];
export const DEFAULT_STYLE = 'gamebgm';
function styleDefaults(style, slow) {
  return style === 'acoustic'
    ? { lead: 'piano', harmony: 'nylon', pattern: 'fingerpick', color: 'none', pad: 'none', drums: slow ? 'none' : 'shaker', bass: 'none' }
    : { lead: slow ? 'musicbox' : 'kalimba', harmony: 'piano', pattern: slow ? 'arpeggio' : 'bounce', color: 'celesta', pad: slow ? 'warmpad' : 'none', drums: slow ? 'none' : 'soft', bass: slow ? 'none' : 'bass' };
}

/** AI가 고른 편곡(스타일·악기·반주·드럼)을 검사·정리. 빠진 값은 스타일과 빠르기에 맞는 기본값 */
export function normalizeArrangement(raw, score) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const style = pick(s.style, STYLES, DEFAULT_STYLE);
  const D = styleDefaults(style, score.bpm < 90);
  const lead = pick(s.lead, LEAD_INSTRUMENTS, LEGACY_LEAD[s.lead] || D.lead);
  const harmonyDefault = GUITARS.includes(lead) ? 'nylon' : lead === 'epiano' ? 'epiano' : D.harmony;
  const harmony = pick(s.harmony, HARMONY_INSTRUMENTS, harmonyDefault);
  const isGuitar = GUITARS.includes(harmony);
  let pattern = pick(s.pattern, PATTERNS, isGuitar ? 'fingerpick' : D.pattern);
  if (pattern === 'strum') pattern = isGuitar ? 'fingerpick' : 'arpeggio'; // 긁는 반주 대신 한 음씩 튕기기
  if (pattern === 'pulse') pattern = 'bounce';
  if (pattern === 'fingerpick' && !isGuitar && harmony !== 'harp') pattern = 'arpeggio';
  const drums = pick(s.drums, DRUM_STYLES, D.drums);
  // 기타 손가락 연주는 엄지가 낮은 음을 맡으니 베이스는 기본으로 빼고, 드럼이 없으면 베이스도 없이
  const bassDefault = score.bass === 'none' || pattern === 'fingerpick' || drums === 'none' ? 'none' : D.bass;
  let pad = pick(s.pad, PAD_INSTRUMENTS, harmony === 'none' ? 'none' : D.pad);
  if (harmony === 'strings' && pad === 'strings') pad = 'none';
  let color = pick(s.color, LEAD_INSTRUMENTS, D.color);
  if (color === lead && !LEAD_INSTRUMENTS.includes(s.color)) color = lead === 'celesta' ? 'musicbox' : 'celesta';
  const energy = clamp(Math.round(Number(s.energy) || (score.bpm >= 108 ? 3 : score.bpm <= 76 ? 2 : 3)), 1, 5);
  return {
    style, lead, harmony, pattern, pad, drums, energy,
    bass: pick(s.bass, BASS_INSTRUMENTS, bassDefault),
    color: color === lead || color === 'strings' ? 'none' : color,
    swing: s.swing === true || Number(s.swing) > 0 ? clamp(Number(s.swing === true ? 0.6 : s.swing), 0, 1) : 0,
    // 7화음(재즈 피아노·로파이처럼 포근한 색). 밝고 빠른 곡은 3화음이 더 산뜻함
    sevenths: typeof s.sevenths === 'boolean' ? s.sevenths : score.bpm < 100 || drums === 'lofi' || harmony === 'epiano',
  };
}

// ───────────── 샘플 불러오기 (처음 쓸 때 그 악기만) ─────────────
let index = null;
const bank = new Map(); // 이름 → { notes:[{midi, data:Int16Array}] }
function loadIndex() {
  if (!index) index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
  if (index.sampleRate !== SAMPLE_RATE) throw new Error('sample rate mismatch');
  return index;
}
function inst(name) {
  if (bank.has(name)) return bank.get(name);
  const meta = loadIndex().instruments[name];
  if (!meta) throw new Error(`no samples: ${name}`);
  const buf = fs.readFileSync(path.join(DIR, `${name}.s16`));
  const all = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1);
  const v = { notes: meta.map((m) => ({ midi: m.midi, data: all.subarray(m.offset, m.offset + m.length) })) };
  bank.set(name, v);
  return v;
}
/** 샘플이 모두 있는지 (서버 시작 때 가볍게 확인) */
export function samplesAvailable() {
  try { const ix = loadIndex(); return Object.keys(SPEC).every((k) => ix.instruments[k]) && fs.existsSync(path.join(DIR, 'piano.s16')); } catch { return false; }
}

// 반복해도 같은 곡이면 같은 소리 (작은 흔들림도 악보로 정해지는 난수)
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

/**
 * 한 음 연주: 가장 가까운 녹음을 음높이에 맞게 늘이거나 줄여(선형 보간) buf에 더함
 * vel 0~1: 세기 — 음량과 함께 음색도 바뀜(여린 음일수록 둥글고 어둡게, 2단 저역 통과), dur: 누르는 시간(초)
 */
function play(buf, t, name, midi, dur, vel, gain = 1) {
  const sr = SAMPLE_RATE, spec = SPEC[name] || DRUM_SPEC, I = inst(name);
  let best = I.notes[0];
  for (const n of I.notes) if (Math.abs(n.midi - midi) < Math.abs(best.midi - midi)) best = n;
  const ratio = 2 ** ((midi - best.midi) / 12);
  const data = best.data;
  const start = Math.floor(t * sr);
  if (start >= buf.length || start < 0) return;
  const holdN = Math.floor(dur * sr);
  const relN = Math.max(1, Math.floor(spec.release * sr));
  const maxN = Math.min(buf.length - start, Math.floor((data.length - 2) / ratio), spec.ring ? Math.floor(Math.max(dur, 0.25) * sr) + relN : holdN + relN);
  const g = (gain * spec.gain * (0.06 + 0.94 * vel ** 1.25)) / 32768;
  const fc = spec.tone * (0.45 + 0.55 * vel);
  const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
  const atkN = Math.max(24, Math.floor((spec.attack ?? 0.002) * sr));
  let l1 = 0, l2 = 0, pos = 0;
  for (let i = 0; i < maxN; i++) {
    const k = pos | 0, f = pos - k;
    const s = data[k] + (data[k + 1] - data[k]) * f;
    l1 += a * (s - l1); l2 += a * (l1 - l2);
    let env = 1;
    if (!spec.ring && i > holdN) env = Math.max(0, 1 - (i - holdN) / relN) ** 2;
    else if (spec.ring && i > maxN - relN) env = Math.max(0, (maxN - i) / relN);
    if (i < atkN) env *= (i / atkN) ** (spec.sustain ? 1.5 : 1);
    buf[start + i] += l2 * env * g;
    pos += ratio;
  }
}

// ───────────── 음높이 계산 ─────────────
function degreeMidi(score, deg, base) {
  const sc = SCALES[score.scale];
  const i = deg - 1;
  return base + KEYS[score.key] + sc[((i % sc.length) + sc.length) % sc.length] + 12 * Math.floor(i / sc.length);
}
/** 화음 구성음 (seventh=true면 7음 추가). 반주 음역 lo 근처로 모음 */
function chordTones(score, degree, lo, seventh = false) {
  const sc = CHORD_SCALE[score.scale];
  const ks = seventh ? [0, 2, 4, 6] : [0, 2, 4];
  let notes = ks.map((k) => { const i = degree - 1 + k; return KEYS[score.key] + sc[i % 7] + 12 * Math.floor(i / 7); });
  notes = notes.map((n) => { let m = n; while (m < lo) m += 12; while (m >= lo + 12) m -= 12; return m; }).sort((x, y) => x - y);
  return notes;
}
const rootOf = (score, degree, lo) => { const sc = CHORD_SCALE[score.scale]; let m = KEYS[score.key] + sc[(degree - 1) % 7]; while (m < lo) m += 12; while (m >= lo + 12) m -= 12; return m; };

const RIT = 0.28;       // 마지막 마디에서 빠르기가 28%까지 느려짐
const FINAL_BARS = 1.7; // 끝 화음 길이(마디, 느려진 빠르기 기준)
/** 곡 길이 계획: 도입 1마디 + 구간 반복(마지막 마디는 점점 느리게) + 끝 화음 → 30~60초 (가능하면 44초 근처) */
export function planNatural(score) {
  const bar = 240 / score.bpm;
  const sec = bar * 4;
  const extra = bar * (1 + RIT / 2 + FINAL_BARS * (1 + RIT));
  const lo = Math.ceil((MIN_SEC - extra) / sec), hi = Math.floor((MAX_SEC - extra - 1.5) / sec);
  const count = Math.max(1, Math.min(hi, Math.max(lo, Math.round((TARGET_SEC + 3 - extra) / sec))));
  const order = Array.from({ length: count }, (_, i) => score.form[i % score.form.length]);
  // 느린 곡이라 구간이 2~3번뿐이어도 B(대비되는 구간)를 꼭 들려줌: A B / A B A
  if (count >= 2 && !order.includes('B') && score.sections.B && score.sections.B !== score.sections.A) order[count === 2 ? 1 : count - 2] = 'B';
  return { bar, order, seconds: count * sec + extra + 1.5 };
}

// ───────────── 반주 형태 (한 마디 16칸) — 마디마다 몇 가지 모양 중 하나, 멜로디가 바쁜 마디는 성긴 모양 ─────────────
// [칸, 몇 번째 음(-1 낮은 근음, -2 낮은 5음, 0~3 화음음, 4~ 한 옥타브 위), 세기 배율]
const SHAPES = {
  arpeggio: [
    [[0, -1, 1], [4, 1, 0.62], [8, 2, 0.66], [12, 3, 0.58]],
    [[0, -1, 1], [3, 1, 0.58], [6, 2, 0.62], [10, 4, 0.55], [12, 2, 0.5]],
    [[0, -1, 1], [4, 2, 0.62], [6, 3, 0.55], [8, 1, 0.6], [12, 2, 0.55]],
  ],
  arpeggioSparse: [[[0, -1, 1], [6, 2, 0.6], [10, 3, 0.52]], [[0, -1, 1], [8, 1, 0.6]]],
  broken: [ // 왼손 낮은 음 + 오른손 두 음 (포근한 왈츠·발라드 느낌)
    [[0, -1, 1], [4, 'up', 0.55], [10, 'up', 0.5]],
    [[0, -1, 1], [6, 'up', 0.55], [8, -2, 0.7], [12, 'up', 0.5]],
  ],
  brokenSparse: [[[0, -1, 1], [8, 'up', 0.5]]],
  fingerpick: [ // 엄지(낮은 음) + 검지·중지가 한 음씩
    [[0, -1, 1], [4, 1, 0.58], [6, 2, 0.5], [8, -2, 0.78], [12, 3, 0.55]],
    [[0, -1, 1], [3, 2, 0.55], [6, 1, 0.5], [8, -2, 0.78], [11, 3, 0.52], [14, 2, 0.45]],
    [[0, -1, 1], [4, 2, 0.58], [8, -2, 0.75], [10, 1, 0.48], [12, 3, 0.55]],
  ],
  fingerpickSparse: [[[0, -1, 1], [4, 2, 0.55], [8, -2, 0.7]], [[0, -1, 1], [6, 1, 0.5], [10, 3, 0.48]]],
  bounce: [ // 가볍게 '쿵-짝': 낮은 음 + 짧은 두 음 화음
    [[0, -1, 0.9], [4, 'upS', 0.5], [8, -2, 0.72], [12, 'upS', 0.48]],
    [[0, -1, 0.9], [4, 'upS', 0.5], [10, 'upS', 0.42], [12, 'upS', 0.46]],
  ],
  bounceSparse: [[[0, -1, 0.9], [4, 'upS', 0.48], [12, 'upS', 0.42]]],
  offbeat: [ // 로파이 엇박 화음
    [[0, 'all', 0.75], [6, 'allS', 0.5], [10, 'all', 0.55]],
    [[0, 'all', 0.75], [7, 'allS', 0.48], [10, 'all', 0.42]],
  ],
  offbeatSparse: [[[0, 'all', 0.7], [10, 'allS', 0.38]]],
};

/** 악보 + 편곡 → 오디오 샘플 (Float32, 모노) */
export function renderNatural(score, arr) {
  const sr = SAMPLE_RATE;
  const { bar, order, seconds } = planNatural(score);
  const step = bar / 16;
  const buf = new Float32Array(Math.ceil((seconds + 2.5) * sr));
  // 연주의 작은 흔들림·반주 모양 선택: 만들 때마다 새 난수(arr.seed), 없으면 악보로 정해지는 값
  const seed = Number.isInteger(arr.seed) ? arr.seed : [...`${score.title}${score.bpm}${score.key}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rand = rng(seed);
  const human = (ms) => (rand() - 0.5) * 2 * ms / 1000; // 타이밍 흔들림
  const swing = arr.swing ? arr.swing * step * 0.42 : 0;
  const swingAt = (s) => (s % 4 === 2 ? swing : 0); // 8분음표 뒷박을 살짝 늦게
  const lofi = arr.drums === 'lofi';
  const seventh = arr.sevenths;
  const level = 0.5 + 0.06 * arr.energy; // 전체 세기 (energy로 크게 달라지지 않게)

  // 끝맺음 빠르기: 마지막 마디부터 점점 느리게 (악보상의 시각 → 실제 시각)
  const ritStart = bar * (1 + 4 * order.length - 1), L = bar;
  const at = (t) => { if (t <= ritStart) return t; const x = t - ritStart; return x <= L ? ritStart + x + (RIT * x * x) / (2 * L) : ritStart + L * (1 + RIT / 2) + (x - L) * (1 + RIT); };
  const stretch = (t) => (t <= ritStart ? 1 : 1 + RIT * Math.min(1, (t - ritStart) / L));
  const P = (t, name, midi, dur, vel, gain) => { if (!arr._only || arr._only === name) play(buf, at(Math.max(0, t)), name, midi, dur * stretch(t), vel, gain); }; // _only: 악기별 음량 점검용

  // 멜로디 음역: 악기의 가장 높은 음(top)을 넘지 않게 옥타브를 내림
  const leadSpec = SPEC[arr.lead];
  const allDeg = Object.values(score.sections).flatMap((s) => s.melody.map(([d]) => d)).filter((d) => d > 0);
  const fit = (base, top) => { let b = base; while (degreeMidi(score, Math.max(...allDeg), b) > top && b > 36) b -= 12; return b; };
  const leadBase = fit(leadSpec.base, leadSpec.top);
  const colorBase = arr.color !== 'none' ? fit(SPEC[arr.color].base + 12, SPEC[arr.color].top) : 0;
  const compInst = arr.harmony === 'none' ? null : arr.harmony;
  const compLo = arr.harmony === 'strings' ? 55 : GUITARS.includes(arr.harmony) ? 52 : 53;
  const lowLo = GUITARS.includes(arr.harmony) ? 40 : 41;

  // 한 마디 반주
  function comp(t, degree, vel, pattern, inst, variant, sparse) {
    if (!inst) return;
    const tones = chordTones(score, degree, compLo, seventh);
    const ext = [...tones, ...tones.map((n) => n + 12)];
    const root = rootOf(score, degree, lowLo);
    const fifth = root + (chordTones(score, degree, root)[2] - root);
    // 피아노 페달·기타 줄처럼 음을 마디 끝까지 울려 두어, 여백이 있어도 소리가 뚝 끊기지 않게
    const ring = (len, s = 0) => Math.max(step * 2, len, (16 - s) * step * 1.05);
    if (pattern === 'sustain' || inst === 'strings') {
      // 펼친 화음을 길게 (천천히 굴리듯). 다음 반복에서는 세 번째 박에 여리게 한 번 더
      [root, ...tones].forEach((n, i) => P(t + i * 0.028 + human(6), inst, n, bar * 0.97, vel * (i === 0 ? 0.75 : 0.62)));
      // 피아노는 길게 누른 화음이 저절로 사라지니, 느린 곡이나 다음 반복에서는 셋째 박에 여리게 한 번 더
      if ((variant % 2 === 1 || bar > 2.8) && !sparse && inst !== 'strings') tones.slice(1).forEach((n, i) => P(t + 8 * step + i * 0.02 + human(6), inst, n, bar * 0.48, vel * 0.4));
      return;
    }
    const set = SHAPES[sparse ? `${pattern}Sparse` : pattern] || SHAPES.arpeggio;
    const shape = set[variant % set.length];
    shape.forEach(([s, k, v], j) => {
      const next = j + 1 < shape.length ? shape[j + 1][0] : 16;
      const len = (next - s) * step;
      const tt = t + s * step + swingAt(s) + human(9);
      const vv = vel * v * (0.94 + 0.12 * rand());
      if (k === -1) P(tt, inst, root, ring(len * 1.6, s), vv * 0.9);
      else if (k === -2) P(tt, inst, fifth, ring(len * 1.4, s), vv * 0.85);
      else if (k === 'up' || k === 'upS') tones.slice(1, 3).forEach((n, i) => P(tt + i * 0.012, inst, n, k === 'upS' ? step * 1.4 : ring(len * 1.3, s), vv));
      else if (k === 'all' || k === 'allS') tones.forEach((n, i) => P(tt + i * 0.01, inst, n, k === 'allS' ? step * 2 : len * 0.95, vv));
      else P(tt, inst, ext[Math.min(k, ext.length - 1)], ring(len * 1.8, s), vv);
    });
  }

  function bassLine(t, degree, vel, busy) {
    if (arr.bass === 'none') return;
    const lo = arr.bass === 'bass' ? 33 : 36;
    const root = rootOf(score, degree, lo), fifth = chordTones(score, degree, lo)[2] ?? root + 7;
    const fifthN = fifth < root ? fifth + 12 : fifth;
    if (!busy) { P(t + human(5), arr.bass, root, bar * 0.95, vel); return; }
    const hits = lofi ? [[0, root, 6], [10, fifthN, 5]] : [[0, root, 7], [8, fifthN, 6]];
    for (const [s, n, len] of hits) P(t + s * step + swingAt(s) + human(6), arr.bass, n, len * step, vel * (s === 0 ? 1 : 0.78));
  }

  // 가벼운 타악기만: 브러시·셰이커·림·우드블록·탬버린 (강한 스네어·하이햇 비트는 쓰지 않음)
  function drumBar(t, vel, fill, thin) {
    const d = arr.drums;
    if (d === 'none') return;
    const hit = (s, name, v) => P(t + s * step + swingAt(s) + human(lofi ? 9 : 5), `drum-${name}`, 60, 0.3, clamp(v * vel * (0.9 + 0.2 * rand()), 0, 1), 3.5);
    const shaker = (base) => { for (let s = 0; s < 16; s += 2) hit(s, 'shaker', base + 0.05 * (s % 4 === 0)); };
    if (thin) { if (d === 'jingle') for (const s of [0, 8]) hit(s, 'tamb', 0.12); else shaker(0.08); return; }
    if (d === 'brush') { hit(0, 'bkick', 0.32); for (const s of [4, 12]) hit(s, 'brush', 0.28); shaker(0.09); }
    else if (d === 'shaker') { shaker(0.11); if (fill) hit(14, 'wood', 0.16); }
    else if (d === 'soft') { hit(0, 'kick', 0.26); for (const s of [4, 12]) hit(s, 'rim', 0.17); shaker(0.09); }
    else if (d === 'lofi') { hit(0, 'kick', 0.38); hit(10, 'kick', 0.24); for (const s of [4, 12]) hit(s, 'brush', 0.3); for (let s = 0; s < 16; s += 2) hit(s, 'hat', 0.06 + 0.04 * rand()); }
    else if (d === 'jingle') { hit(0, 'bkick', 0.22); for (let s = 0; s < 16; s += 2) hit(s, 'tamb', 0.09 + 0.05 * (s % 4 === 0)); if (fill) hit(12, 'chime', 0.2); }
    else { hit(0, 'kick', 0.32); hit(8, 'kick', 0.22); for (const s of [4, 12]) hit(s, 'rim', 0.2); for (let s = 0; s < 16; s += 2) hit(s, 'hat', 0.07 + 0.03 * (s % 4 === 0)); } // beat (호환)
  }

  const altPattern = { sustain: 'arpeggio', arpeggio: 'broken', broken: 'arpeggio', fingerpick: 'fingerpick', bounce: 'bounce', offbeat: 'offbeat' }[arr.pattern] || arr.pattern;
  const padLevel = arr.pad === 'strings' ? 0.22 : 0.28;
  const pad = (t, deg, v, len = bar) => { if (arr.pad === 'none') return; chordTones(score, deg, 55, seventh).slice(0, 3).forEach((n) => P(t + human(10), arr.pad, n, len * 0.98, v * 0.55, padLevel)); };

  // ── 도입 1마디: 반주만 여리게 (반주가 없으면 멜로디 악기가 화음을 펼침) ──
  const first = score.sections[order[0]];
  let t = 0;
  if (compInst) comp(t, first.chords[0], level * 0.4, ['bounce', 'offbeat'].includes(arr.pattern) ? 'arpeggio' : arr.pattern, compInst, 0, false);
  else chordTones(score, first.chords[0], leadBase - 7, seventh).forEach((n, i) => P(t + i * 0.12, arr.lead, n, bar * 0.9, level * 0.4));
  if (!compInst) pad(t, first.chords[0], level);
  t += bar;

  // ── 본 구간: 반복마다 조금씩 변화 ──
  const seen = {};
  order.forEach((name, p) => {
    const sec = score.sections[name];
    const rep = (seen[name] = (seen[name] ?? -1) + 1);
    const lastPass = p === order.length - 1;
    const firstPass = p === 0;
    // 세기 곡선은 완만하게 (극적으로 커지지 않게): 처음 조금 여리게, B에서 살짝 밝게, 마지막은 가라앉게
    const arc = order.length === 1 ? 0.9 : firstPass ? 0.86 : lastPass ? 0.84 : name === 'B' ? 0.96 : 0.92;
    const v = level * arc;
    const pattern = name === 'B' && ['sustain', 'arpeggio', 'broken'].includes(arr.pattern) ? altPattern : arr.pattern;
    const drumsOn = (!firstPass || order.length <= 2) && arr.drums !== 'none';
    // 패드·현악기: 반주가 없을 때만 계속, 아니면 대비가 필요한 B 구간에만 (베이스가 있으면 B에서도 한 번만)
    const padOn = arr.pad !== 'none' && (!compInst || (name === 'B' && (arr.bass === 'none' || rep === 0)));
    const busyBass = drumsOn && arr.energy >= 3;
    // 마디마다 멜로디 음 개수 (바쁜 마디는 반주를 성기게)
    const notesIn = [0, 0, 0, 0];
    { let s = 0; for (const [d, len] of sec.melody) { if (d > 0 && s < 64) notesIn[Math.floor(s / 16)]++; s += len; } }
    sec.chords.forEach((deg, b) => {
      const bt = t + b * bar;
      const sparse = notesIn[b] >= 5 || (b === 3 && rep > 0 && !lastPass);
      const variant = Math.floor(rand() * 3) + rep + b;
      comp(bt, deg, v * 0.42, pattern, compInst, variant, sparse);
      if (padOn) pad(bt, deg, v);
      bassLine(bt, deg, v * 0.42, busyBass && !(lastPass && b === 3));
      if (drumsOn) drumBar(bt, v, b === 3 && !lastPass, lastPass && b >= 2);
    });
    // 멜로디: 2마디 프레이즈마다 가운데로 갈수록 살짝 세게, 끝은 여리게. 첫 박·긴 음은 조금 또렷이
    const breath = !sec.melody.some(([d]) => d === 0); // 쉼표가 하나도 없으면 프레이즈 끝 음을 짧게 끊어 숨 쉴 틈
    const colorOn = arr.color !== 'none' && (lastPass || (name === 'B' && rep === 0)) && order.length > 1;
    let s = 0;
    sec.melody.forEach(([deg, len], j) => {
      if (deg > 0) {
        const phrase = Math.sin(Math.PI * ((s % 32) + len / 2) / 32);
        const accent = (s % 16 === 0 ? 0.06 : s % 4 === 0 ? 0.02 : -0.04) + Math.min(0.05, len * 0.006);
        const lv = clamp(v * (0.78 + 0.14 * phrase + accent) + (rand() - 0.5) * 0.07, 0.12, 1);
        const endOfPhrase = (s + len) % 32 === 0;
        const art = leadSpec.sustain ? 0.94 : len >= 8 ? 0.98 : 0.8 + 0.16 * rand();
        const dur = len * step * (breath && endOfPhrase ? 0.62 : art);
        const tt = t + s * step + swingAt(s) + human(8);
        P(tt, arr.lead, degreeMidi(score, deg, leadBase), dur, lv);
        // 색깔 악기(오르골·첼레스타 등)가 마지막 반복에서 멜로디를 한 옥타브 위로 여리게 겹침
        if (colorOn && (len >= 2 || j % 2 === 0)) P(tt + 0.006, arr.color, degreeMidi(score, deg, colorBase), dur, lv * 0.42);
      }
      s += len;
    });
    t += bar * 4;
  });

  // ── 끝맺음: 느려진 빠르기로 으뜸화음을 아래에서 위로 천천히 펼치고, 멜로디 악기가 으뜸음을 여리게 ──
  const lastSec = score.sections[order[order.length - 1]];
  const finalLen = bar * FINAL_BARS;
  const endInst = compInst || arr.lead;
  const tones = chordTones(score, 1, compLo, seventh);
  [rootOf(score, 1, lowLo), ...tones].forEach((n, i) => P(t + i * 0.07, endInst, n, finalLen * 0.95, level * (i === 0 ? 0.36 : 0.3)));
  if (arr.pad !== 'none' && !compInst) pad(t, 1, level * 0.8, finalLen);
  if (arr.bass !== 'none' && arr.drums !== 'none') bassLine(t, 1, level * 0.38, false);
  P(t + 0.32, arr.lead, degreeMidi(score, lastSec.melody.some(([d]) => d === 8) ? 8 : 1, leadBase), finalLen * 0.85, level * 0.5);
  if (arr.color !== 'none') P(t + 0.5, arr.color, degreeMidi(score, 5, colorBase), finalLen * 0.7, level * 0.24);
  if (arr.drums === 'jingle' || arr.lead === 'bells') P(t + 0.1, 'drum-chime', 60, 1.2, level * 0.25, 0.75);

  if (arr._raw) return buf; // 점검용: 마스터 처리 전 원래 크기
  return master(buf, Math.ceil(seconds * sr), { wet: score.bpm <= 84 ? 0.17 : 0.12, lofi });
}

// ───────────── 마무리: 가벼운 잔향 · 음량 균형 · 시작과 끝 ─────────────
function master(buf, length, { wet, lofi }) {
  const sr = SAMPLE_RATE;
  const out = new Float32Array(length);
  // 잔향 (Schroeder: 병렬 콤 필터 4개 + 직렬 올패스 2개) — 작은 방 정도로 짧고 어둡게
  const combs = [1116, 1188, 1277, 1356].map((d) => ({ buf: new Float32Array(Math.round(d * sr / 44100)), i: 0, lp: 0 }));
  const aps = [556, 441].map((d) => ({ buf: new Float32Array(Math.round(d * sr / 44100)), i: 0 }));
  const fb = 0.72, damp = 0.45;
  let lp = 0, hpIn = 0, hpOut = 0;
  const cutoff = lofi ? 0.5 : 0.72; // 날카로운 고음을 살짝 누름
  for (let i = 0; i < length; i++) {
    const x = buf[i];
    let r = 0;
    for (const c of combs) { const y = c.buf[c.i]; c.lp = y * (1 - damp) + c.lp * damp; c.buf[c.i] = x * 0.3 + c.lp * fb; c.i = (c.i + 1) % c.buf.length; r += y; }
    for (const a of aps) { const y = a.buf[a.i]; const v = -r * 0.5 + y; a.buf[a.i] = r + y * 0.5; a.i = (a.i + 1) % a.buf.length; r = v; }
    let v = x * (1 - wet * 0.4) + r * wet;
    lp += cutoff * (v - lp); v = lp;
    // 아주 낮은 웅웅거림 제거 (고역 통과 ~30Hz)
    hpOut = 0.991 * (hpOut + v - hpIn); hpIn = v; v = hpOut;
    out[i] = v;
  }
  // 음량 균형: 아주 부드러운 압축(튀는 음만 살짝)
  let env = 0;
  const att = 1 - Math.exp(-1 / (0.01 * sr)), rel = 1 - Math.exp(-1 / (0.3 * sr));
  let peak0 = 0; for (const v of out) peak0 = Math.max(peak0, Math.abs(v));
  const th = peak0 * 0.5;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(out[i]);
    env += (a > env ? att : rel) * (a - env);
    if (env > th) out[i] *= (th + (env - th) * 0.55) / env;
  }
  // 곡마다 비슷한 크기로 (라디오의 다른 곡들과 비슷한 -18 LUFS 근처). 튀는 최고치는 부드럽게 눌러 -1dB 안으로
  let sum = 0; for (const v of out) sum += v * v;
  const rms = Math.sqrt(sum / length) || 1;
  const g = 0.13 / rms;
  for (let i = 0; i < length; i++) { const v = out[i] * g; const a = Math.abs(v); out[i] = a <= 0.7 ? v : Math.sign(v) * (0.7 + 0.19 * Math.tanh((a - 0.7) / 0.19)); }
  const fadeIn = Math.floor(0.03 * sr), fadeOut = Math.floor(2.6 * sr);
  for (let i = 0; i < length; i++) {
    let f = 1;
    if (i < fadeIn) f = i / fadeIn;
    if (i > length - fadeOut) f *= ((length - i) / fadeOut) ** 1.6;
    out[i] *= f;
  }
  // 끝에 남은 무음(-60dB 아래)은 잘라 냄 (30초보다 짧아지지는 않게)
  let end = length;
  while (end > MIN_SEC * sr + sr && Math.abs(out[end - 1]) < 0.001) end--;
  return end < length ? out.slice(0, Math.min(length, end + Math.floor(0.2 * sr))) : out;
}

/** 새 방식 악보 → 기존 파형 합성용 악보 (대체 연주에 씀) */
export function legacyScore(score, arr) {
  const lead = { piano: 'triangle', epiano: 'sine', musicbox: 'musicbox', celesta: 'musicbox', vibes: 'sine', kalimba: 'pluck', marimba: 'pluck', glock: 'musicbox', bells: 'musicbox', nylon: 'pluck', steel: 'pluck', harp: 'pluck', flute: 'sine', strings: 'sine' }[arr?.lead] || score.lead;
  const drums = !arr ? score.drums : arr.drums === 'none' ? 'none' : arr.drums === 'beat' ? 'beat' : 'soft';
  return { ...score, lead, pad: arr?.pad === 'none' && arr?.harmony === 'none' ? 'none' : score.pad === 'none' ? 'sine' : score.pad, bass: arr?.bass === 'none' ? 'none' : score.bass === 'none' ? 'none' : 'triangle', drums };
}

/** 테스트 전용: 샘플 폴더를 바꿔 '샘플을 읽지 못할 때' 기존 합성으로 넘어가는지 확인 */
export const _test = { setSampleDir(d) { DIR = d; index = null; bank.clear(); }, defaultDir: DIR };
