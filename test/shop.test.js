// 상점: 다이어리 보상(가장 큰 하나, 수정·재시도는 다시 안 줌), 결제(중복·잔액 부족·연속 클릭), 월 한정 판매 기간, 착용·배치·반려동물
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diaryReward, ITEMS, monthlyItems, PERMANENT, onSale } from '../public/js/shared/shop.js';
import { validAvatar } from '../public/js/shared/avatar.js';

const PORT = 4100 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-shop-'));
let proc;
before(async () => {
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_KEY: 'k', ALLOW_TEST_CLOCK: '1', OPENROUTER_API_KEY: '', DATABASE_URL: process.env.TEST_DATABASE_URL || '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '' }, // TEST_DATABASE_URL을 주면 PostgreSQL로
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) {
    try { await fetch(`${BASE}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('server did not start');
});
after(() => { proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const clock = (at) => fetch(`${BASE}/api/test/clock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ at }) });
async function guest() {
  const res = await fetch(`${BASE}/api/guest`, { method: 'POST' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (p, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(BASE + p, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const write = async (date, sentence = '오늘의 한 문장') => {
    await clock(`${date}T03:00:00Z`);
    const v = await call('/api/videos/sample', { sampleId: 'rain' });
    return call(`/api/diary/day/${date}`, { acknowledgeGuestNotice: true, sentence, videoId: v.body.videoId }, 'PUT');
  };
  return { cookie, call, write };
}
let n = 0; const order = () => `t${Date.now()}-${n++}`;

test('상품 목록: 상시 9 + 매달 방 소품 1·착용품 2, 12월은 트리·체크 목도리·별 머리핀', () => {
  assert.equal(PERMANENT.length, 9);
  for (let m = 1; m <= 12; m++) {
    const it = monthlyItems(m);
    assert.deepEqual(it.map((x) => x.kind).sort(), ['room', 'wear', 'wear']);
  }
  assert.deepEqual(monthlyItems(12).map((x) => x.name), ['빨간 리본 미니 트리', '크리스마스 체크 목도리', '금빛 별 머리핀']);
  assert.ok(ITEMS.every((x) => x.price === (x.kind === 'pet' ? 10 : 3)));
  assert.ok(onSale('m12-mini-tree', 12) && !onSale('m12-mini-tree', 1) && onSale('cap', 7));
});

test('보상 규칙: 겹치면 가장 큰 하나, 7일 연속은 7·14·21일째마다', () => {
  assert.deepEqual(diaryReward('2026-11-03', ['2026-11-03']), { kind: 'first', amount: 10 });
  assert.equal(diaryReward('2026-11-04', ['2026-11-03', '2026-11-04']).amount, 1);
  assert.equal(diaryReward('2026-12-01', ['2026-11-03', '2026-12-01']).kind, 'month_first');
  const days = (from, k) => Array.from({ length: k }, (_, i) => new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10));
  const d = days('2026-11-10', 21);
  assert.equal(diaryReward(d[5], d.slice(0, 6)).amount, 1);
  assert.equal(diaryReward(d[6], d.slice(0, 7)).kind, 'streak7');
  assert.equal(diaryReward(d[13], d.slice(0, 14)).amount, 8);
  assert.equal(diaryReward(d[20], d.slice(0, 21)).amount, 8);
  // 12월 1일이 연속 7일째이면 그달 첫(5)보다 연속(8)
  const e = days('2026-11-25', 7);
  assert.equal(diaryReward(e[6], e).kind, 'streak7');
});

test('저장 성공 때만 한 번: 수정·다시 저장해도 코인은 그대로, 계정마다 따로', async () => {
  const a = await guest(), b = await guest();
  const s1 = await a.write('2026-11-20');
  assert.deepEqual(s1.body.reward, { kind: 'first', amount: 10 });
  assert.equal(s1.body.coins, 10);
  const s2 = await a.call('/api/diary/day/2026-11-20', { acknowledgeGuestNotice: true, sentence: '고쳤어요', videoId: s1.body.entry.videoId ?? (await a.call('/api/videos/sample', { sampleId: 'sunset' })).body.videoId }, 'PUT');
  assert.equal(s2.body.reward, null);
  assert.equal(s2.body.coins, 10);
  assert.equal((await a.write('2026-11-21')).body.coins, 11);
  assert.equal((await b.call('/api/shop')).body.coins, 0);
});

test('결제: 잔액·보유 중·연속 클릭·월 한정, 산 물건은 다음 달에도', async () => {
  const a = await guest();
  await a.write('2026-12-01'); // 첫 작성 10코인
  let st = (await a.call('/api/shop')).body;
  assert.equal(st.month, 12); assert.equal(st.coins, 10);
  // 반려동물 10 + 모자 3 = 13 → 모자람, 아무것도 안 빠짐
  const poor = await a.call('/api/shop/checkout', { orderId: order(), items: ['cow', 'cap'] });
  assert.equal(poor.status, 409); assert.equal(poor.body.state.coins, 10); assert.deepEqual(poor.body.state.owned, []);
  // 같은 주문 두 번(더블 클릭) → 한 번만 빠짐
  const id = order();
  const [r1, r2] = await Promise.all([a.call('/api/shop/checkout', { orderId: id, items: ['m12-mini-tree', 'm12-star-pin'] }), a.call('/api/shop/checkout', { orderId: id, items: ['m12-mini-tree', 'm12-star-pin'] })]);
  assert.equal(r1.status, 200); assert.equal(r2.status, 200);
  st = (await a.call('/api/shop')).body;
  assert.equal(st.coins, 4);
  assert.deepEqual(st.owned.sort(), ['m12-mini-tree', 'm12-star-pin']);
  assert.ok(st.placed.some((p) => p.id === 'm12-mini-tree')); // 산 트리는 방에 바로
  // 보유 중 다시 사기 → 거절
  const dup = await a.call('/api/shop/checkout', { orderId: order(), items: ['m12-star-pin'] });
  assert.equal(dup.status, 409); assert.equal(dup.body.state.coins, 4);
  // 다른 달 한정품은 못 삼
  assert.equal((await a.call('/api/shop/checkout', { orderId: order(), items: ['m11-pumpkin-lantern'] })).status, 409);
  // 착용
  const w = await a.call('/api/me/wear', { item: 'm12-star-pin' });
  assert.deepEqual(w.body.avatar.wear, ['m12-star-pin']);
  assert.equal((await a.call('/api/me/wear', { item: 'cap' })).status, 403); // 안 산 물건
  // 꾸미기 창에서 옷을 바꿔도 착용품은 유지
  const av = await a.call('/api/me/avatar', { hair: 2, top: 3, bottom: 1 }, 'PUT');
  assert.deepEqual(av.body.user.avatar.wear, ['m12-star-pin']);
  // 1월이 되면 트리는 진열대에서 사라지지만 방과 머리핀은 그대로
  await clock('2027-01-02T03:00:00Z');
  st = (await a.call('/api/shop')).body;
  assert.equal(st.month, 1);
  assert.ok(st.placed.some((p) => p.id === 'm12-mini-tree'));
  assert.deepEqual(st.wear, ['m12-star-pin']);
  assert.equal((await a.call('/api/shop/checkout', { orderId: order(), items: ['m12-xmas-scarf'] })).status, 409);
  // 방에서 치우고 다시 놓기
  assert.ok(!(await a.call('/api/room/place', { item: 'm12-mini-tree', on: false })).body.state.placed.length);
  assert.equal((await a.call('/api/room/place', { item: 'm12-mini-tree' })).body.state.placed.length, 1);
  // 벗기
  assert.deepEqual((await a.call('/api/me/wear', { item: 'm12-star-pin', on: false })).body.state.wear, []);
});

test('예전 일기는 상점을 처음 열 때 날짜 순서대로 보상', async () => {
  const a = await guest();
  await a.write('2026-10-30'); await a.write('2026-10-31'); await a.write('2026-11-01');
  assert.equal((await a.call('/api/shop')).body.coins, 10 + 1 + 5);
});

test('아바타 저장값: 착용품은 자리마다 하나, 모르는 물건은 버림', () => {
  assert.deepEqual(validAvatar({ hair: 0, top: 0, bottom: 0, wear: ['cap', 'm04-picnic-hat', 'round-glasses', 'nope'], pet: 'cow' }), { hair: 0, top: 0, bottom: 0, wear: ['cap', 'round-glasses'], pet: 'cow' });
  assert.deepEqual(validAvatar({ hair: 0, top: 0, bottom: 0, pet: 'cap' }), { hair: 0, top: 0, bottom: 0 });
});
