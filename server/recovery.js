// 비밀번호 복구 코드 — 이메일 없이, 계정마다 하나뿐인 복구 코드로 비밀번호를 다시 정함
//
//  - 발급: 정식 계정을 만들 때 자동으로. 기존 회원은 계정 설정에서 지금 비밀번호를 확인한 뒤 발급·재발급
//  - 형식: XXXX-XXXX-XXXX-XXXX-XXXX (헷갈리는 글자 0·O·1·I·L·U를 뺀 32자, 20자리 = 100비트 — 추측 불가)
//  - 저장: 원문은 저장하지 않고 scrypt 해시만 (비밀번호와 같은 방식, 계정마다 다른 소금). 원문은 발급한 그 순간 한 번만 보여 줌
//  - 비밀번호를 잊었을 때: 닉네임 + 복구 코드 → 본인 확인(10분짜리 일회용 확인 표) → 새 비밀번호 두 번
//    → 비밀번호 변경, 쓴 복구 코드는 바로 무효·새 코드 발급, 모든 기기의 로그인 세션 만료 → 새 비밀번호로 다시 로그인
//  - 닉네임만으로는 바꿀 수 없음. 닉네임이 없거나 코드가 틀리거나 코드가 없는 계정이어도 같은 안내(계정이 있는지 알 수 없게)
//  - 반복 시도 제한: 15분 동안 같은 닉네임으로 5번, 같은 IP에서 20번 틀리면 잠시 막음
import crypto from 'node:crypto';
import express from 'express';
import { getDb, nowIso } from './db.js';
import { requireUser, wrap, verifyPassword, hashPassword, checkPassword, hashToken, accountKey, COOKIE } from './auth.js';
import { dropSessionHash } from './realtime.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // 헷갈리는 0·O·1·I·L·U 제외 (30자 × 20자리 ≈ 98비트)

/** 새 복구 코드 원문 (20자리, 4자리씩 하이픈) */
export function newRecoveryCode() {
  const chars = Array.from({ length: 20 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]);
  return chars.join('').match(/.{4}/g).join('-');
}
/** 입력한 코드 정리: 공백·하이픈 무시, 소문자 → 대문자 */
export const normCode = (c) => String(c ?? '').toUpperCase().replace(/[\s-]/g, '').slice(0, 40);

async function setNewCode(t, userId) {
  const code = newRecoveryCode();
  await t.run('UPDATE users SET recovery_code_hash = ?, recovery_code_at = ? WHERE id = ?', [await hashPassword(normCode(code)), nowIso(), userId]);
  return code;
}
/** 정식 계정 하나에 새 복구 코드 발급 (이전 코드는 바로 무효). 원문을 돌려줌 — 저장하지 않음 */
export async function issueRecoveryCode(userId) { return setNewCode(getDb(), userId); }

// ── 반복 시도 제한 (틀린 횟수) ──
const fails = new Map();
const recent = (k) => (fails.get(k) || []).filter((t) => Date.now() - t < 15 * 60_000);
const limited = (keys) => keys.some((k) => recent(k).length >= (k.startsWith('ip:') ? 20 : 5)); // 닉네임(계정)마다 5번, IP마다 20번
const fail = (keys) => { for (const k of keys) fails.set(k, [...recent(k), Date.now()]); if (fails.size > 5000) for (const [k] of fails) if (!recent(k).length) fails.delete(k); };

// ── 본인 확인 표: 복구 코드를 확인한 뒤 10분 동안 한 번만 새 비밀번호를 정할 수 있음 (원문은 저장하지 않음) ──
const tickets = new Map(); // hash → { userId, codeHash, exp }
const TICKET_MS = 10 * 60_000;
let dummy = null;

export const recoveryRouter = express.Router();
recoveryRouter.use('/account', express.json());

// 내 보안 상태 (정식 계정): 복구 코드가 있는지, 언제 발급했는지
recoveryRouter.get('/account/security', requireUser, wrap(async (req, res) => {
  const u = await getDb().get('SELECT account_key, recovery_code_hash, recovery_code_at FROM users WHERE id = ?', [req.user.id]);
  res.json({ registered: !!u?.account_key, hasRecoveryCode: !!u?.recovery_code_hash, recoveryCodeAt: u?.recovery_code_at || null });
}));

