// '오늘의 단어로 작곡하기' — AI(OpenRouter)가 사용자의 문장으로 새 악보를 쓰고, 서버가 그 악보를 소리로 합성
//
//  1) 사용자의 문장만 AI에게 보냄 (닉네임·계정·일기 정보는 보내지 않음)
//  2) AI는 조성·빠르기·악기·반주 형태·화음·멜로디를 JSON 악보로 씀. 특정 곡을 따라 해 달라는 요청은 거절
//  3) 서버가 악보를 검사·정리하고 30초~1분 길이로 편곡해 실제 악기 녹음 샘플로 연주(server/instruments.js, FluidR3_GM · MIT)
//     → 샘플 연주가 실패하면 기존 파형 합성(server/synth.js)으로 대신 만듦. 기존 곡이나 녹음된 곡을 가져다 쓰지 않음
//  4) 완성된 곡은 바로 저장소(음원)와 compositions 표(곡 정보)에 사용자별로 저장 → '내가 만든 노래'에서 다시 듣기·신청
//     음원은 만든 사람만 열 수 있고, 라디오에 신청한 곡만 모두가 들을 수 있음
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import { normalizeScore, render, toWav, SAMPLE_RATE, LEADS, SCALES } from './synth.js';
import { normalizeArrangement, renderNatural, legacyScore, INSTRUMENT_KO, LEAD_INSTRUMENTS, HARMONY_INSTRUMENTS, PATTERNS, BASS_INSTRUMENTS, DRUM_STYLES } from './instruments.js';

import { getDb, nowIso } from './db.js';
import { getStorage } from './storage.js';

const TMP_DIR = path.join(os.tmpdir(), 'haru-compose');

const LEAD_KO = { square: '사각파', pulse: '얇은 사각파', triangle: '삼각파', sine: '사인파', musicbox: '오르골', pluck: '뜯는 현', ...INSTRUMENT_KO };
// 실제 악기 연주를 끄고 기존 파형 합성만 쓰려면 COMPOSE_ENGINE=legacy (재배포 없이 환경변수로 되돌리기)
const ENGINE = process.env.COMPOSE_ENGINE === 'legacy' ? 'legacy' : 'natural';
const SCALE_KO = { major: '장조', minor: '단조', dorian: '도리안', pentatonic: '5음 장음계', minor_pentatonic: '5음 단음계' };

// 특정 곡을 그대로 따라 해 달라는 요청 (AI 판단 전에 먼저 거름)
const COPY_RE = /(멜로디|노래|곡|반주|음악|부분|후렴|전주)\s*(를|을)?\s*(똑같이|그대로|비슷하게\s*베|따라|베껴|카피|복사)|(똑같이|그대로|베껴|카피)\s*(만들|작곡|불러|연주|해)|커버\s*해|cover|copy|remake|리메이크/i;
export const REFUSE_MESSAGE = '특정 곡의 멜로디를 따라 만들 수는 없어요. 대신 원하는 분위기나 악기를 적어 주세요. 예) 비 오는 오후의 느린 오르골';

