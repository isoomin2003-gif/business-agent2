// 운영 집계: 외부 API 오류·신문 발행 결과를 (한국 날짜, 종류, 코드)별 횟수로만 셈
// - 사용자 ID·닉네임·검색어·대화·기사 내용은 저장하지 않음 (관리자 페이지 '오류 현황'용)
// - 집계 실패가 서비스 동작을 막지 않도록 조용히 넘어감
import { getDb, nowIso } from './db.js';
import { kstDate } from './kst.js';

const clean = (s) => String(s ?? '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 40) || 'unknown';

export function noteEvent(kind, code) {
  const day = kstDate(), k = clean(kind), c = clean(code), t = nowIso();
  (async () => {
    const db = getDb();
    const r = await db.run('UPDATE ops_events SET n = n + 1, last_at = ? WHERE day = ? AND kind = ? AND code = ?', [t, day, k, c]);
    if (r.changes) return;
    const ins = await db.run('INSERT INTO ops_events (day, kind, code, n, last_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT DO NOTHING', [day, k, c, t]);
    if (!ins.changes) await db.run('UPDATE ops_events SET n = n + 1, last_at = ? WHERE day = ? AND kind = ? AND code = ?', [t, day, k, c]);
  })().catch(() => {});
}

/** from(포함)~ 날짜의 집계 [{ day, kind, code, n, last_at }] */
export async function eventsSince(fromDay) {
  return getDb().all('SELECT day, kind, code, n, last_at FROM ops_events WHERE day >= ? ORDER BY day DESC, kind, code', [fromDay]);
}
