// 공지사항
// - 관리자 페이지(/api/manage/notices)에서 쓰고 고치고 지움. 임시 저장(draft)은 관리자만 봄
// - 사용자에게는 공개(published)된 것만: 고정 → 최신순. 읽음 표시는 계정별
// - 본문은 글자 그대로(HTML 아님) 저장하고, 화면에서 이스케이프해 줄바꿈만 살림
import express from 'express';
import crypto from 'node:crypto';
import { getDb, nowIso } from './db.js';
import { sessionState, COOKIE, wrap, requireUser } from './auth.js';

export const TITLE_MAX = 60, BODY_MAX = 2000, LIST_MAX = 30;
const clean = (s, max) => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max + 1);
const flag = (v) => (v === true || v === 1 || v === '1' ? 1 : 0);
const out = (r, read) => ({ id: r.id, title: r.title, body: r.body, important: !!r.important, pinned: !!r.pinned, publishedAt: r.published_at, updatedAt: r.updated_at, ...(read === undefined ? {} : { read }) });

function parse(body) {
  const title = clean(body?.title, TITLE_MAX), text = clean(body?.body, BODY_MAX);
  if (!title) return { error: '제목을 적어 주세요.' };
  if (title.length > TITLE_MAX) return { error: `제목은 ${TITLE_MAX}자까지 쓸 수 있어요.` };
  if (title.includes('\n')) return { error: '제목은 한 줄로 적어 주세요.' };
  if (!text) return { error: '내용을 적어 주세요.' };
  if (text.length > BODY_MAX) return { error: `내용은 ${BODY_MAX.toLocaleString('ko-KR')}자까지 쓸 수 있어요.` };
  return { title, body: text, important: flag(body?.important), pinned: flag(body?.pinned), status: body?.published ? 'published' : 'draft' };
}

// ── 관리자용 (adminApi 아래에 붙음: 권한 확인은 adminApi가 먼저 함) ──
export const noticeAdmin = express.Router();
noticeAdmin.get('/notices', wrap(async (req, res) => {
  const rows = await getDb().all('SELECT * FROM notices ORDER BY created_at DESC LIMIT 200', []);
  const reads = await getDb().all('SELECT notice_id, COUNT(*) AS n FROM notice_reads GROUP BY notice_id', []);
  const readN = Object.fromEntries(reads.map((r) => [r.notice_id, Number(r.n)]));
  res.json({ limits: { title: TITLE_MAX, body: BODY_MAX }, notices: rows.map((r) => ({ ...out(r), published: r.status === 'published', createdAt: r.created_at, reads: readN[r.id] || 0 })) });
}));
noticeAdmin.post('/notices', wrap(async (req, res) => {
  const n = parse(req.body);
  if (n.error) return res.status(400).json({ error: 'invalid', message: n.error });
  const id = crypto.randomUUID(), t = nowIso();
  await getDb().run('INSERT INTO notices (id, title, body, important, pinned, status, created_at, updated_at, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, n.title, n.body, n.important, n.pinned, n.status, t, t, n.status === 'published' ? t : null]);
  console.log(`[admin] 공지 ${n.status === 'published' ? '게시' : '임시 저장'}`);
  res.json({ ok: true, id });
}));
noticeAdmin.put('/notices/:id', wrap(async (req, res) => {
  const n = parse(req.body);
  if (n.error) return res.status(400).json({ error: 'invalid', message: n.error });
  const db = getDb(), id = String(req.params.id).slice(0, 64);
  const old = await db.get('SELECT status, published_at FROM notices WHERE id = ?', [id]);
  if (!old) return res.status(404).json({ error: 'not_found', message: '공지를 찾을 수 없어요.' });
  const t = nowIso();
  // 처음 게시할 때만 게시일을 정함 (고쳐도 게시일·읽음 표시는 그대로)
  const publishedAt = n.status === 'published' ? (old.published_at || t) : old.published_at;
  await db.run('UPDATE notices SET title = ?, body = ?, important = ?, pinned = ?, status = ?, updated_at = ?, published_at = ? WHERE id = ?',
    [n.title, n.body, n.important, n.pinned, n.status, t, publishedAt, id]);
  res.json({ ok: true });
}));
noticeAdmin.delete('/notices/:id', wrap(async (req, res) => {
  const db = getDb(), id = String(req.params.id).slice(0, 64);
  await db.run('DELETE FROM notice_reads WHERE notice_id = ?', [id]);
  const r = await db.run('DELETE FROM notices WHERE id = ?', [id]);
  if (!r.changes) return res.status(404).json({ error: 'not_found', message: '공지를 찾을 수 없어요.' });
  res.json({ ok: true });
}));

// ── 사용자용 ──
export const noticeRouter = express.Router();
noticeRouter.get('/notices', wrap(async (req, res) => {
  const { user } = await sessionState(req.cookies?.[COOKIE]);
  const rows = await getDb().all(`SELECT id, title, body, important, pinned, published_at, updated_at FROM notices WHERE status = 'published'
    ORDER BY pinned DESC, published_at DESC LIMIT ${LIST_MAX}`, []);
  let read = null;
  if (user && rows.length) {
    const r = await getDb().all(`SELECT notice_id FROM notice_reads WHERE user_id = ? AND notice_id IN (${rows.map(() => '?').join(',')})`, [user.id, ...rows.map((x) => x.id)]);
    read = new Set(r.map((x) => x.notice_id));
  }
  const notices = rows.map((r) => out(r, read ? read.has(r.id) : undefined));
  res.set('Cache-Control', 'no-store');
  res.json({ notices, unread: read ? notices.filter((n) => !n.read).length : 0 });
}));
noticeRouter.post('/notices/read', express.json(), requireUser, wrap(async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => String(x).slice(0, 64)).slice(0, LIST_MAX);
  if (!ids.length) return res.json({ ok: true });
  const db = getDb(), t = nowIso();
  const ok = await db.all(`SELECT id FROM notices WHERE status = 'published' AND id IN (${ids.map(() => '?').join(',')})`, ids);
  for (const { id } of ok) await db.run('INSERT INTO notice_reads (user_id, notice_id, read_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [req.user.id, id, t]);
  res.json({ ok: true, marked: ok.length });
}));