export const PROMPT = `너는 '하루 한 장' 옥상 라디오의 AI 작곡가야. 사용자의 짧은 문장(또는 단어 몇 개)에서 떠오르는 분위기로, 세상에 없던 새 연주곡의 악보를 JSON으로 써.
연주는 실제 악기 녹음(피아노·기타·현악기·오르골 등)으로 하니, 문장의 장면이 실제 악기 편성으로 들리도록 악기와 반주를 골라.
- 가사·노래는 없어. 악보만 써.
- 사용자가 특정 곡·가수·작품의 멜로디를 따라 하거나 비슷하게 만들어 달라고 하면 {"refuse": true} 만 답해. 분위기·장면·악기만 적은 요청은 작곡해.
- 이미 있는 유명한 곡의 멜로디를 쓰지 말고 새로 지어.
- 형식 (다른 설명 없이 JSON 하나만):
{"title":"한국어 곡 제목(12자 이내)","mood":"어떤 분위기·악기로 만들었는지 한국어 한 줄(30자 이내)","bpm":60~140,"key":"C|C#|D|Eb|E|F|F#|G|Ab|A|Bb|B","scale":"major|minor|dorian|pentatonic|minor_pentatonic",
 "lead":"${LEAD_INSTRUMENTS.join('|')}","harmony":"${HARMONY_INSTRUMENTS.join('|')}","pattern":"${PATTERNS.join('|')}","bass":"${BASS_INSTRUMENTS.join('|')}","pad":"strings|none","drums":"${DRUM_STYLES.join('|')}","swing":0~1,"energy":1~5,
 "sections":{"A":{"chords":[4개],"melody":[[음,길이],...]},"B":{"chords":[4개],"melody":[[음,길이],...]}},"form":["A","A","B","A"]}
- 악기: piano 피아노, epiano 전자 피아노(로파이·재즈), musicbox 오르골, glock 글로켄슈필, bells 종소리, nylon 클래식 기타, steel 어쿠스틱 기타, harp 하프, flute 플루트, strings 현악기, cello 첼로, bass 콘트라베이스.
- lead는 멜로디 악기, harmony는 화음 반주 악기, pad는 뒤에 길게 까는 현악기, bass는 낮은 음 악기.
- pattern(반주 형태): sustain 길게 누르는 화음, arpeggio 화음을 한 음씩 펼침, broken 잘게 나눈 화음, strum 기타를 긁는 리듬, pulse 4분음표로 짚는 화음, offbeat 로파이처럼 엇박 화음.
- drums: none 없음, brush 브러시로 살살, soft 작은 셰이커·림, beat 경쾌한 드럼, lofi 느슨한 로파이 비트, jingle 탬버린·방울(축제·겨울).
- swing: 0이면 곧게, 0.4~0.7이면 통통 튀는 느낌(로파이·재즈·산책). energy: 1 아주 여림 ~ 5 힘참.
- 문장의 분위기마다 악기·빠르기·조성·반주·리듬을 다르게 골라. 같은 편성을 반복하지 말고 문장에 담긴 장면·시간·날씨·감정을 반영해.
  참고 예시(그대로 쓰지 말고 문장에 맞게 응용): 비 오는 밤→느린 피아노와 부드러운 현악기 / 신나는 아침→경쾌한 어쿠스틱 기타와 밝은 피아노 / 잠들기 전→느린 오르골과 따뜻한 피아노 / 여름 산책→가벼운 기타와 산뜻한 리듬 / 새벽 옥상→몽환적인 전자 피아노와 잔잔한 로파이 / 크리스마스→종소리와 따뜻한 현악기.
- chords: 마디마다 음계의 몇 번째 음 위의 화음인지 1~7 (예: [1,5,6,4]). A와 B의 화음 진행을 다르게.
- melody: [음, 길이] 목록. 음은 음계의 몇 번째 음(1=으뜸음, 8=한 옥타브 위 으뜸음, 최대 15), 0은 쉼표. 길이는 16분음표 개수(1~16, 4=4분음표). 한 구간(A 또는 B)의 길이 합은 정확히 64(4마디).
- A와 B는 서로 다른 멜로디로, 같은 동기를 조금씩 바꿔 반복하면 노래처럼 들려. 숨 쉬듯 쉼표와 긴 음을 섞고, 음을 너무 잘게 쪼개지 말고(구간마다 10~24개 음), 마디 끝은 화음에 맞는 음으로.
- 빠르기: 잔잔함·밤·잠 → 60~80, 보통 → 84~104, 신남·아침·축제 → 108~132.`;

const brief = (text) => String(text || '').replace(/\s+/g, ' ').trim();

async function askScore(text) {
  if (!config.openrouter.apiKey) return { ok: false, status: 'no_key' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(config.openrouter.timeoutMs, 45000));
  try {
    const res = await fetch(`${config.openrouter.baseUrl}/chat/completions`, {
      method: 'POST', signal: ctrl.signal,
      headers: { Authorization: `Bearer ${config.openrouter.apiKey}`, 'Content-Type': 'application/json', ...(config.publicUrl ? { 'HTTP-Referer': config.publicUrl } : {}), 'X-Title': 'Haru Hanjang Compose' },
      body: JSON.stringify({ model: config.openrouter.model, temperature: 0.9, max_tokens: 2500, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: text }] }),
    });
    if (!res.ok) { console.warn(`[compose] OpenRouter HTTP ${res.status}`); return { ok: false, status: 'api_error' }; }
    const content = String((await res.json())?.choices?.[0]?.message?.content || '');
    try { return { ok: true, json: JSON.parse(content.match(/\{[\s\S]*\}/)?.[0] || '') }; } catch { return { ok: false, status: 'bad_score' }; }
  } catch (e) {
    console.warn(`[compose] OpenRouter error: ${e.message}`);
    return { ok: false, status: 'api_error' };
  } finally { clearTimeout(timer); }
}

/** AI를 부르기 전에 바로 걸러낼 수 있는 요청 (작곡 횟수에 넣지 않음) */
export function precheck(rawText) {
  const text = brief(rawText);
  if (!text) return { status: 'bad_text', message: '문장이나 단어를 적어 주세요.' };
  if ([...text].length > 60) return { status: 'bad_text', message: '60자 이내로 적어 주세요.' };
  if (COPY_RE.test(text)) return { status: 'refused', message: REFUSE_MESSAGE };
  return null;
}

/**
 * 문장 → 새 곡. 완성되면 바로 '내가 만든 노래'에 저장.
 * { status: 'ok', song } | { status: 'refused'|'no_key'|'api_error'|'bad_score'|'bad_text'|'storage_error', message? }
 */
