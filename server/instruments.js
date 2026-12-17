// 'AI 작곡' 실제 악기 연주기: AI가 쓴 악보(JSON)를 실제 악기 녹음 샘플로 연주해 WAV 샘플로 만듭니다.
//  - 악기 소리: server/samples (FluidR3_GM 사운드폰트에서 음 하나씩 잘라 낸 녹음, MIT 라이선스 · CREDITS.md 참고)
//  - AI가 고른 악기·반주 형태·베이스·드럼·스윙·세기를 따라 편곡: 1마디 도입 → 구간 반복(반복마다 조금씩 변화) → 느려지며 끝맺음
//  - 음마다 세기(벨로시티)와 여운, 사람이 연주한 듯한 작은 흔들림, 잔향(리버브), 악기 간 음량 균형
//  - 출력 형식은 기존과 같음 (22050Hz 모노 → toWav). 실패하면 compose.js가 기존 파형 합성(synth.js)으로 대신 만듦
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_RATE, MIN_SEC, MAX_SEC, TARGET_SEC, SCALES } from './synth.js';

let DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples');
const KEYS = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const CHORD_SCALE = { major: SCALES.major, minor: SCALES.minor, dorian: SCALES.dorian, pentatonic: SCALES.major, minor_pentatonic: SCALES.minor };

// ───────────── 악기 목록 ─────────────
export const LEAD_INSTRUMENTS = ['piano', 'epiano', 'musicbox', 'glock', 'bells', 'nylon', 'steel', 'harp', 'flute', 'strings'];
export const HARMONY_INSTRUMENTS = ['piano', 'epiano', 'strings', 'nylon', 'steel', 'harp', 'none'];
export const PATTERNS = ['sustain', 'arpeggio', 'broken', 'strum', 'pulse', 'offbeat'];
export const BASS_INSTRUMENTS = ['cello', 'bass', 'piano', 'none'];
export const PAD_INSTRUMENTS = ['strings', 'none'];
export const DRUM_STYLES = ['none', 'brush', 'soft', 'beat', 'lofi', 'jingle'];
export const INSTRUMENT_KO = { piano: '피아노', epiano: '전자 피아노', musicbox: '오르골', glock: '글로켄슈필', bells: '종소리', nylon: '클래식 기타', steel: '어쿠스틱 기타', harp: '하프', flute: '플루트', strings: '현악기', cello: '첼로', bass: '콘트라베이스' };

// 악기마다: 멜로디 기준 옥타브(1도 음의 MIDI), 음을 뗀 뒤 여운(초), 계속 울리는 악기인지, 음량 보정
const SPEC = {
  piano:    { base: 60, release: 0.45, sustain: false, gain: 0.95 },
  epiano:   { base: 60, release: 0.35, sustain: false, gain: 0.8 },
  musicbox: { base: 72, release: 1.6, sustain: false, gain: 0.75, ring: true },
  glock:    { base: 72, release: 1.2, sustain: false, gain: 0.55, ring: true },
  bells:    { base: 60, release: 1.8, sustain: false, gain: 0.6, ring: true },
  nylon:    { base: 60, release: 0.5, sustain: false, gain: 1.0 },
  steel:    { base: 60, release: 0.45, sustain: false, gain: 0.85 },
  harp:     { base: 60, release: 1.2, sustain: false, gain: 0.95, ring: true },
  flute:    { base: 72, release: 0.18, sustain: true, gain: 0.7 },
  strings:  { base: 60, release: 0.5, sustain: true, gain: 0.95 },
  cello:    { base: 36, release: 0.35, sustain: true, gain: 1.0 },
  bass:     { base: 36, release: 0.15, sustain: false, gain: 1.0 },
};
// 악보의 옛 악기 이름(파형) → 실제 악기 (예전 형식의 악보도 새 방식으로 연주)
const LEGACY_LEAD = { square: 'epiano', pulse: 'epiano', triangle: 'piano', sine: 'piano', musicbox: 'musicbox', pluck: 'nylon' };

