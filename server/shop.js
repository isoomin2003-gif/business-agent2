// 상점·코인·소장품 (계정별)
// - 코인 잔액 = coin_ledger 합계. 보상·결제마다 (user, ref) 유일 → 같은 일기 저장 재시도나 같은 주문 연속 클릭으로 두 번 오가지 않음
// - 다이어리 보상: 그날 처음 저장에 성공했을 때 한 번 (ref = diary:날짜). 조건이 겹치면 가장 큰 보상 하나 (shared/shop.js)
// - 결제: 한 사람의 결제는 한 번에 하나씩(잠금) → 잔액 확인·차감·소유 기록을 함께. 보유 중인 상품은 다시 살 수 없음
// - 월 한정은 그달(한국 시간)에만 살 수 있고, 산 물건은 다음 달에도 계속 씀
import crypto from 'node:crypto';
import express from 'express';
import { getDb, nowIso } from './db.js';
import { requireUser, wrap, parseAvatar, saveAvatar } from './auth.js';
import { setAvatarLive } from './realtime.js';
import { ITEM, onSale, ROOM_SPOTS, SPOT_LABEL, diaryReward } from '../public/js/shared/shop.js';
import { avatarOf } from '../public/js/shared/avatar.js';
import { now, kstDate } from './kst.js';

const kstMonth = () => Number(kstDate(now()).slice(5, 7));

export async function balanceOf(userId) {
  const r = await getDb().get('SELECT COALESCE(SUM(amount), 0) AS c FROM coin_ledger WHERE user_id = ?', [userId]);
  return Number(r.c);
}
/** 장부에 한 줄 (같은 ref는 한 번만). 새로 기록했으면 true */
async function ledger(userId, kind, amount, ref) {
  const r = await getDb().run('INSERT INTO coin_ledger (id, user_id, kind, amount, ref, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
    [crypto.randomUUID(), userId, kind, amount, ref, nowIso()]);
  return r.changes > 0;
}

/** 다이어리를 새로 저장한 날의 보상 (이미 받았으면 null) */
export async function grantDiaryReward(userId, date) {
  const rows = await getDb().all('SELECT entry_date FROM diary_entries WHERE user_id = ? AND entry_date <= ?', [userId, date]);
  const r = diaryReward(date, rows.map((x) => x.entry_date));
  return (await ledger(userId, `diary_${r.kind}`, r.amount, `diary:${date}`)) ? r : null;
}
/** 상점을 처음 열 때 예전 일기들의 보상도 날짜 순서대로 한 번씩 (이미 받은 날은 건너뜀) */
async function backfillRewards(userId) {
  const dates = (await getDb().all('SELECT entry_date FROM diary_entries WHERE user_id = ? ORDER BY entry_date', [userId])).map((x) => x.entry_date);
  const got = new Set((await getDb().all("SELECT ref FROM coin_ledger WHERE user_id = ? AND ref LIKE 'diary:%'", [userId])).map((x) => x.ref));
  for (let i = 0; i < dates.length; i++) {
    if (got.has(`diary:${dates[i]}`)) continue;
    const r = diaryReward(dates[i], dates.slice(0, i + 1));
    await ledger(userId, `diary_${r.kind}`, r.amount, `diary:${dates[i]}`);
  }
}

async function stateOf(user) {
  const db = getDb();
  const owned = (await db.all('SELECT item_id FROM owned_items WHERE user_id = ? ORDER BY bought_at', [user.id])).map((r) => r.item_id).filter((id) => ITEM[id]);
  const placed = (await db.all('SELECT item_id, spot_index FROM room_items WHERE user_id = ?', [user.id])).filter((r) => ITEM[r.item_id])
    .map((r) => ({ id: r.item_id, spot: ITEM[r.item_id].spot, i: Number(r.spot_index) }));
  const row = await db.get('SELECT avatar FROM users WHERE id = ?', [user.id]);
  const av = avatarOf(parseAvatar(row?.avatar));
  return { month: kstMonth(), coins: await balanceOf(user.id), owned, placed, wear: av.wear || [], pet: av.pet || null, avatar: av };
}

