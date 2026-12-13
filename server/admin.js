// 관리자 페이지 (/admin) — 운영자 개인용
// - 권한: 서버 환경변수 ADMIN_USER_IDS에 적힌 '정식 계정'의 고유 ID만. 쿠키의 로그인 세션으로 매 요청 서버에서 확인
// - 권한이 없으면 페이지·스크립트·API 모두 '없는 주소'처럼 404 (관리자 페이지가 있다는 것도 드러내지 않음)
// - 보여 주는 것: 숫자 집계, 회원의 닉네임·가입일·최근 접속일·정지 여부뿐
//   일기·사진·영상·귓속말·AI 대화·신문 내용은 읽는 코드 자체가 없음
// - 발표용 시연 기능(/demo, ADMIN_KEY)과는 별개로 그대로 둠
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getDb, nowIso } from './db.js';
import { config } from './config.js';
import { sessionState, COOKIE, wrap, forgetTouch } from './auth.js';
import { kstDate, addDays } from './kst.js';
import { onlineCount, placeBreakdown, dropUserSockets } from './realtime.js';
import { usage as webUsage, usageHistory, tavilyAccount } from './websearch.js';
import { openrouterKeyInfo } from './ai.js';
import { eventsSince } from './ops.js';
import { noticeAdmin } from './notices.js';

const PAGE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'admin-page');
const FILES = { '/admin': ['index.html', 'text/html; charset=utf-8'], '/admin/admin.js': ['admin.js', 'text/javascript; charset=utf-8'], '/admin/admin.css': ['admin.css', 'text/css; charset=utf-8'] };

export const isAdminUser = (user) => !!user?.registered && config.adminUserIds.includes(user.id);

/** 세션의 사용자가 관리자인지 → 아니면 null */
async function adminOf(req) {
  const { user } = await sessionState(req.cookies?.[COOKIE]);
  return isAdminUser(user) ? user : null;
}

const noIndex = (res) => res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });

