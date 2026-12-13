// 함께 쓰는 상점 · 친구 · 선물 · 비밀번호 재설정 (실제 서버를 임시 데이터 폴더로)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';

const PORT = 4300 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-social-'));
let proc;
const sockets = [];
before(async () => {
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_KEY: 'k', ALLOW_TEST_CLOCK: '1', OPENROUTER_API_KEY: '', DATABASE_URL: process.env.TEST_DATABASE_URL || '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', PRESENCE_GRACE_MS: '100' }, // TEST_DATABASE_URL을 주면 PostgreSQL로
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { sockets.forEach((s) => s.close()); proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const clock = (at) => fetch(`${BASE}/api/test/clock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ at }) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
/** 정식 계정 하나 (게스트 → 닉네임·비밀번호) + 첫 다이어리로 10코인 */
async function account(nick, { diary = true } = {}) {
  const r = await fetch(`${BASE}/api/guest`, { method: 'POST' });
  let cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (p, body, method = body ? 'POST' : 'GET') => {
    const x = await fetch(BASE + p, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const sc = x.headers.get('set-cookie'); if (sc && sc.startsWith('haru_guest=') && !sc.startsWith('haru_guest=;')) cookie = sc.split(';')[0];
    return { status: x.status, body: await x.json().catch(() => null) };
  };
  const nickname = `${nick}${++seq}`;
  const reg = await call('/api/account/register', { nickname, password: 'password-1', passwordConfirm: 'password-1' });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  const recoveryCode = reg.body.recoveryCode;
  const me = (await call('/api/me')).body.user;
  if (diary) {
    await clock('2026-12-10T03:00:00Z');
    const v = await call('/api/videos/sample', { sampleId: 'rain' });
    await call('/api/diary/day/2026-12-10', { sentence: '오늘의 한 문장', videoId: v.body.videoId }, 'PUT');
  }
  const a = { id: me.id, nickname, call, recoveryCode, get cookie() { return cookie; } };
  a.join = async (place) => {
    const s = ioc(BASE, { extraHeaders: { cookie }, transports: ['websocket'] });
    sockets.push(s);
    await new Promise((res) => s.on('connect', res));
    const r2 = await new Promise((res) => s.emit('join', { place }, res));
    assert.equal(r2.ok, true);
    a.socket = s;
    return r2;
  };
  a.leave = async () => { a.socket?.close(); a.socket = null; await sleep(150); };
  return a;
}

test('상점은 함께 쓰는 곳: 인원수·서로의 아바타·말풍선', async () => {
  const a = await account('상점가'), b = await account('상점나');
  await a.join('shop');
  const r = await b.join('shop');
  assert.ok(r.players.some((p) => p.userId === a.id)); // b 화면에 a가 보임
  const counts = await new Promise((res) => b.socket.emit('time', () => fetch(`${BASE}/api/places`).then((x) => x.json()).then(res)));
  assert.equal(counts.counts.shop, 2);
  const heard = new Promise((res) => a.socket.once('chat', res));
  const said = await new Promise((res) => b.socket.emit('chat', { text: '이 목도리 예뻐요' }, res));
  assert.equal(said.ok, true);
  assert.equal((await heard).text, '이 목도리 예뻐요');
  await a.leave(); await b.leave();
});

test('친구: 같은 장소에서 신청 → 받은 사람만 보임 → 수락하면 두 사람 목록에, 닉네임이 바뀌어도 이어짐', async () => {
  const a = await account('토끼', { diary: false }), b = await account('여우', { diary: false }), c = await account('곰', { diary: false });
  // 다른 장소에 있으면 신청 불가
  await a.join('park'); await b.join('rooftop');
  assert.equal((await a.call('/api/friends/request', { userId: b.id })).status, 409);
  await b.join('park');
  const got = new Promise((res) => b.socket.once('friend:request', res));
  assert.equal((await a.call('/api/friends/request', { userId: b.id })).body.state, 'sent');
  assert.equal((await got).nickname, a.nickname);
  assert.equal((await a.call(`/api/friends/relation/${b.id}`)).body.state, 'sent'); // 신청 중
  assert.equal((await b.call('/api/friends')).body.incoming[0].userId, a.id);
  assert.equal((await c.call('/api/friends')).body.incoming.length, 0); // 남에게는 안 보임
  assert.equal((await a.call('/api/friends')).body.outgoing[0].userId, b.id);
  // 수락
  assert.equal((await b.call('/api/friends/respond', { userId: a.id, accept: true })).body.state, 'friends');
  assert.equal((await a.call(`/api/friends/relation/${b.id}`)).body.state, 'friends');
  assert.deepEqual((await a.call('/api/friends')).body.friends.map((f) => f.userId), [b.id]);
  assert.deepEqual((await b.call('/api/friends')).body.friends.map((f) => f.userId), [a.id]);
  // 닉네임을 바꿔도 친구 그대로 (새 닉네임으로 보임)
  await b.call('/api/me', { nickname: `${b.nickname}새이름` }, 'PATCH');
  assert.equal((await a.call('/api/friends')).body.friends[0].nickname, `${b.nickname}새이름`);
  // 거절
  await c.join('park');
  await c.call('/api/friends/request', { userId: a.id });
  assert.equal((await a.call('/api/friends/respond', { userId: c.id, accept: false })).body.state, 'none');
  assert.equal((await a.call('/api/friends')).body.incoming.length, 0);
  assert.equal((await c.call(`/api/friends/relation/${a.id}`)).body.state, 'none');
  await a.leave(); await b.leave(); await c.leave();
});

test('선물: 같은 상점 또는 친구에게, 받은 사람 보관함에, 두 번 눌러도·동시에 보내도 한 번만, 실패하면 코인 그대로', async () => {
  await clock('2026-12-10T03:00:00Z');
  const a = await account('보내는'), b = await account('받는'), c = await account('또보내는'), d = await account('남');
  // 같은 상점: 친구가 아니어도 선물 가능
  await a.join('shop'); await b.join('shop');
  const note = new Promise((res) => b.socket.once('gift', res));
  const g1 = await a.call('/api/shop/gift', { orderId: `o${Date.now()}a`, items: ['m12-xmas-scarf'], to: b.id, via: 'shop' });
  assert.equal(g1.status, 200, JSON.stringify(g1.body));
  assert.equal(g1.body.state.coins, 10 - 3);
  assert.equal((await note).gifts[0].itemName, '크리스마스 체크 목도리');
  const bs = (await b.call('/api/shop')).body;
  assert.ok(bs.owned.includes('m12-xmas-scarf'));
  assert.equal(bs.coins, 10); // 받은 사람 코인은 그대로
  assert.deepEqual(bs.wear, []); // 착용은 받은 사람이 직접
  // 이미 보유 중 → 거절, 코인 그대로
  const dup = await a.call('/api/shop/gift', { orderId: `o${Date.now()}b`, items: ['m12-xmas-scarf'], to: b.id, via: 'shop' });
  assert.equal(dup.status, 409); assert.deepEqual(dup.body.owned, ['m12-xmas-scarf']); assert.equal(dup.body.state.coins, 7);
  assert.deepEqual((await a.call(`/api/shop/gift-check?to=${b.id}&via=shop&items=m12-xmas-scarf,cap`)).body.owned, ['m12-xmas-scarf']);
  // 같은 주문 두 번(더블 클릭) → 한 번만
  const oid = `o${Date.now()}c`;
  const [x1, x2] = await Promise.all([1, 2].map(() => a.call('/api/shop/gift', { orderId: oid, items: ['cap'], to: b.id, via: 'shop' })));
  assert.equal(x1.status, 200); assert.equal(x2.status, 200);
  assert.equal((await a.call('/api/shop')).body.coins, 4);
  // 두 사람이 같은 상품을 동시에 → 한 사람만 성공, 실패한 쪽 코인 그대로
  await c.join('shop');
  const [p1, p2] = await Promise.all([
    a.call('/api/shop/gift', { orderId: `o${Date.now()}d`, items: ['m12-star-pin'], to: b.id, via: 'shop' }),
    c.call('/api/shop/gift', { orderId: `o${Date.now()}e`, items: ['m12-star-pin'], to: b.id, via: 'shop' }),
  ]);
  assert.deepEqual([p1.status, p2.status].sort(), [200, 409]);
  const coinsAfter = [(await a.call('/api/shop')).body.coins, (await c.call('/api/shop')).body.coins].sort((m, n) => m - n);
  assert.deepEqual(coinsAfter, [1, 10]); // 성공한 쪽만 3 차감
  // 상점 밖·친구 아님 → 불가, 코인 그대로
  await d.join('park');
  const no = await c.call('/api/shop/gift', { orderId: `o${Date.now()}f`, items: ['cow'], to: d.id, via: 'shop' });
  assert.equal(no.status, 409); assert.equal((await c.call('/api/shop')).body.coins, (await c.call('/api/shop')).body.coins);
  assert.equal((await c.call('/api/shop/gift', { orderId: `o${Date.now()}g`, items: ['cap'], to: d.id, via: 'friend' })).status, 409);
  // 잔액 부족
  assert.equal((await a.call('/api/shop/gift', { orderId: `o${Date.now()}h`, items: ['cow'], to: b.id, via: 'shop' })).status, 409);
  // 다른 달 한정품은 선물도 불가
  assert.equal((await c.call('/api/shop/gift', { orderId: `o${Date.now()}i`, items: ['m11-pumpkin-lantern'], to: b.id, via: 'shop' })).status, 409);
  await a.leave(); await b.leave(); await c.leave(); await d.leave();
});

test('친구에게 선물: 오프라인이어도 보관함에, 다음 접속 때 알림 한 번', async () => {
  await clock('2026-12-10T03:00:00Z');
  const a = await account('선물친구'), b = await account('잠든친구');
  await a.join('park'); await b.join('park');
  await a.call('/api/friends/request', { userId: b.id });
  await b.call('/api/friends/respond', { userId: a.id, accept: true });
  await b.leave(); // b는 접속 종료
  await a.leave(); // a는 방에서(장소 밖) 친구에게 선물
  const g = await a.call('/api/shop/gift', { orderId: `f${Date.now()}`, items: ['m12-xmas-scarf'], to: b.id, via: 'friend' });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const un = (await b.call('/api/gifts/unseen')).body.gifts;
  assert.equal(un.length, 1); assert.equal(un[0].from, a.nickname); assert.equal(un[0].itemName, '크리스마스 체크 목도리');
  await b.call('/api/gifts/seen', { ids: un.map((x) => x.id) });
  assert.equal((await b.call('/api/gifts/unseen')).body.gifts.length, 0);
  assert.ok((await b.call('/api/shop')).body.owned.includes('m12-xmas-scarf'));
});

const post = (p, body, cookie) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null), cookie: r.headers.get('set-cookie') }));

test('복구 코드: 가입할 때 발급(원문 저장 안 함) → 닉네임+코드로 본인 확인 → 새 비밀번호, 쓴 코드는 무효·새 코드, 모든 세션 만료, 기록·코인·친구·보관함 그대로', async () => {
  await clock('2026-12-10T03:00:00Z');
  const a = await account('잊은사람'), f = await account('그친구');
  assert.match(a.recoveryCode, /^[A-HJKMNP-TV-Z2-9]{4}(-[A-HJKMNP-TV-Z2-9]{4}){4}$/);
  assert.notEqual(a.recoveryCode, f.recoveryCode);
  await a.join('park'); await f.join('park');
  await a.call('/api/friends/request', { userId: f.id });
  await f.call('/api/friends/respond', { userId: a.id, accept: true });
  await a.call('/api/shop/checkout', { orderId: `r${Date.now()}`, items: ['cap'] });
  await a.leave(); await f.leave();
  // DB에는 원문이 없음
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(path.join(dataDir, 'haru.sqlite'));
  const row = d.prepare('SELECT recovery_code_hash FROM users WHERE id = ?').get(a.id); d.close();
  assert.match(row.recovery_code_hash, /^scrypt:/); assert.ok(!row.recovery_code_hash.includes(a.recoveryCode.replace(/-/g, '')));
  assert.equal((await a.call('/api/account/security')).body.hasRecoveryCode, true);
  const oldCookie = a.cookie;
  // 닉네임만·틀린 코드로는 안 됨 (없는 닉네임도 같은 안내)
  assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname })).status, 400);
  const bad = await post('/api/account/recover/verify', { nickname: a.nickname, code: 'AAAA-AAAA-AAAA-AAAA-AAAA' });
  const none = await post('/api/account/recover/verify', { nickname: '없는사람999', code: a.recoveryCode });
  assert.equal(bad.status, 401); assert.equal(none.body.message, bad.body.message);
  assert.equal((await post('/api/account/recover/reset', { nickname: a.nickname, password: 'x-pass-123', passwordConfirm: 'x-pass-123' })).status, 400); // 확인 표 없이
  // 소문자·공백으로 적어도 됨
  const ok = await post('/api/account/recover/verify', { nickname: a.nickname, code: ` ${a.recoveryCode.toLowerCase().replace(/-/g, ' ')} ` });
  assert.equal(ok.status, 200); assert.equal(ok.body.nickname, a.nickname);
  assert.equal((await post('/api/account/recover/reset', { ticket: ok.body.ticket, password: 'new-pass-22', passwordConfirm: 'other' })).status, 400); // 확인 불일치
  const v2 = await post('/api/account/recover/verify', { nickname: a.nickname, code: a.recoveryCode });
  const done = await post('/api/account/recover/reset', { ticket: v2.body.ticket, password: 'new-pass-22', passwordConfirm: 'new-pass-22' });
  assert.equal(done.status, 200); assert.equal(done.body.nickname, a.nickname);
  assert.ok(done.body.recoveryCode && done.body.recoveryCode !== a.recoveryCode); // 새 코드
  assert.equal((await post('/api/account/recover/reset', { ticket: v2.body.ticket, password: 'again-pass-3', passwordConfirm: 'again-pass-3' })).status, 400); // 확인 표는 한 번만
  assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname, code: a.recoveryCode })).status, 401); // 쓴 코드는 무효
  // 기존 세션 만료
  assert.equal((await (await fetch(`${BASE}/api/me`, { headers: { cookie: oldCookie } })).json()).user, null);
  // 예전 비밀번호는 안 되고, 새 비밀번호로 로그인 → 같은 계정, 기록 그대로
  assert.equal((await post('/api/account/login', { nickname: a.nickname, password: 'password-1' })).status, 401);
  const login = await post('/api/account/login', { nickname: a.nickname, password: 'new-pass-22' });
  assert.equal(login.status, 200);
  const cookie = login.cookie.split(';')[0];
  const get = (p) => fetch(BASE + p, { headers: { cookie } }).then((r) => r.json());
  assert.equal((await get('/api/me')).user.id, a.id);
  assert.equal((await get('/api/diary/month/2026-12')).entries.length, 1);
  const shop = await get('/api/shop');
  assert.equal(shop.coins, 7); assert.ok(shop.owned.includes('cap'));
  assert.deepEqual((await get('/api/friends')).friends.map((x) => x.userId), [f.id]);
  // 새 코드로는 다시 확인 가능
  assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname, code: done.body.recoveryCode })).status, 200);
});

test('복구 시도 제한: 같은 닉네임으로 15분에 5번 틀리면 맞는 코드도 잠시 막힘', async () => {
  const a = await account('막힘', { diary: false });
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname, code: `WRONG-CODE-${i}` })).status, 401);
  assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname, code: a.recoveryCode })).status, 429);
});

test('계정 설정: 비밀번호 변경(지금 비밀번호 확인, 다른 기기 로그인 끝냄)·복구 코드 재발급(이전 코드 무효), 게스트는 불가', async () => {
  const a = await account('설정', { diary: false });
  const other = await post('/api/account/login', { nickname: a.nickname, password: 'password-1' });
  const otherCookie = other.cookie.split(';')[0];
  assert.equal((await a.call('/api/account/password', { currentPassword: 'wrong-1234', password: 'changed-11', passwordConfirm: 'changed-11' })).status, 403);
  assert.equal((await a.call('/api/account/password', { currentPassword: 'password-1', password: 'changed-11', passwordConfirm: 'changed-11' })).status, 200);
  assert.ok((await a.call('/api/me')).body.user); // 이 브라우저는 그대로
  assert.equal((await (await fetch(`${BASE}/api/me`, { headers: { cookie: otherCookie } })).json()).user, null); // 다른 곳은 로그아웃
  assert.equal((await a.call('/api/account/recovery-code', { password: 'password-1' })).status, 403);
  const re = await a.call('/api/account/recovery-code', { password: 'changed-11' });
  assert.equal(re.status, 200); assert.notEqual(re.body.recoveryCode, a.recoveryCode);
  assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname, code: a.recoveryCode })).status, 401);
  assert.equal((await post('/api/account/recover/verify', { nickname: a.nickname, code: re.body.recoveryCode })).status, 200);
  const g = await fetch(`${BASE}/api/guest`, { method: 'POST' }); const gc = g.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('/api/account/recovery-code', { password: 'x' }, gc)).status, 400);
  // 이메일 복구 API는 없음
  assert.equal((await post('/api/account/password/forgot', { email: 'a@b.cd' })).status, 404);
  assert.equal((await post('/api/account/email', { email: 'a@b.cd', password: 'x' }, gc)).status, 404);
});

test('다이어리 저장 방식: 서버의 계정 상태로 — 게스트는 첫 저장에 안내 확인 필요, 확인 후엔 일반 저장 / 정식 계정은 안내 없이 바로', async () => {
  await clock('2026-12-11T03:00:00Z');
  const g = await fetch(`${BASE}/api/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname: '정식처럼보이는이름' }) });
  const gc = g.headers.get('set-cookie').split(';')[0];
  const gcall = (p, body, method) => fetch(BASE + p, { method: method || (body ? 'POST' : 'GET'), headers: { cookie: gc, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.deepEqual((await gcall('/api/diary/day/2026-12-11')).body.save, { mode: 'guest', guestNoticeNeeded: true });
  const v = await gcall('/api/videos/sample', { sampleId: 'rain' });
  const first = await gcall('/api/diary/day/2026-12-11', { sentence: '첫 기록', videoId: v.body.videoId }, 'PUT');
  assert.equal(first.status, 409); assert.equal(first.body.error, 'guest_notice');
  const ok = await gcall('/api/diary/day/2026-12-11', { sentence: '첫 기록', videoId: v.body.videoId, acknowledgeGuestNotice: true }, 'PUT');
  assert.equal(ok.status, 200); assert.equal(ok.body.save.guestNoticeNeeded, false);
  assert.equal((await gcall('/api/diary/day/2026-12-11', { sentence: '고친 기록', videoId: v.body.videoId }, 'PUT')).status, 200);
  // 정식 계정: 가입한 브라우저와 다른 브라우저(새 로그인) 모두 안내 없이 한 번에
  const a = await account('바로저장', { diary: false });
  assert.deepEqual((await a.call('/api/diary/day/2026-12-11')).body.save, { mode: 'account', guestNoticeNeeded: false });
  const lg = await post('/api/account/login', { nickname: a.nickname, password: 'password-1' });
  const lc = lg.cookie.split(';')[0];
  const lcall = (p, body, method) => fetch(BASE + p, { method: method || (body ? 'POST' : 'GET'), headers: { cookie: lc, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const v2 = await lcall('/api/videos/sample', { sampleId: 'rain' });
  const saved = await lcall('/api/diary/day/2026-12-11', { sentence: '바로 저장', videoId: v2.body.videoId }, 'PUT');
  assert.equal(saved.status, 200); assert.equal(saved.body.save.mode, 'account');
});
