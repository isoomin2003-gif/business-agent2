// 낮과 밤: 서울의 날짜별 일출·일몰과 시민박명 (모든 접속자가 같은 풍경)
// 1) 한국천문연구원 '출몰시각 정보'(공공데이터포털, KASI_SERVICE_KEY 필요)에서 한국 시간 날짜별로 조회 → DB에 저장
// 2) 조회가 실패하면 저장해 둔 그 날짜의 값
// 3) 그것도 없으면 서울 좌표(37.5665, 126.9780)로 계산한 값 (일출·일몰 = 태양 고도 −0.833°, 시민박명 = −6°)
// 사용자 위치는 묻지 않음
import express from 'express';
import { getDb, nowIso } from './db.js';
import { now, kstDate } from './kst.js';

const SEOUL = { lat: 37.5665, lon: 126.978 };
const KASI_URL = () => process.env.KASI_API_URL || 'https://apis.data.go.kr/B090041/openapi/service/RiseSetInfoService/getAreaRiseSetInfo';
const RETRY_MS = 60 * 60 * 1000; // 계산값만 있는 날은 한 시간마다 다시 조회해 봄
const lastTry = new Map();
// 마지막 천문연 조회 결과 (키·주소는 담지 않음): 화면의 /api/sky 에서 확인용
const kasiStatus = { at: null, ok: null, error: null };

// ── 서울 좌표로 계산 (표준 일출 방정식) ──
const rad = Math.PI / 180;
/** dateKST('YYYY-MM-DD')에 태양 고도가 h0°가 되는 아침·저녁 시각(ms) */
function sunEvent(dateKST, h0) {
  const noonUtc = Date.parse(`${dateKST}T12:00:00+09:00`);
  const jd = noonUtc / 86400000 + 2440587.5;
  const n = Math.round(jd - 2451545.0 + 0.0008);
  const Jstar = n - SEOUL.lon / 360;
  const M = (357.5291 + 0.98560028 * Jstar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 180 + 102.9372) % 360;
  const Jtransit = 2451545 + Jstar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const sinD = Math.sin(L * rad) * Math.sin(23.4397 * rad), cosD = Math.cos(Math.asin(sinD));
  const cosW = (Math.sin(h0 * rad) - Math.sin(SEOUL.lat * rad) * sinD) / (Math.cos(SEOUL.lat * rad) * cosD);
  const w = Math.acos(Math.max(-1, Math.min(1, cosW))) / rad;
  const toMs = (J) => (J - 2440587.5) * 86400000;
  return { morning: toMs(Jtransit - w / 360), evening: toMs(Jtransit + w / 360) };
}
export function calcSun(dateKST) {
  const s = sunEvent(dateKST, -0.833), c = sunEvent(dateKST, -6);
  const iso = (ms) => new Date(Math.round(ms / 60000) * 60000).toISOString();
  return { date: dateKST, civilDawn: iso(c.morning), sunrise: iso(s.morning), sunset: iso(s.evening), civilDusk: iso(c.evening), source: 'calc' };
}

// ── 한국천문연구원 출몰시각 정보 ──
/** 'HHMM'(공백 포함 가능) + 날짜 → UTC ISO */
const hhmm = (dateKST, v) => {
  const t = String(v || '').replace(/\D/g, '');
  if (t.length < 4) return null;
  return new Date(Date.parse(`${dateKST}T${t.slice(0, 2)}:${t.slice(2, 4)}:00+09:00`)).toISOString();
};
const tag = (xml, name) => xml.match(new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`))?.[1];
export async function fetchKasi(dateKST) {
  const key = process.env.KASI_SERVICE_KEY;
  if (!key) return null;
  // 공공데이터포털 키는 '인코딩'(이미 % 포함) 또는 '디코딩' 두 가지로 받음 → 이미 인코딩됐으면 그대로
  const k = /%[0-9A-Fa-f]{2}/.test(key) ? key : encodeURIComponent(key);
  const url = `${KASI_URL()}?serviceKey=${k}&locdate=${dateKST.replace(/-/g, '')}&location=${encodeURIComponent('서울')}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const xml = await r.text();
  if (!r.ok) throw new Error(`KASI ${r.status}`);
  const code = tag(xml, 'resultCode');
  if (code && code !== '00') throw new Error(`KASI ${code} ${tag(xml, 'resultMsg') || ''}`);
  // 공공데이터포털 인증 오류는 다른 형식 (예: SERVICE_KEY_IS_NOT_REGISTERED_ERROR — 키 승인 후 반영까지 1~2시간 걸리기도 함)
  const auth = tag(xml, 'returnAuthMsg');
  if (auth && auth !== 'NORMAL_CODE' && auth !== 'NORMAL SERVICE.') throw new Error(`공공데이터포털 ${tag(xml, 'returnReasonCode') || ''} ${auth}`);
  const out = { date: dateKST, civilDawn: hhmm(dateKST, tag(xml, 'civilm')), sunrise: hhmm(dateKST, tag(xml, 'sunrise')), sunset: hhmm(dateKST, tag(xml, 'sunset')), civilDusk: hhmm(dateKST, tag(xml, 'civile')), source: 'kasi' };
  if (!out.civilDawn || !out.sunrise || !out.sunset || !out.civilDusk) throw new Error('KASI 응답에 출몰시각이 없어요');
  return out;
}