export async function compose(rawText, ownerId) {
  const pre = precheck(rawText);
  if (pre) return pre;
  const text = brief(rawText);
  // AI가 형식에 맞지 않는 악보를 쓰면 한 번 더 요청
  let score = null, last = null;
  for (let i = 0; i < 2 && !score; i++) {
    last = await askScore(text);
    if (!last.ok) { if (last.status !== 'bad_score') break; continue; }
    if (last.json?.refuse) return { status: 'refused', message: REFUSE_MESSAGE };
    try { score = normalizeScore(last.json); } catch { last = { ok: false, status: 'bad_score' }; }
  }
  if (!score) return { status: last?.status || 'api_error' };
  const { samples, lead } = synthesize(score, last.json);
  const id = crypto.randomBytes(9).toString('base64url');
  const key = `compositions/${ownerId}/${id}.wav`;
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, `${id}.wav`);
  try {
    await fs.promises.writeFile(file, toWav(samples));
    await getStorage().put(key, file, 'audio/wav');
  } catch (e) {
    console.error('[compose] storage failed', e.message);
    return { status: 'storage_error' };
  } finally { fs.rm(file, { force: true }, () => {}); }
  const row = {
    id, user_id: ownerId, prompt: text, title: score.title || null, mood: score.mood || null, bpm: score.bpm, music_key: score.key, scale: score.scale, lead,
    duration_ms: Math.round((samples.length / SAMPLE_RATE) * 1000), storage_key: key, created_at: nowIso(),
  };
  await getDb().run(`INSERT INTO compositions (id, user_id, prompt, title, mood, bpm, music_key, scale, lead, duration_ms, storage_key, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, Object.values(row));
  return { status: 'ok', song: publicSong(row) };
}

/** 악보 → 소리. 실제 악기 샘플로 연주하고, 실패하면(샘플 파일 문제 등) 기존 파형 합성으로 */
export function synthesize(score, raw, engine = ENGINE) {
  const arr = normalizeArrangement(raw, score);
  if (engine !== 'legacy') {
    try {
      const samples = renderNatural(score, arr);
      if (samples.length && samples.every((v) => Number.isFinite(v))) return { samples, lead: arr.lead, engine: 'natural', arr };
      console.warn('[compose] natural render produced invalid samples, falling back');
    } catch (e) { console.warn('[compose] natural render failed, falling back:', e.message); }
  }
  const legacy = legacyScore(score, engine === 'legacy' && !raw?.lead ? null : arr);
  return { samples: render(legacy), lead: legacy.lead, engine: 'legacy', arr };
}

/** 화면용 곡 정보 (만든 사람에게만 보내므로 입력한 문장 포함). 제목이 없으면 문장을 제목처럼 */
export function publicSong(r) {
  return {
    id: `ai:${r.id}`, title: r.title || r.prompt, prompt: r.prompt, mood: r.mood || '', durationSec: Math.round(Number(r.duration_ms) / 100) / 10,
    bpm: Number(r.bpm), key: `${r.music_key} ${SCALE_KO[r.scale] || ''}`.trim(), lead: LEAD_KO[r.lead] || '', createdAt: r.created_at,
    previewUrl: `/api/compose/${r.id}/audio`,
  };
}

/** 내가 만든 노래 (최신순) */
export async function mySongs(ownerId, limit = 100) {
  const rows = await getDb().all('SELECT * FROM compositions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', [ownerId, limit]);
  return rows.map(publicSong);
}

/** 만든 사람만 접근 가능 */
export async function getSong(id, ownerId) {
  const r = await getDb().get('SELECT * FROM compositions WHERE id = ?', [String(id).replace(/^ai:/, '')]);
  return r && r.user_id === ownerId ? r : null;
}
/** 라디오에 등록된 AI 작곡곡의 음원 위치 (누구나 들을 수 있는 곡에만 씀) */
export async function songStorageKey(id) {
  const bare = String(id).replace(/^ai:/, '');
  const row = await getDb().get('SELECT storage_key FROM compositions WHERE id = ?', [bare]);
  // '내가 만든 노래' 이전(2026-11-25 전)에 신청된 곡은 음원이 radio/ai-<id>.wav 에 있음
  return row?.storage_key || `radio/ai-${bare}.wav`;
}

/** 라디오 목록에 등록할 곡 정보 (입력한 문장은 공개하지 않음) */
export function songTrack(r) {
  return {
    id: `ai:${r.id}`, kind: 'generated', source: 'haru-ai', title: r.title || '이름 없는 곡', artist: 'AI 작곡',
    audioUrl: `/api/radio/audio/ai:${r.id}`, sourceUrl: '', license: 'generated', licenseVersion: '', licenseUrl: '',
    attribution: `${r.mood ? `${r.mood} · ` : ''}${r.bpm} BPM · ${r.music_key} ${SCALE_KO[r.scale]} · ${LEAD_KO[r.lead]}`,
    durationMs: Number(r.duration_ms), genres: [], tags: [r.lead, r.scale],
  };
}
export const _test = { LEADS, SCALES };