// ── 페이지 (HTML·JS·CSS) ──
export const adminPages = express.Router();
const setupPage = (user) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>관리자 설정</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 16px;color:#222}code{background:#f1f1f1;padding:2px 6px;border-radius:4px;font-size:15px;user-select:all}</style></head>
<body><h1>관리자 설정 전</h1><p>서버에 관리자 계정이 아직 정해지지 않았어요. 이 화면은 그때만, 정식 계정으로 로그인한 사람에게만 보여요.</p>
<p>내 계정의 고유 ID: <code>${user.id}</code></p><p>Render의 환경변수 <code>ADMIN_USER_IDS</code>에 이 값을 넣고 다시 배포하면 이 주소가 관리자 페이지가 돼요. 그 뒤로는 다른 사람에게 이 화면이 보이지 않아요.</p></body></html>`;
adminPages.get(Object.keys(FILES), wrap(async (req, res, next) => {
  const admin = await adminOf(req);
  if (!admin) {
    // 관리자가 아직 정해지지 않은 처음 한 번: 정식 계정에게 자기 ID만 알려 줌 (설정을 마치면 이 화면은 사라짐)
    if (req.path === '/admin' && !config.adminUserIds.length) {
      const { user } = await sessionState(req.cookies?.[COOKIE]);
      if (user?.registered) { noIndex(res); return res.type('html').send(setupPage(user)); }
    }
    return next(); // 없는 주소와 똑같이 404
  }
  const [file, type] = FILES[req.path];
  noIndex(res);
  res.type(type).send(fs.readFileSync(path.join(PAGE_DIR, file)));
}));

// ── API ──
export const adminApi = express.Router();
adminApi.use(wrap(async (req, res, next) => {
  const admin = await adminOf(req);
  if (!admin) return res.status(404).json({ error: 'not_found' });
  // 다른 사이트에서 몰래 보내는 요청 막기: 관리자 화면만 붙이는 머리글이 있어야 함
  if (req.get('x-haru-admin') !== '1') return res.status(400).json({ error: 'bad_request' });
  noIndex(res);
  req.admin = admin;
  next();
}));

const num = (v) => Number(v || 0);
const dayStartIso = (day) => new Date(Date.parse(`${day}T00:00:00+09:00`)).toISOString();

// 서비스 이용 현황
adminApi.get('/overview', wrap(async (req, res) => {
  const db = getDb();
  const today = kstDate();
  const users = await db.get(`SELECT
      SUM(CASE WHEN account_key IS NOT NULL THEN 1 ELSE 0 END) AS members,
      SUM(CASE WHEN account_key IS NULL THEN 1 ELSE 0 END) AS guests,
      SUM(CASE WHEN suspended_at IS NOT NULL THEN 1 ELSE 0 END) AS suspended,
      SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS today,
      SUM(CASE WHEN last_seen_at >= ? AND account_key IS NOT NULL THEN 1 ELSE 0 END) AS today_members,
      SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_today
    FROM users`, [dayStartIso(today), dayStartIso(today), dayStartIso(today)]);
  const diaries = await db.get('SELECT COUNT(*) AS n FROM diary_entries', []);
  const papers = await db.get("SELECT SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published, SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped FROM newspapers", []);
  res.json({
    at: nowIso(), today,
    users: { members: num(users.members), guests: num(users.guests), suspended: num(users.suspended), visitedToday: num(users.today), membersToday: num(users.today_members), newToday: num(users.new_today) },
    online: { total: onlineCount(), places: placeBreakdown() },
    diaries: num(diaries.n),
    newspapers: { published: num(papers.published), skipped: num(papers.skipped) },
  });
}));

// API·신문 관리
adminApi.get('/services', wrap(async (req, res) => {
  const db = getDb();
  const from = addDays(kstDate(), -29);
  const [web, history, tavily, openrouter, events] = await Promise.all([webUsage(), usageHistory(), tavilyAccount(), openrouterKeyInfo(), eventsSince(from)]);
  // 신문 발행 결과: 저장된 호(발행·보류) + 집계(만들다 실패해 다음에 다시 시도한 횟수)
  const papers = await db.all('SELECT status, image FROM newspapers', []);
  const published = papers.filter((p) => p.status === 'published');
  const hasImage = (s) => { try { const im = s ? JSON.parse(s) : null; return !!(im && !im.none && im.v >= 2); } catch { return false; } };
  const sum = (kind, code) => events.filter((e) => e.kind === kind && (!code || e.code === code)).reduce((a, e) => a + num(e.n), 0);
  const byKind = {};
  for (const e of events) { const k = `${e.kind}:${e.code}`; byKind[k] ||= { kind: e.kind, code: e.code, n: 0, last: null }; byKind[k].n += num(e.n); if (!byKind[k].last || e.last_at > byKind[k].last) byKind[k].last = e.last_at; }
  const errors = Object.values(byKind).filter((x) => !(x.kind === 'openrouter' && x.code === 'request') && !(x.kind === 'news' && ['published', 'skipped'].includes(x.code))).sort((a, b) => String(b.last).localeCompare(String(a.last)));
  // 최근 14일 하루별 오류 수
  const daily = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(kstDate(), -i);
    const day = events.filter((e) => e.day === d);
    daily.push({ day: d, ai: day.filter((e) => e.kind === 'openrouter' && e.code !== 'request').reduce((a, e) => a + num(e.n), 0), aiCalls: day.filter((e) => e.kind === 'openrouter' && e.code === 'request').reduce((a, e) => a + num(e.n), 0),
      web: day.filter((e) => e.kind === 'websearch').reduce((a, e) => a + num(e.n), 0), image: day.filter((e) => e.kind === 'image').reduce((a, e) => a + num(e.n), 0), news: day.filter((e) => e.kind === 'news' && ['retry', 'error'].includes(e.code)).reduce((a, e) => a + num(e.n), 0) });
  }
  res.json({
    tavily: { provider: web.provider, configured: web.configured, month: web.month, used: web.calls, limit: web.limit, remaining: Math.max(0, web.limit - web.calls), exhausted: web.exhausted, history, account: tavily },
    openrouter: { configured: !!config.openrouter.apiKey, model: config.openrouter.model, calls30d: sum('openrouter', 'request'), errors30d: sum('openrouter') - sum('openrouter', 'request'), key: openrouter },
    news: {
      published: published.length, skipped: papers.filter((p) => p.status === 'skipped').length,
      failed30d: sum('news', 'retry') + sum('news', 'error'), published30d: sum('news', 'published'), skipped30d: sum('news', 'skipped'),
      withImage: published.filter((p) => hasImage(p.image)).length, missingImage: published.filter((p) => !hasImage(p.image)).length,
    },
    errors, daily, since: from,
  });
}));

// 회원 관리: 닉네임 검색 (닉네임·종류·가입일·최근 접속일·정지 여부만)
adminApi.get('/users', wrap(async (req, res) => {
  const q = String(req.query.q ?? '').normalize('NFC').trim().slice(0, 40);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = q ? "WHERE LOWER(nickname) LIKE LOWER(?) ESCAPE '\\'" : '';
  const rows = await getDb().all(`SELECT id, nickname, account_key, created_at, registered_at, last_seen_at, suspended_at FROM users ${where} ORDER BY last_seen_at DESC LIMIT 50`, q ? [like] : []);
  const total = await getDb().get(`SELECT COUNT(*) AS n FROM users ${where}`, q ? [like] : []);
  res.json({ q, total: num(total.n), users: rows.map((r) => ({ id: r.id, nickname: r.nickname, registered: !!r.account_key, createdAt: r.created_at, registeredAt: r.registered_at || null, lastSeenAt: r.last_seen_at, suspendedAt: r.suspended_at || null, admin: config.adminUserIds.includes(r.id) })) });
}));

async function setSuspended(req, res, on) {
  const id = String(req.params.id).slice(0, 64);
  if (id === req.admin.id || config.adminUserIds.includes(id)) return res.status(400).json({ error: 'self', message: '관리자 계정은 정지할 수 없어요.' });
  const r = await getDb().run(`UPDATE users SET suspended_at = ${on ? '?' : 'NULL'} WHERE id = ?`, on ? [nowIso(), id] : [id]);
  if (!r.changes) return res.status(404).json({ error: 'not_found', message: '회원을 찾을 수 없어요.' });
  forgetTouch(id);
  const dropped = on ? dropUserSockets(id) : 0; // 지금 접속 중이면 바로 끊음 (세션·기록은 지우지 않아 해제하면 그대로 이어짐)
  console.log(`[admin] 회원 ${on ? '정지' : '정지 해제'}`);
  const u = await getDb().get('SELECT suspended_at FROM users WHERE id = ?', [id]);
  res.json({ ok: true, suspendedAt: u.suspended_at || null, disconnected: dropped });
}
adminApi.post('/users/:id/suspend', wrap((req, res) => setSuspended(req, res, true)));
adminApi.post('/users/:id/unsuspend', wrap((req, res) => setSuspended(req, res, false)));

// 공지사항 쓰기·고치기·지우기
adminApi.use(noticeAdmin);