const fromRow = (r) => ({ date: r.date, civilDawn: r.civil_dawn, sunrise: r.sunrise, sunset: r.sunset, civilDusk: r.civil_dusk, source: r.source });
async function store(v) {
  await getDb().run(`INSERT INTO sun_times (date, civil_dawn, sunrise, sunset, civil_dusk, source, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (date) DO UPDATE SET civil_dawn = excluded.civil_dawn, sunrise = excluded.sunrise, sunset = excluded.sunset, civil_dusk = excluded.civil_dusk, source = excluded.source, fetched_at = excluded.fetched_at`,
  [v.date, v.civilDawn, v.sunrise, v.sunset, v.civilDusk, v.source, nowIso()]);
}
const pending = new Map();
/** 그 날짜(한국 시간)의 출몰시각: 저장된 천문연 값 → (없거나 계산값이면) 조회 → 실패하면 저장값 → 그것도 없으면 계산 */
export function sunTimes(dateKST) {
  if (!pending.has(dateKST)) pending.set(dateKST, (async () => {
    const row = await getDb().get('SELECT * FROM sun_times WHERE date = ?', [dateKST]);
    if (row?.source === 'kasi') return fromRow(row);
    const tried = lastTry.get(dateKST) || 0;
    if (process.env.KASI_SERVICE_KEY && Date.now() - tried > (row ? RETRY_MS : 0)) {
      lastTry.set(dateKST, Date.now());
      try {
        const v = await fetchKasi(dateKST);
        if (v) { Object.assign(kasiStatus, { at: new Date().toISOString(), ok: true, error: null }); await store(v); return v; }
      } catch (e) { Object.assign(kasiStatus, { at: new Date().toISOString(), ok: false, error: String(e.message).slice(0, 160) }); console.warn(`[sky] 출몰시각 조회 실패 (${dateKST}):`, e.message); }
    }
    if (row) return fromRow(row);
    const v = calcSun(dateKST);
    await store(v); // 계산값도 저장 (다음에 천문연 값으로 바꿈)
    return v;
  })().finally(() => pending.delete(dateKST)));
  return pending.get(dateKST);
}
/** 지금(서버 시각)이 서울의 밤인지: 저녁 시민박명이 끝난 뒤 ~ 아침 시민박명이 시작되기 전 (화면의 밤 그림과 같은 기준) */
export async function isNight(ms = now()) {
  const d = await sunTimes(kstDate(ms));
  return ms < Date.parse(d.civilDawn) || ms >= Date.parse(d.civilDusk);
}
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export const skyRouter = express.Router();
// 오늘·내일(한국 시간)의 출몰시각 + 서버 시각 — 화면은 서버 시각 기준으로 하늘을 바꿈
skyRouter.get('/sky', async (req, res, next) => {
  try {
    const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : kstDate(now());
    const [t, m] = await Promise.all([sunTimes(today), sunTimes(addDays(today, 1))]);
    res.json({ today: t, tomorrow: m, serverNow: now(), kasi: { configured: !!process.env.KASI_SERVICE_KEY, ...kasiStatus } });
  } catch (e) { next(e); }
});
/** 서버가 켜질 때와 6시간마다 오늘·내일 값을 미리 준비 */
export function startSkyPrefetch() {
  const run = () => { const d = kstDate(now()); sunTimes(d).catch(() => {}); sunTimes(addDays(d, 1)).catch(() => {}); };
  run();
  setInterval(run, 6 * 3600 * 1000).unref?.();
}