/** 방 소품을 그 종류의 빈자리에 (자리가 없으면 false) */
async function place(userId, id) {
  const db = getDb(); const it = ITEM[id];
  const used = new Set((await db.all('SELECT item_id, spot_index FROM room_items WHERE user_id = ?', [userId])).filter((r) => ITEM[r.item_id]?.spot === it.spot).map((r) => Number(r.spot_index)));
  const free = ROOM_SPOTS[it.spot].findIndex((_, i) => !used.has(i));
  if (free < 0) return false;
  await db.run('INSERT INTO room_items (user_id, item_id, spot_index, placed_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [userId, id, free, nowIso()]);
  return true;
}
/** 착용·반려동물 저장 + 옥상·공원의 다른 사람 화면에도 바로 */
async function saveLook(userId, look) {
  const row = await getDb().get('SELECT avatar FROM users WHERE id = ?', [userId]);
  const av = { ...avatarOf(parseAvatar(row?.avatar)), ...look };
  await saveAvatar(userId, av);
  setAvatarLive(userId, av);
  return av;
}

const locks = new Map();
const withLock = async (key, fn) => {
  while (locks.has(key)) await locks.get(key).catch(() => {});
  const p = fn(); locks.set(key, p);
  try { return await p; } finally { if (locks.get(key) === p) locks.delete(key); }
};

export const shopRouter = express.Router();
shopRouter.use(['/shop', '/me/wear', '/me/pet', '/room/place'], requireUser, express.json());

shopRouter.get('/shop', wrap(async (req, res) => {
  await withLock(req.user.id, () => backfillRewards(req.user.id));
  res.json(await stateOf(req.user));
}));

// 계산대: { orderId, items: [상품 id] } — 같은 orderId는 한 번만 결제
shopRouter.post('/shop/checkout', wrap(async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.items) ? req.body.items : []).map(String))];
  const orderId = String(req.body?.orderId || '').slice(0, 64);
  if (!ids.length || !orderId) return res.status(400).json({ message: '담은 상품이 없어요.' });
  const out = await withLock(req.user.id, async () => {
    const db = getDb();
    if (await db.get('SELECT 1 AS x FROM coin_ledger WHERE user_id = ? AND ref = ?', [req.user.id, `order:${orderId}`])) return { status: 200, body: { ok: true, repeated: true } };
    const month = kstMonth();
    for (const id of ids) {
      if (!ITEM[id]) return { status: 400, body: { message: '없는 상품이에요.' } };
      if (!onSale(id, month)) return { status: 409, body: { message: `${ITEM[id].name}은(는) ${ITEM[id].month}월 한정 상품이라 지금은 살 수 없어요.` } };
    }
    const owned = new Set((await db.all('SELECT item_id FROM owned_items WHERE user_id = ?', [req.user.id])).map((r) => r.item_id));
    const dup = ids.filter((id) => owned.has(id));
    if (dup.length) return { status: 409, body: { message: `이미 보유 중이에요: ${dup.map((id) => ITEM[id].name).join(', ')}` } };
    const total = ids.reduce((s, id) => s + ITEM[id].price, 0);
    const coins = await balanceOf(req.user.id);
    if (coins < total) return { status: 409, body: { message: `코인이 ${total - coins}개 모자라요.`, coins, total } };
    await ledger(req.user.id, 'purchase', -total, `order:${orderId}`);
    const t = nowIso();
    for (const id of ids) await db.run('INSERT INTO owned_items (user_id, item_id, price, bought_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [req.user.id, id, ITEM[id].price, t]);
    const placedNow = [];
    for (const id of ids) if (ITEM[id].kind === 'room' && (await place(req.user.id, id))) placedNow.push(id); // 산 소품은 방의 빈자리에 바로
    return { status: 200, body: { ok: true, total, placedNow } };
  });
  res.status(out.status).json({ ...out.body, state: await stateOf(req.user) });
}));

const owns = async (userId, id) => !!(await getDb().get('SELECT 1 AS x FROM owned_items WHERE user_id = ? AND item_id = ?', [userId, id]));

// 착용품 입기·벗기 (같은 자리의 다른 착용품은 벗겨짐)
shopRouter.post('/me/wear', wrap(async (req, res) => {
  const id = String(req.body?.item || ''); const it = ITEM[id];
  if (!it || it.kind !== 'wear') return res.status(400).json({ message: '입을 수 없는 물건이에요.' });
  if (!(await owns(req.user.id, id))) return res.status(403).json({ message: '아직 보유하지 않은 물건이에요.' });
  const st = await stateOf(req.user);
  const wear = st.wear.filter((w) => w !== id && ITEM[w]?.slot !== it.slot);
  if (req.body?.on !== false) wear.push(id);
  const avatar = await saveLook(req.user.id, { wear });
  res.json({ ok: true, avatar, state: await stateOf(req.user) });
}));
// 반려동물 고르기 (null이면 집에 두기)
shopRouter.post('/me/pet', wrap(async (req, res) => {
  const id = req.body?.item ? String(req.body.item) : null;
  if (id && (ITEM[id]?.kind !== 'pet' || !(await owns(req.user.id, id)))) return res.status(403).json({ message: '데려갈 수 없는 반려동물이에요.' });
  const avatar = await saveLook(req.user.id, { pet: id });
  res.json({ ok: true, avatar, state: await stateOf(req.user) });
}));
// 방 소품 놓기·치우기
shopRouter.post('/room/place', wrap(async (req, res) => {
  const id = String(req.body?.item || ''); const it = ITEM[id];
  if (!it || it.kind !== 'room') return res.status(400).json({ message: '방에 놓을 수 없는 물건이에요.' });
  if (!(await owns(req.user.id, id))) return res.status(403).json({ message: '아직 보유하지 않은 물건이에요.' });
  if (req.body?.on === false) await getDb().run('DELETE FROM room_items WHERE user_id = ? AND item_id = ?', [req.user.id, id]);
  else if (!(await getDb().get('SELECT 1 AS x FROM room_items WHERE user_id = ? AND item_id = ?', [req.user.id, id])) && !(await place(req.user.id, id))) {
    return res.status(409).json({ message: `${SPOT_LABEL[it.spot]}에 빈자리가 없어요. 다른 소품을 치운 뒤 놓아 주세요.` });
  }
  res.json({ ok: true, state: await stateOf(req.user) });
}));
