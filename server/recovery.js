// 비밀번호 복구 — 이 앱은 닉네임 + 비밀번호로 로그인하고, 가입 때 이메일을 받지 않았음(외부 인증 서비스도 쓰지 않음)
// 그래서: 로그인한 정식 계정이 지금 비밀번호를 확인한 뒤 '복구 이메일'을 등록·인증 → 그 주소로만 재설정 메일을 보냄
// - 닉네임만으로 비밀번호를 바꾸는 길은 없음. 인증된 복구 이메일이 없는 계정은 (로그아웃했다면) 복구할 수 없음
// - 링크의 토큰은 원문을 저장하지 않고 해시만. 인증 링크 24시간, 재설정 링크 30분, 한 번 쓰면 끝(같은 계정의 다른 재설정 링크도 무효)
// - 메일 요청은 주소마다·IP마다 횟수 제한. 계정이 있는지는 응답으로 알 수 없게 늘 같은 안내
// - 메일 발송: BREVO_API_KEY가 있으면 Brevo, 없고 RESEND_API_KEY가 있으면 Resend (둘 다 HTTPS API). 보내는 주소는 MAIL_FROM
//   둘 다 없으면 보내지 않고 서버 기록에 경고 (테스트에서는 메모리 보관함)
import crypto from 'node:crypto';
import express from 'express';
import { getDb, nowIso } from './db.js';
import { requireUser, wrap, verifyPassword, hashPassword, checkPassword, hashToken, COOKIE } from './auth.js';
import { dropSessionHash } from './realtime.js';
import { config } from './config.js';
import { now } from './kst.js';