// 복구 코드 발급·재발급: 지금 비밀번호 확인 → 새 코드(이전 코드는 무효)
recoveryRouter.post('/account/recovery-code', requireUser, wrap(async (req, res) => {
  const u = await getDb().get('SELECT account_key, password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!u?.account_key) return res.status(400).json({ error: 'guest', message: '정식 계정을 만든 뒤 복구 코드를 받을 수 있어요.' });
  const keys = [`pw:${req.user.id}`];
  if (limited(keys)) return res.status(429).json({ error: 'rate', message: '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
  if (!(await verifyPassword(String(req.body?.password ?? '').slice(0, 200), u.password_hash))) { fail(keys); return res.status(403).json({ error: 'bad_password', message: '지금 비밀번호가 맞지 않아요.' }); }
  const code = await issueRecoveryCode(req.user.id);
  res.json({ ok: true, recoveryCode: code });
}));

// 비밀번호 변경 (로그인한 상태): 지금 비밀번호 확인 → 새 비밀번호. 이 브라우저는 그대로, 다른 기기의 로그인은 끝냄
recoveryRouter.post('/account/password', requireUser, wrap(async (req, res) => {
  const u = await getDb().get('SELECT account_key, password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!u?.account_key) return res.status(400).json({ error: 'guest', message: '정식 계정만 비밀번호를 바꿀 수 있어요.' });
  const keys = [`pw:${req.user.id}`];
  if (limited(keys)) return res.status(429).json({ error: 'rate', message: '시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
  if (!(await verifyPassword(String(req.body?.currentPassword ?? '').slice(0, 200), u.password_hash))) { fail(keys); return res.status(403).json({ error: 'bad_password', message: '지금 비밀번호가 맞지 않아요.' }); }
  const err = checkPassword(req.body?.password, req.body?.passwordConfirm);
  if (err) return res.status(400).json({ error: 'bad_new_password', message: err });
  const mine = hashToken(String(req.cookies?.[COOKIE] || ''));
  const others = await getDb().all('SELECT token_hash FROM sessions WHERE user_id = ? AND token_hash <> ?', [req.user.id, mine]);
  const hash = await hashPassword(req.body.password);
  await getDb().tx(async (t) => {
    await t.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
    await t.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [req.user.id, mine]);
  });
  for (const s of others) dropSessionHash(s.token_hash);
  res.json({ ok: true, endedSessions: others.length });
}));

// 비밀번호를 잊었을 때 ① 닉네임 + 복구 코드 → 본인 확인
recoveryRouter.post('/account/recover/verify', wrap(async (req, res) => {
  const nick = String(req.body?.nickname ?? '').slice(0, 40).trim(), code = normCode(req.body?.code);
  if (!nick || !code) return res.status(400).json({ error: 'missing', message: '닉네임과 복구 코드를 모두 입력해 주세요.' });
  const keys = [`ip:${req.ip}`, `n:${accountKey(nick)}`];
  if (limited(keys)) return res.status(429).json({ error: 'rate', message: '복구 시도가 너무 많아요. 15분 뒤에 다시 해 주세요.' });
  const u = await getDb().get('SELECT id, nickname, recovery_code_hash FROM users WHERE account_key = ?', [accountKey(nick)]);
  let ok = false;
  if (u?.recovery_code_hash) ok = await verifyPassword(code, u.recovery_code_hash);
  else { dummy ||= await hashPassword('timing-equalizer'); await verifyPassword(code, dummy); } // 계정이 없어도 같은 시간
  if (!ok) { fail(keys); return res.status(401).json({ error: 'bad_code', message: '닉네임 또는 복구 코드가 맞지 않아요.' }); }
  const ticket = crypto.randomBytes(32).toString('base64url');
  for (const [k, v] of tickets) if (v.exp < Date.now() || v.userId === u.id) tickets.delete(k); // 같은 계정의 이전 확인 표는 무효
  tickets.set(hashToken(ticket), { userId: u.id, codeHash: u.recovery_code_hash, exp: Date.now() + TICKET_MS });
  res.json({ ok: true, ticket, nickname: u.nickname, expiresInSec: TICKET_MS / 1000 });
}));

// 비밀번호를 잊었을 때 ② 새 비밀번호 저장 → 쓴 복구 코드 무효·새 코드 발급, 모든 로그인 세션 만료
recoveryRouter.post('/account/recover/reset', wrap(async (req, res) => {
  const err = checkPassword(req.body?.password, req.body?.passwordConfirm);
  if (err) return res.status(400).json({ error: 'bad_password', message: err });
  const key = hashToken(String(req.body?.ticket ?? '').slice(0, 100));
  const tk = tickets.get(key);
  if (!tk || tk.exp < Date.now()) { tickets.delete(key); return res.status(400).json({ error: 'expired', message: '본인 확인 시간이 지났어요. 닉네임과 복구 코드를 다시 입력해 주세요.' }); }
  tickets.delete(key); // 한 번만
  const hash = await hashPassword(req.body.password);
  const sessions = await getDb().all('SELECT token_hash FROM sessions WHERE user_id = ?', [tk.userId]);
  let code;
  try {
    await getDb().tx(async (t) => {
      // 확인한 뒤 코드가 바뀌었으면(다른 곳에서 재발급·사용) 이 표는 무효
      const u = await t.run('UPDATE users SET password_hash = ? WHERE id = ? AND recovery_code_hash = ?', [hash, tk.userId, tk.codeHash]);
      if (!u.changes) throw Object.assign(new Error('stale'), { code: 'stale' });
      code = await setNewCode(t, tk.userId);
      await t.run('DELETE FROM sessions WHERE user_id = ?', [tk.userId]);
    });
  } catch (e) {
    if (e.code === 'stale') return res.status(400).json({ error: 'expired', message: '복구 코드가 이미 사용되었거나 바뀌었어요. 다시 확인해 주세요.' });
    throw e;
  }
  for (const s of sessions) dropSessionHash(s.token_hash);
  if (req.cookies?.[COOKIE] && sessions.some((s) => s.token_hash === hashToken(req.cookies[COOKIE]))) res.clearCookie(COOKIE, { path: '/' });
  const u = await getDb().get('SELECT nickname FROM users WHERE id = ?', [tk.userId]);
  res.json({ ok: true, nickname: u?.nickname || '', recoveryCode: code });
}));
