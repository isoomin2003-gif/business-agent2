// 귓속말: 세 계정 — 각자 방에 있는 친구 둘의 대화, 같은 옥상의 제삼자에게는 아무것도 안 보임, 끝나는 규칙
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';

const PORT = 4600 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-whisper-'));
let proc;
const opened = [];
before(async () => {
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ALLOW_TEST_CLOCK: '1', OPENROUTER_API_KEY: '', DATABASE_URL: process.env.TEST_DATABASE_URL || '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', PRESENCE_GRACE_MS: '200' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { opened.forEach((s) => s.close()); proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function person(name) {
  const r = await fetch(`${BASE}/api/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname: name }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const { user } = await r.json();
  const s = ioc(BASE, { extraHeaders: { cookie }, transports: ['websocket'] });
  opened.push(s);
  await new Promise((res) => s.on('connect', res));
  const got = []; // 이 사람이 받은 모든 이벤트
  s.onAny((ev, data) => got.push({ ev, data }));
  const emit = (ev, data) => new Promise((res) => s.emit(ev, data, res));
  const call = (p, body) => fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then((x) => x.json());
  const wait = async (ev, pred = () => true, ms = 2000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { const hit = got.find((g) => g.ev === ev && pred(g.data)); if (hit) return hit.data; await sleep(20); }
    throw new Error(`${name}: ${ev} 안 옴`);
  };
  return { name, id: user.id, s, got, emit, call, wait, cookie, join: (place) => emit('join', { place }), leave: () => emit('leave', {}) };
}
/** 귓속말을 열기: from이 요청 → to가 수락 → 두 사람 모두 open */
async function openWhisper(from, to) {
  from.got.length = 0; to.got.length = 0; // 예전 대화의 신호와 섞이지 않게
  const r = await from.emit('whisper:request', { userId: to.id });
  assert.equal(r.ok, true, r.message);
  const inc = await to.wait('whisper:incoming', (d) => d.reqId === r.reqId);
  assert.equal(inc.from.nickname, from.name);
  assert.equal((await to.emit('whisper:respond', { reqId: r.reqId, accept: true })).ok, true);
  const a = await from.wait('whisper:open', (d) => d.peer.userId === to.id);
  await to.wait('whisper:open', (d) => d.id === a.id);
  return a.id;
}

test('각자 방에 있는 친구 둘이 귓속말, 같은 옥상의 제삼자에게는 내용·말풍선이 가지 않음, 장소를 옮겨도 이어짐', async () => {
  const a = await person('다정한토끼'), b = await person('조용한여우'), c = await person('엿듣는곰');
  // a·b 친구 맺기 (같은 장소에서 신청 → 수락) 후 각자 방으로
  await a.join('rooftop'); await b.join('rooftop');
  await a.call('/api/friends/request', { userId: b.id }); await b.call('/api/friends/respond', { userId: a.id, accept: true });
  await a.leave(); await b.leave();
  await c.join('rooftop');
  const id = await openWhisper(a, b); // 둘 다 자기 방
  c.got.length = 0;
  assert.equal((await a.emit('whisper:say', { id, text: '방에서 보내는 귓속말' })).ok, true);
  assert.equal((await b.wait('whisper:msg')).text, '방에서 보내는 귓속말');
  await a.wait('whisper:msg'); // 보낸 사람 창에도
  // 셋이 같은 옥상: 귓속말은 여전히 둘에게만
  await a.join('rooftop'); await b.join('rooftop');
  await sleep(100); c.got.length = 0;
  assert.equal((await b.emit('whisper:say', { id, text: '옥상 비밀 이야기' })).ok, true);
  await a.wait('whisper:msg', (d) => d.text === '옥상 비밀 이야기');
  await sleep(300);
  assert.equal(c.got.filter((g) => /whisper|chat/.test(g.ev)).length, 0, JSON.stringify(c.got));
  assert.ok(!JSON.stringify(c.got).includes('옥상 비밀 이야기'));
  // 50자 제한
  assert.equal((await a.emit('whisper:say', { id, text: '가'.repeat(51) })).ok, false);
  // 친구끼리는 옥상 → 상점 → 방으로 옮겨도 이어짐
  await a.join('shop'); await b.leave();
  await sleep(550); // 같은 사람은 0.5초에 한 번까지
  const r80 = await a.emit('whisper:say', { id, text: '상점에서도 들려?' }); assert.equal(r80.ok, true, JSON.stringify(r80) + JSON.stringify(a.got.filter((g) => /whisper/.test(g.ev)).slice(-3)));
  assert.equal((await b.wait('whisper:msg', (d) => d.text === '상점에서도 들려?')).text, '상점에서도 들려?');
  // 끝내기 → 양쪽 창 닫힘
  await a.emit('whisper:end', { id });
  assert.equal((await b.wait('whisper:closed', (d) => d.id === id)).reason, 'ended');
  await a.wait('whisper:closed', (d) => d.id === id);
  assert.equal((await a.emit('whisper:say', { id, text: '끝난 뒤' })).ok, false);
  await a.leave(); await c.leave();
});

test('친구가 아닌 사람: 같은 옥상·상점에서만 요청, 한 명이 장소를 떠나면 종료 / 공원에서는 요청을 보내지도 받지도 못함 / 공원에 들어가거나 로그아웃하면 닫힘', async () => {
  const a = await person('상점손님'), c = await person('처음본사람'), f = await person('친구사이');
  // 다른 장소면 친구가 아닌 사람에게 요청 불가
  await a.join('shop'); await c.join('rooftop');
  assert.equal((await a.emit('whisper:request', { userId: c.id })).ok, false);
  await c.join('shop');
  let id = await openWhisper(a, c);
  await c.join('rooftop'); // 한 명이 상점을 떠남
  assert.equal((await a.wait('whisper:closed', (d) => d.id === id)).reason, 'left');
  // 공원: 받는 사람이 공원에 있으면 요청 불가, 보내는 사람이 공원이어도 불가
  await a.join('park'); await f.join('park');
  await a.call('/api/friends/request', { userId: f.id }); await f.call('/api/friends/respond', { userId: a.id, accept: true });
  assert.equal((await a.emit('whisper:request', { userId: f.id })).ok, false);
  await a.leave();
  const toPark = await a.emit('whisper:request', { userId: f.id });
  assert.equal(toPark.ok, false); assert.match(toPark.message, /공원/);
  // 친구 귓속말 중 한 명이 공원에 들어가면 양쪽 닫힘
  await f.leave();
  id = await openWhisper(a, f);
  await f.join('park');
  assert.equal((await a.wait('whisper:closed', (d) => d.id === id)).reason, 'park');
  await f.wait('whisper:closed', (d) => d.id === id);
  // 로그아웃하면 닫힘
  await f.leave();
  id = await openWhisper(f, a);
  await fetch(`${BASE}/api/account/logout`, { method: 'POST', headers: { cookie: a.cookie } });
  const cl = await f.wait('whisper:closed', (d) => d.id === id);
  assert.equal(cl.reason, 'logout', JSON.stringify(f.got.filter((g) => /whisper/.test(g.ev)).slice(-4)));
});