const VERIFY_MIN = 24 * 60, RESET_MIN = 30;
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
export const normEmail = (e) => String(e || '').trim().toLowerCase();
const mask = (e) => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, d) => `${a}${'*'.repeat(Math.min(6, Math.max(1, b.length)))}${d}`);
const siteUrl = (req) => (config.publicUrl || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
const GENERIC = '입력한 주소로 가입한 계정이 있으면 재설정 메일을 보내드려요.';

// ── 메일 ──
export const outbox = []; // 테스트용 (ALLOW_TEST_CLOCK=1일 때만 읽을 수 있음)
/** 지금 쓰는 메일 서비스: 'brevo' | 'resend' | null (보내는 주소 MAIL_FROM도 있어야 함) */
const mailProvider = () => (!process.env.MAIL_FROM ? null : process.env.BREVO_API_KEY ? 'brevo' : process.env.RESEND_API_KEY ? 'resend' : null);
const mailReady = () => !!mailProvider();
/** 'Name <a@b.c>' 또는 'a@b.c' → { name, email } */
function parseFrom(v) {
  const m = String(v || '').trim().match(/^(.*?)\s*<([^>]+)>$/);
  return m ? { name: m[1].replace(/^["']|["']$/g, '').trim() || undefined, email: m[2].trim() } : { email: String(v || '').trim() };
}
async function postJson(url, headers, payload) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { r, body: await r.json().catch(() => ({})) };
}
/** 메일 한 통 → { ok, status, id, error, provider } (메일 서비스가 돌려준 결과. 실패하면 서버 기록에 이유) */
async function sendMail(to, subject, text) {
  if (process.env.ALLOW_TEST_CLOCK === '1' || process.env.MAIL_OUTBOX === '1') { outbox.push({ to, subject, text, at: Date.now() }); return { ok: true, status: 0, id: 'outbox' }; }
  const provider = mailProvider();
  if (!provider) { console.warn('[mail] BREVO_API_KEY(또는 RESEND_API_KEY)와 MAIL_FROM이 없어 메일을 보내지 않았어요:', subject); return { ok: false, status: 0, error: 'not_configured' }; }
  try {
    let out;
    if (provider === 'brevo') {
      // Brevo 거래용 메일 API: 보내는 주소는 Brevo에서 인증한 발신자(도메인 없이 Gmail 같은 주소 하나도 가능)
      const { r, body } = await postJson(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', { 'api-key': process.env.BREVO_API_KEY },
        { sender: parseFrom(process.env.MAIL_FROM), to: [{ email: to }], subject, textContent: text });
      out = { ok: r.ok, status: r.status, id: body?.messageId || null, error: r.ok ? null : `${body?.code || ''} ${body?.message || ''}`.trim() };
    } else {
      const { r, body } = await postJson('https://api.resend.com/emails', { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
        { from: process.env.MAIL_FROM, to: [to], subject, text });
      out = { ok: r.ok, status: r.status, id: body?.id || null, error: r.ok ? null : `${body?.name || ''} ${body?.message || ''}`.trim() };
    }
    if (!out.ok) console.warn(`[mail] ${provider} send failed`, out.status, out.error);
    return { ...out, provider };
  } catch (e) { console.warn(`[mail] ${provider} send failed`, e.message); return { ok: false, status: 0, error: e.message, provider }; }
}

// ── 토큰 ──
async function issueToken(userId, purpose, email, minutes) {
  const token = crypto.randomBytes(32).toString('base64url');
  const t = now();
  await getDb().run('INSERT INTO email_tokens (token_hash, user_id, purpose, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [hashToken(token), userId, purpose, email, new Date(t).toISOString(), new Date(t + minutes * 60000).toISOString()]);
  return token;
}
/** 유효한(만료 전·안 쓴) 토큰 행 */
async function tokenRow(token, purpose) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const r = await getDb().get('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ?', [hashToken(token), purpose]);
  if (!r || r.used_at || Date.parse(r.expires_at) <= now()) return null;
  return r;
}

// ── 횟수 제한 ──
// 주소(계정)마다: 같은 종류 메일은 1분에 1통, 1시간에 3통까지 (DB 기록으로 — 서버가 다시 켜져도 유지)
async function tooSoon(userId, purpose) {
  const t = now();
  const rows = await getDb().all('SELECT created_at FROM email_tokens WHERE user_id = ? AND purpose = ? AND created_at > ?', [userId, purpose, new Date(t - 3600000).toISOString()]);
  return rows.length >= 3 || rows.some((r) => t - Date.parse(r.created_at) < 60000);
}
// IP마다: 15분에 10번 (재설정 요청·인증 메일 요청)
const ipHits = new Map();
function ipLimited(req) {
  const ip = req.ip || 'x', t = Date.now();
  const hits = (ipHits.get(ip) || []).filter((x) => t - x < 15 * 60000);
  hits.push(t); ipHits.set(ip, hits);
  if (ipHits.size > 5000) for (const [k, v] of ipHits) if (!v.some((x) => t - x < 15 * 60000)) ipHits.delete(k);
  return hits.length > 10;
}

export const recoveryRouter = express.Router();
recoveryRouter.use('/account', express.json());

// 내 복구 이메일 상태 (로그인한 사람만)
recoveryRouter.get('/account/email', requireUser, wrap(async (req, res) => {
  const u = await getDb().get('SELECT account_key, recovery_email, email_verified_at FROM users WHERE id = ?', [req.user.id]);
  const pending = await getDb().get("SELECT email, expires_at FROM email_tokens WHERE user_id = ? AND purpose = 'verify' AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC", [req.user.id, new Date(now()).toISOString()]);
  res.json({ registered: !!u?.account_key, email: u?.recovery_email || null, verifiedAt: u?.email_verified_at || null, pending: pending ? mask(pending.email) : null, mailReady: mailReady() });
}));

// 복구 이메일 등록·변경: 지금 비밀번호 확인 → 인증 메일 (링크를 눌러야 등록됨)
recoveryRouter.post('/account/email', requireUser, wrap(async (req, res) => {
  const email = normEmail(req.body?.email);
  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: '이메일 주소를 다시 확인해 주세요.' });
  const u = await getDb().get('SELECT account_key, password_hash, nickname FROM users WHERE id = ?', [req.user.id]);
  if (!u?.account_key) return res.status(400).json({ message: '정식 계정(닉네임 + 비밀번호)을 만든 뒤 복구 이메일을 등록할 수 있어요.' });
  if (!(await verifyPassword(String(req.body?.password || ''), u.password_hash))) return res.status(403).json({ message: '지금 비밀번호가 맞지 않아요.' });
  if (ipLimited(req) || (await tooSoon(req.user.id, 'verify'))) return res.status(429).json({ message: '인증 메일을 방금 보냈어요. 잠시 후 다시 요청해 주세요.' });
  const other = await getDb().get('SELECT id FROM users WHERE recovery_email = ? AND id <> ?', [email, req.user.id]);
  if (other) return res.status(409).json({ message: '이미 다른 계정에 등록된 주소예요. 다른 주소를 써 주세요.' });
  const token = await issueToken(req.user.id, 'verify', email, VERIFY_MIN);
  const link = `${siteUrl(req)}/?verify=${token}`;
  const sent = await sendMail(email, '[하루 한 장] 복구 이메일 인증', `${u.nickname} 님, 하루 한 장 계정의 복구 이메일로 이 주소를 등록하려면 아래 링크를 눌러 주세요. 링크는 24시간 동안 한 번만 쓸 수 있어요.\n\n${link}\n\n직접 요청하지 않았다면 이 메일은 무시해 주세요.`);
  res.json({ ok: true, pending: mask(email), sent: sent.ok });
}));

// 인증 링크 (로그인하지 않은 브라우저에서 열어도 됨)
recoveryRouter.post('/account/email/verify', wrap(async (req, res) => {
  const r = await tokenRow(req.body?.token, 'verify');
  if (!r) return res.status(400).json({ message: '인증 링크가 만료되었거나 이미 사용되었어요. 내 방 → 홈의 계정 설정에서 다시 요청해 주세요.' });
  const other = await getDb().get('SELECT id FROM users WHERE recovery_email = ? AND id <> ?', [r.email, r.user_id]);
  if (other) return res.status(409).json({ message: '이미 다른 계정에 등록된 주소예요.' });
  await getDb().tx(async (t) => {
    const u = await t.run('UPDATE email_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL', [nowIso(), r.token_hash]);
    if (!u.changes) throw Object.assign(new Error('used'), { status: 400 });
    await t.run('UPDATE users SET recovery_email = ?, email_verified_at = ? WHERE id = ?', [r.email, nowIso(), r.user_id]);
  });
  res.json({ ok: true, email: mask(r.email) });
}));

// 비밀번호를 잊었을 때: 인증된 복구 이메일로만 재설정 링크. 계정이 있든 없든 같은 안내
recoveryRouter.post('/account/password/forgot', wrap(async (req, res) => {
  const email = normEmail(req.body?.email);
  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: '이메일 주소를 다시 확인해 주세요.' });
  if (ipLimited(req)) return res.status(429).json({ message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' });
  const u = await getDb().get('SELECT id, nickname FROM users WHERE recovery_email = ? AND email_verified_at IS NOT NULL AND account_key IS NOT NULL', [email]);
  if (u && !(await tooSoon(u.id, 'reset'))) {
    const token = await issueToken(u.id, 'reset', email, RESET_MIN);
    const link = `${siteUrl(req)}/?reset=${token}`;
    await sendMail(email, '[하루 한 장] 비밀번호 재설정', `${u.nickname} 님, 아래 링크에서 새 비밀번호를 정할 수 있어요. 링크는 30분 동안 한 번만 쓸 수 있어요.\n\n${link}\n\n직접 요청하지 않았다면 이 메일은 무시해 주세요. 비밀번호는 바뀌지 않아요.`);
  }
  res.json({ ok: true, message: GENERIC });
}));

// 재설정 링크 확인 (새 비밀번호 화면을 열기 전에): 유효하면 닉네임만
recoveryRouter.get('/account/password/reset', wrap(async (req, res) => {
  const r = await tokenRow(String(req.query.token || ''), 'reset');
  if (!r) return res.status(400).json({ message: '재설정 링크가 만료되었거나 이미 사용되었어요. 비밀번호 재설정을 다시 요청해 주세요.' });
  const u = await getDb().get('SELECT nickname FROM users WHERE id = ?', [r.user_id]);
  res.json({ ok: true, nickname: u?.nickname || '' });
}));

// 새 비밀번호 저장: 링크는 한 번만, 같은 계정의 다른 재설정 링크와 모든 로그인 세션도 끝냄 → 새 비밀번호로 다시 로그인
recoveryRouter.post('/account/password/reset', wrap(async (req, res) => {
  const err = checkPassword(req.body?.password, req.body?.passwordConfirm);
  if (err) return res.status(400).json({ message: err });
  const r = await tokenRow(req.body?.token, 'reset');
  if (!r) return res.status(400).json({ message: '재설정 링크가 만료되었거나 이미 사용되었어요. 비밀번호 재설정을 다시 요청해 주세요.' });
  const hash = await hashPassword(req.body.password);
  const sessions = await getDb().all('SELECT token_hash FROM sessions WHERE user_id = ?', [r.user_id]);
  try {
    await getDb().tx(async (t) => {
      const u = await t.run('UPDATE email_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL', [nowIso(), r.token_hash]);
      if (!u.changes) throw Object.assign(new Error('used'), { code: 'used' });
      await t.run("UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'reset' AND used_at IS NULL", [nowIso(), r.user_id]);
      await t.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, r.user_id]);
      await t.run('DELETE FROM sessions WHERE user_id = ?', [r.user_id]);
    });
  } catch (e) {
    if (e.code === 'used') return res.status(400).json({ message: '재설정 링크가 이미 사용되었어요.' });
    throw e;
  }
  for (const s of sessions) dropSessionHash(s.token_hash);
  const u = await getDb().get('SELECT nickname FROM users WHERE id = ?', [r.user_id]);
  if (req.cookies?.[COOKIE] && sessions.some((s) => s.token_hash === hashToken(req.cookies[COOKIE]))) res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true, nickname: u?.nickname || '' });
}));

// 테스트용 메일 보관함 (ALLOW_TEST_CLOCK=1일 때만)
if (process.env.ALLOW_TEST_CLOCK === '1') {
  recoveryRouter.get('/test/outbox', (req, res) => res.json({ mails: outbox }));
}