const pick = (v, list, d) => (list.includes(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** AI가 고른 편곡(악기·반주·드럼)을 검사·정리. 빠진 값은 분위기에 맞는 기본값 */
export function normalizeArrangement(raw, score) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const lead = pick(s.lead, LEAD_INSTRUMENTS, LEGACY_LEAD[s.lead] || 'piano');
  const guitarLead = lead === 'nylon' || lead === 'steel';
  const harmonyDefault = guitarLead ? lead : lead === 'piano' ? 'piano' : lead === 'epiano' ? 'epiano' : 'piano';
  const harmony = pick(s.harmony, HARMONY_INSTRUMENTS, harmonyDefault);
  const drumsRaw = pick(s.drums, DRUM_STYLES, 'soft');
  const isGuitar = harmony === 'nylon' || harmony === 'steel';
  const pattern = pick(s.pattern, PATTERNS, isGuitar ? 'strum' : score.bpm < 80 ? 'arpeggio' : 'broken');
  const bassDefault = score.bass === 'none' ? 'none' : score.bpm < 84 && drumsRaw === 'none' ? 'cello' : 'bass';
  return {
    lead, harmony, pattern,
    bass: pick(s.bass, BASS_INSTRUMENTS, bassDefault),
    pad: pick(s.pad, PAD_INSTRUMENTS, score.pad && score.pad !== 'none' && harmony !== 'strings' ? 'strings' : 'none'),
    drums: drumsRaw,
    swing: s.swing === true || Number(s.swing) > 0 ? clamp(Number(s.swing === true ? 0.6 : s.swing), 0, 1) : 0,
    energy: clamp(Math.round(Number(s.energy) || (score.bpm >= 112 ? 4 : score.bpm <= 76 ? 2 : 3)), 1, 5),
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
 * vel 0~1: 세기(음량 + 여린 음은 살짝 어둡게), dur: 누르는 시간(초)
 */
function play(buf, t, name, midi, dur, vel, gain = 1) {
  const sr = SAMPLE_RATE, spec = SPEC[name] || SPEC.piano, I = inst(name);
  let best = I.notes[0];
  for (const n of I.notes) if (Math.abs(n.midi - midi) < Math.abs(best.midi - midi)) best = n;
  const ratio = 2 ** ((midi - best.midi) / 12);
  const data = best.data;
  const start = Math.floor(t * sr);
  if (start >= buf.length || start < 0) return;
  const holdN = Math.floor(dur * sr);
  const relN = Math.floor(spec.release * sr);
  const maxN = Math.min(buf.length - start, Math.floor((data.length - 2) / ratio), spec.ring ? Math.floor(Math.max(dur, 0.2) * sr) + relN : holdN + relN);
  const g = (gain * spec.gain * (0.18 + 0.82 * vel ** 1.5)) / 32768;
  // 여린 음일수록 밝기를 조금 줄임 (1차 저역 통과)
  const a = clamp(0.25 + 0.75 * vel, 0.25, 1);
  let lp = 0, pos = 0;
  for (let i = 0; i < maxN; i++) {
    const k = pos | 0, f = pos - k;
    const s = data[k] + (data[k + 1] - data[k]) * f;
    lp += a * (s - lp);
    let env = 1;
    if (!spec.ring && i > holdN) env = Math.max(0, 1 - (i - holdN) / relN) ** 2;
    else if (spec.ring && i > maxN - relN) env = Math.max(0, (maxN - i) / relN);
    if (i < 32) env *= i / 32; // 짧은 시작 (딸깍 소리 방지)
    buf[start + i] += lp * env * g;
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

/** 곡 길이 계획: 도입 1마디 + 구간 반복 + 끝 화음(1.6마디) → 30~60초 (가능하면 44초 근처) */
export function planNatural(score) {
  const bar = 240 / score.bpm;
  const sec = bar * 4;
  const extra = bar * 2.6; // 도입 1마디 + 끝 화음 1.6마디
  const lo = Math.ceil((MIN_SEC - extra) / sec), hi = Math.floor((MAX_SEC - extra - 1.5) / sec);
  const count = Math.max(1, Math.min(hi, Math.max(lo, Math.round((TARGET_SEC - extra) / sec))));
  const order = Array.from({ length: count }, (_, i) => score.form[i % score.form.length]);
  // 느린 곡이라 구간이 2~3번뿐이어도 B(대비되는 구간)를 꼭 들려줌: A B / A B A
  if (count >= 2 && !order.includes('B') && score.sections.B && score.sections.B !== score.sections.A) order[count === 2 ? 1 : count - 2] = 'B';
  return { bar, order, seconds: count * sec + extra + 1.5 };
}

// ───────────── 반주 형태 (한 마디 16칸) ─────────────
// [칸, 몇 번째 화음음(0~3, 4이상은 한 옥타브 위), 길이(칸), 세기 배율]
const ARP = [[0, 0, 4, 1], [2, 1, 4, 0.8], [4, 2, 4, 0.85], [6, 4, 4, 0.8], [8, 3, 4, 0.9], [10, 2, 4, 0.75], [12, 1, 4, 0.8], [14, 2, 4, 0.7]];
const BROKEN = [[0, 0, 2, 1], [2, 2, 2, 0.7], [4, 1, 2, 0.8], [6, 2, 2, 0.7], [8, 0, 2, 0.9], [10, 2, 2, 0.7], [12, 1, 2, 0.8], [14, 2, 2, 0.7]];
// 기타 스트럼: [칸, 아래(1)/위(-1), 세기]
const STRUM = [[0, 1, 1], [4, 1, 0.75], [6, -1, 0.55], [10, -1, 0.6], [12, 1, 0.8], [14, -1, 0.55]];
const STRUM_SOFT = [[0, 1, 1], [8, 1, 0.8], [12, -1, 0.5]];

/** 악보 + 편곡 → 오디오 샘플 (Float32, 모노) */
export function renderNatural(score, arr) {
  const sr = SAMPLE_RATE;
  const { bar, order, seconds } = planNatural(score);
  const step = bar / 16;
  const buf = new Float32Array(Math.ceil((seconds + 2.5) * sr));
  const seed = [...`${score.title}${score.bpm}${score.key}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rand = rng(seed);
  const human = (ms) => (rand() - 0.5) * 2 * ms / 1000; // 타이밍 흔들림
  const swing = arr.swing ? arr.swing * step * 0.42 : 0;
  const swingAt = (s) => (s % 4 === 2 ? swing : 0); // 8분음표 뒷박을 살짝 늦게
  const lofi = arr.drums === 'lofi' || (arr.lead === 'epiano' && arr.harmony === 'epiano');
  const seventh = lofi || (arr.harmony === 'epiano');
  const level = 0.55 + 0.09 * arr.energy; // 전체 세기
  const leadSpec = SPEC[arr.lead];
  // 멜로디 음역: 가장 높은 음이 너무 높으면 한 옥타브 내림
  const allDeg = Object.values(score.sections).flatMap((s) => s.melody.map(([d]) => d)).filter((d) => d > 0);
  let leadBase = leadSpec.base;
  if (degreeMidi(score, Math.max(...allDeg), leadBase) > 96) leadBase -= 12;
  const compLo = arr.harmony === 'strings' ? 55 : arr.harmony === 'nylon' || arr.harmony === 'steel' ? 52 : 53;

  // 한 마디 반주
  function comp(t, degree, vel, pattern, inst, barLen = bar, final = false) {
    if (inst === 'none') return;
    const tones = chordTones(score, degree, compLo, seventh);
    const ext = [...tones, ...tones.map((n) => n + 12)];
    if (final || pattern === 'sustain') {
      tones.forEach((n, i) => play(buf, t + i * 0.012 + human(6), inst, n, barLen * 0.98, vel * 0.8));
      if (inst !== 'strings') play(buf, t, inst, tones[0] - 12, barLen * 0.98, vel * 0.6);
      return;
    }
    if (pattern === 'arpeggio' || pattern === 'broken') {
      for (const [s, k, len, v] of pattern === 'arpeggio' ? ARP : BROKEN) play(buf, t + s * step + swingAt(s) + human(8), inst, ext[Math.min(k, ext.length - 1)], len * step * 1.4, vel * v);
      return;
    }
    if (pattern === 'strum') {
      const guitar = inst === 'nylon' || inst === 'steel';
      const voicing = guitar ? [rootOf(score, degree, 40), ...tones, tones[0] + 12, tones[1] + 12].sort((x, y) => x - y) : tones;
      for (const [s, dir, v] of arr.energy >= 3 ? STRUM : STRUM_SOFT) {
        const notes = dir > 0 ? voicing : [...voicing].reverse().slice(0, 4);
        notes.forEach((n, i) => play(buf, t + s * step + swingAt(s) + i * (dir > 0 ? 0.014 : 0.009) + human(5), inst, n, step * (s === 0 ? 6 : 3), vel * v * (0.85 + 0.15 * (i / notes.length))));
      }
      return;
    }
    if (pattern === 'pulse') {
      for (const s of [0, 4, 8, 12]) tones.forEach((n) => play(buf, t + s * step + human(6), inst, n, step * 3, vel * (s % 8 === 0 ? 0.85 : 0.65)));
      return;
    }
    // offbeat (로파이 느낌의 엇박 화음)
    [[0, 5, 0.85], [6, 2, 0.6], [10, 4, 0.7]].forEach(([s, len, v]) => tones.forEach((n, i) => play(buf, t + s * step + swingAt(s) + i * 0.008 + human(10), inst, n, len * step, vel * v)));
  }

  function bassLine(t, degree, vel, busy) {
    if (arr.bass === 'none') return;
    const lo = arr.bass === 'cello' ? 36 : arr.bass === 'piano' ? 36 : 33;
    const root = rootOf(score, degree, lo), fifth = chordTones(score, degree, lo)[2] ?? root + 7;
    const fifthN = fifth < root ? fifth + 12 : fifth;
    if (arr.bass === 'cello' || !busy) { play(buf, t + human(5), arr.bass, root, bar * (busy ? 0.48 : 0.96), vel); if (busy) play(buf, t + bar / 2 + human(5), arr.bass, fifthN, bar * 0.46, vel * 0.8); return; }
    const hits = arr.drums === 'lofi' ? [[0, root, 5], [7, root, 2], [10, fifthN, 5]] : arr.energy >= 4 ? [[0, root, 3], [6, root, 2], [8, fifthN, 3], [12, root + 12 > lo + 19 ? root : root + 12, 3]] : [[0, root, 6], [8, fifthN, 6]];
    for (const [s, n, len] of hits) play(buf, t + s * step + swingAt(s) + human(6), arr.bass, n, len * step * 0.9, vel * (s === 0 ? 1 : 0.8));
  }

  function drumBar(t, vel, fill) {
    const d = arr.drums;
    if (d === 'none') return;
    const hit = (s, name, v) => play(buf, t + s * step + swingAt(s) + human(d === 'lofi' ? 9 : 4), `drum-${name}`, 60, 0.4, v * vel, 0.8);
    if (d === 'brush') { for (const s of [0, 8]) hit(s, 'bkick', 0.55); for (const s of [4, 12]) hit(s, 'brush', 0.5); for (let s = 0; s < 16; s += 2) hit(s, 'shaker', 0.22 + 0.08 * (s % 4 === 0)); }
    else if (d === 'soft') { hit(0, 'kick', 0.55); hit(8, 'kick', 0.35); for (const s of [4, 12]) hit(s, 'rim', 0.38); for (let s = 0; s < 16; s += 2) hit(s, 'shaker', 0.2 + 0.07 * (s % 4 === 0)); }
    else if (d === 'jingle') { hit(0, 'kick', 0.4); for (let s = 0; s < 16; s += 2) hit(s, 'tamb', 0.26 + 0.12 * (s % 4 === 0)); if (fill) hit(12, 'chime', 0.35); }
    else if (d === 'lofi') { hit(0, 'kick', 0.7); hit(7, 'kick', 0.38); hit(10, 'kick', 0.5); for (const s of [4, 12]) hit(s, 'snare', 0.42); for (let s = 0; s < 16; s += 2) hit(s, 'hat', 0.18 + 0.1 * rand()); }
    else { // beat
      for (const s of [0, 8, 10]) hit(s, 'kick', s === 0 ? 0.8 : 0.6); for (const s of [4, 12]) hit(s, 'snare', 0.55);
      for (let s = 0; s < 16; s += 2) hit(s, s === 14 && fill ? 'ohat' : 'hat', 0.22 + 0.12 * (s % 4 === 0));
      if (fill) { hit(13, 'snare', 0.3); hit(15, 'snare', 0.4); }
    }
  }

  // ── 도입 1마디: 반주만 여리게 ──
  const first = score.sections[order[0]];
  let t = 0;
  comp(t, first.chords[0], level * 0.5, arr.pattern === 'offbeat' ? 'sustain' : arr.pattern, arr.harmony === 'none' ? arr.lead : arr.harmony);
  if (arr.pad !== 'none') play(buf, t, 'strings', chordTones(score, first.chords[0], 55)[0], bar, level * 0.3, 0.5);
  t += bar;

  // ── 본 구간: 반복마다 조금씩 변화 ──
  const seen = {};
  order.forEach((name, p) => {
    const sec = score.sections[name];
    const rep = (seen[name] = (seen[name] ?? -1) + 1);
    const lastPass = p === order.length - 1;
    const firstPass = p === 0;
    // 세기 곡선: 처음은 여리게, 가운데서 커지고, 마지막은 조금 가라앉게
    const arc = order.length === 1 ? 0.9 : firstPass ? 0.78 : lastPass ? 0.88 : 0.95 + 0.04 * Math.min(1, p / 3);
    const v = level * arc;
    // B 구간은 반주 형태를 바꿔 대비, 같은 구간 두 번째부터는 다른 형태로 살짝 변주
    const alt = { sustain: 'arpeggio', arpeggio: 'broken', broken: 'arpeggio', strum: 'strum', pulse: 'broken', offbeat: 'offbeat' }[arr.pattern];
    const pattern = name === 'B' && arr.pattern !== 'strum' && arr.pattern !== 'offbeat' ? alt : rep >= 2 && rep % 2 === 0 ? alt : arr.pattern;
    const drumsOn = !firstPass || order.length === 1;
    const padOn = arr.pad !== 'none' && (p > 0 || arr.harmony === 'none');
    const busyBass = arr.drums !== 'none' && drumsOn;
    sec.chords.forEach((deg, b) => {
      const bt = t + b * bar;
      comp(bt, deg, v * 0.62, pattern, arr.harmony);
      if (padOn) { const tones = chordTones(score, deg, 55); tones.forEach((n) => play(buf, bt + human(10), 'strings', n, bar * 0.98, v * 0.36, 0.45)); }
      bassLine(bt, deg, v * 0.78, busyBass);
      if (drumsOn) drumBar(bt, v * (lastPass ? 0.85 : 1), b === 3 && !lastPass);
    });
    // 멜로디: 마디 첫 박·긴 음은 조금 세게. 같은 구간의 세 번째 연주는 한 옥타브 위(음역이 되면)
    const octave = rep === 2 && degreeMidi(score, Math.max(...sec.melody.map(([d]) => d)), leadBase + 12) <= 96 && !SPEC[arr.lead].sustain ? 12 : 0;
    let s = 0;
    for (const [deg, len] of sec.melody) {
      if (deg > 0) {
        const accent = (s % 16 === 0 ? 0.1 : s % 4 === 0 ? 0.04 : -0.04) + Math.min(0.08, len * 0.01);
        const lv = clamp(v * (0.86 + accent) + (rand() - 0.5) * 0.06, 0.15, 1);
        play(buf, t + s * step + swingAt(s) + human(7), arr.lead, degreeMidi(score, deg, leadBase) + octave, len * step * (leadSpec.sustain ? 0.96 : 0.9), lv);
      }
      s += len;
    }
    t += bar * 4;
  });

  // ── 끝맺음: 마지막 구간에 바로 이어 으뜸화음을 길게 울리고 천천히 사라짐 ──
  const lastSec = score.sections[order[order.length - 1]];
  const finalBar = bar * 1.6;
  comp(t, 1, level * 0.62, 'sustain', arr.harmony === 'none' ? 'strings' : arr.harmony, finalBar, true);
  // 끝 화음 아래에 현악기를 여리게 깔아 여운이 갑자기 끊기지 않게 (반주가 이미 현악기면 생략)
  if (arr.harmony !== 'strings') chordTones(score, 1, 55).forEach((n) => play(buf, t + 0.05, 'strings', n, finalBar, level * (arr.pad !== 'none' ? 0.32 : 0.22), 0.45));
  bassLine(t, 1, level * 0.7, false);
  play(buf, t + 0.03, arr.lead, degreeMidi(score, lastSec.melody.some(([d]) => d === 8) ? 8 : 1, leadBase), finalBar * 0.9, level * 0.7);
  if (arr.drums !== 'none' && arr.drums !== 'jingle') play(buf, t, arr.drums === 'brush' ? 'drum-bkick' : 'drum-kick', 60, 0.4, level * 0.4, 0.8);
  if (arr.drums === 'jingle' || arr.lead === 'bells') play(buf, t, 'drum-chime', 60, 1.2, level * 0.4, 0.8);

  return master(buf, Math.ceil(seconds * sr), { wet: score.bpm <= 80 ? 0.3 : arr.energy >= 4 ? 0.16 : 0.22, lofi });
}

// ───────────── 마무리: 잔향 · 음량 균형 · 시작과 끝 ─────────────
function master(buf, length, { wet, lofi }) {
  const sr = SAMPLE_RATE;
  const out = new Float32Array(length);
  // 잔향 (Schroeder: 병렬 콤 필터 4개 + 직렬 올패스 2개)
  const combs = [1116, 1188, 1277, 1356].map((d) => ({ buf: new Float32Array(Math.round(d * sr / 44100)), i: 0, lp: 0 }));
  const aps = [556, 441].map((d) => ({ buf: new Float32Array(Math.round(d * sr / 44100)), i: 0 }));
  const fb = 0.78, damp = 0.35;
  let lp = 0, hpIn = 0, hpOut = 0;
  const cutoff = lofi ? 0.42 : 0.7; // 날카로운 고음을 살짝 누름
  for (let i = 0; i < length; i++) {
    const x = buf[i];
    let r = 0;
    for (const c of combs) { const y = c.buf[c.i]; c.lp = y * (1 - damp) + c.lp * damp; c.buf[c.i] = x * 0.3 + c.lp * fb; c.i = (c.i + 1) % c.buf.length; r += y; }
    for (const a of aps) { const y = a.buf[a.i]; const v = -r * 0.5 + y; a.buf[a.i] = r + y * 0.5; a.i = (a.i + 1) % a.buf.length; r = v; }
    let v = x * (1 - wet * 0.5) + r * wet;
    lp += cutoff * (v - lp); v = lp;
    // 아주 낮은 웅웅거림 제거 (고역 통과 ~20Hz)
    hpOut = 0.994 * (hpOut + v - hpIn); hpIn = v; v = hpOut;
    out[i] = v;
  }
  // 음량 균형: 부드러운 압축(큰 소리만 살짝 눌러 악기 간 차이를 줄임) 후 최고치 -1dB
  let env = 0;
  const att = 1 - Math.exp(-1 / (0.01 * sr)), rel = 1 - Math.exp(-1 / (0.25 * sr));
  let peak0 = 0; for (const v of out) peak0 = Math.max(peak0, Math.abs(v));
  const th = peak0 * 0.45;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(out[i]);
    env += (a > env ? att : rel) * (a - env);
    if (env > th) out[i] *= (th + (env - th) * 0.45) / env;
  }
  // 곡마다 비슷한 크기로 (라디오의 다른 곡들과 비슷한 -16 LUFS 근처): 평균 크기를 맞추고, 튀는 최고치는 부드럽게 눌러 -1dB 안으로
  let sum = 0; for (const v of out) sum += v * v;
  const rms = Math.sqrt(sum / length) || 1;
  const g = 0.15 / rms;
  for (let i = 0; i < length; i++) { const v = out[i] * g; const a = Math.abs(v); out[i] = a <= 0.7 ? v : Math.sign(v) * (0.7 + 0.19 * Math.tanh((a - 0.7) / 0.19)); }
  const fadeIn = Math.floor(0.03 * sr), fadeOut = Math.floor(2.2 * sr);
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
  const lead = { piano: 'triangle', epiano: 'sine', musicbox: 'musicbox', glock: 'musicbox', bells: 'musicbox', nylon: 'pluck', steel: 'pluck', harp: 'pluck', flute: 'sine', strings: 'sine' }[arr?.lead] || score.lead;
  const drums = !arr ? score.drums : arr.drums === 'none' ? 'none' : arr.drums === 'beat' ? 'beat' : 'soft';
  return { ...score, lead, pad: arr?.pad === 'none' && arr?.harmony === 'none' ? 'none' : score.pad === 'none' ? 'sine' : score.pad, bass: arr?.bass === 'none' ? 'none' : score.bass === 'none' ? 'none' : 'triangle', drums };
}

/** 테스트 전용: 샘플 폴더를 바꿔 '샘플을 읽지 못할 때' 기존 합성으로 넘어가는지 확인 */
export const _test = { setSampleDir(d) { DIR = d; index = null; bank.clear(); }, defaultDir: DIR };
