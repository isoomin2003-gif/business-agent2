// 친구 (계정 id 기준 — 닉네임이 바뀌어도 이어짐)
// - 신청: 옥상·공원·상점에서 지금 같은 장소에 있는 사람에게만 (아바타를 눌러서). 신청은 받는 사람에게만 보임
// - 받은 사람이 수락하면 두 사람 모두의 친구 목록에, 거절하면 신청만 지움. 서로 신청하면 바로 친구
import express from 'express';
import { getDb, nowIso } from './db.js';
import { requireUser, wrap } from './auth.js';
import { together, isOnline, notifyUser } from './realtime.js';

const pair = (a, b) => (a < b ? [a, b] : [b, a]);
export async function areFriends(a, b) {
  const [x, y] = pair(a, b);
  return !!(await getDb().get('SELECT 1 AS x FROM friendships WHERE user_a = ? AND user_b = ?', [x, y]));
}
/** me가 본 other와의 관계: self | friends | sent(내가 신청 중) | received(상대가 나에게 신청) | none */
export async function relation(me, other) {
  if (me === other) return 'self';
  if (await areFriends(me, other)) return 'friends';
  const db = getDb();
  if (await db.get('SELECT 1 AS x FROM friend_requests WHERE from_user = ? AND to_user = ?', [me, other])) return 'sent';
  if (await db.get('SELECT 1 AS x FROM friend_requests WHERE from_user = ? AND to_user = ?', [other, me])) return 'received';
  return 'none';
}
async function makeFriends(a, b) {
  const [x, y] = pair(a, b);
  await getDb().tx(async (t) => {
    await t.run('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [x, y, nowIso()]);
    await t.run('DELETE FROM friend_requests WHERE (from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?)', [a, b, b, a]);
  });
}
const nickOf = async (id) => (await getDb().get('SELECT nickname FROM users WHERE id = ?', [id]))?.nickname || '';

export const friendsRouter = express.Router();
friendsRouter.use('/friends', requireUser, express.json());

// 친구 목록 · 받은 신청 · 보낸 신청 (닉네임은 지금 닉네임)
friendsRouter.get('/friends', wrap(async (req, res) => {
  const db = getDb(), me = req.user.id;
  const friends = await db.all(`SELECT u.id, u.nickname, f.created_at FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
    WHERE f.user_a = ? OR f.user_b = ? ORDER BY u.nickname`, [me, me, me]);
  const incoming = await db.all('SELECT u.id, u.nickname, r.created_at FROM friend_requests r JOIN users u ON u.id = r.from_user WHERE r.to_user = ? ORDER BY r.created_at DESC', [me]);
  const outgoing = await db.all('SELECT u.id, u.nickname, r.created_at FROM friend_requests r JOIN users u ON u.id = r.to_user WHERE r.from_user = ? ORDER BY r.created_at DESC', [me]);
  const row = (r) => ({ userId: r.id, nickname: r.nickname, since: r.created_at });
  res.json({ friends: friends.map((r) => ({ ...row(r), online: isOnline(r.id) })), incoming: incoming.map(row), outgoing: outgoing.map(row) });
}));

// 아바타를 눌렀을 때: 그 사람과의 관계
friendsRouter.get('/friends/relation/:userId', wrap(async (req, res) => {
  res.json({ state: await relation(req.user.id, String(req.params.userId)) });
}));

// 친구 신청: 지금 같은 장소(옥상·공원·상점)에 함께 있는 사람에게만
friendsRouter.post('/friends/request', wrap(async (req, res) => {
  const me = req.user.id, to = String(req.body?.userId || '');
  if (!to || to === me) return res.status(400).json({ message: '나에게는 친구 신청을 할 수 없어요.' });
  if (!(await getDb().get('SELECT 1 AS x FROM users WHERE id = ?', [to]))) return res.status(404).json({ message: '찾을 수 없는 사람이에요.' });
  const state = await relation(me, to);
  if (state === 'friends' || state === 'sent') return res.json({ state });
  if (state === 'received') { // 상대도 나에게 신청해 둠 → 바로 친구
    await makeFriends(me, to);
    notifyUser(to, 'friend:accepted', { nickname: req.user.nickname });
    return res.json({ state: 'friends' });
  }
  if (!together(me, to)) return res.status(409).json({ message: '같은 장소에 있는 사람에게만 친구 신청을 할 수 있어요.' });
  await getDb().run('INSERT INTO friend_requests (from_user, to_user, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [me, to, nowIso()]);
  notifyUser(to, 'friend:request', { nickname: req.user.nickname });
  res.json({ state: 'sent' });
}));

// 받은 신청 수락·거절
friendsRouter.post('/friends/respond', wrap(async (req, res) => {
  const me = req.user.id, from = String(req.body?.userId || '');
  const r = await getDb().get('SELECT 1 AS x FROM friend_requests WHERE from_user = ? AND to_user = ?', [from, me]);
  if (!r) return res.status(404).json({ message: '이미 처리된 신청이에요.' });
  if (req.body?.accept) {
    await makeFriends(me, from);
    notifyUser(from, 'friend:accepted', { nickname: await nickOf(me) });
    return res.json({ state: 'friends' });
  }
  await getDb().run('DELETE FROM friend_requests WHERE from_user = ? AND to_user = ?', [from, me]);
  res.json({ state: 'none' });
}));
