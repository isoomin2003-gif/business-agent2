// 낮과 밤: 천문연 출몰시각 조회·저장, 조회 실패 시 저장값, 저장값도 없으면 서울 좌표 계산
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';

const PORT = 4700 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-sky-'));
let proc, mock, mode = 'ok';
const asked = [];
const xml = (d) => `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header><body><items><item><civile>1742  </civile><civilm>0703  </civilm><locdate>${d}</locdate><location>서울</location><sunrise>0732  </sunrise><sunset>1713  </sunset></item></items></body></response>`;
before(async () => {
  mock = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    asked.push({ locdate: u.searchParams.get('locdate'), location: u.searchParams.get('location'), key: u.searchParams.get('serviceKey') });
    if (mode === 'fail') { res.writeHead(503); return res.end('down'); }
    res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(xml(u.searchParams.get('locdate')));
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ALLOW_TEST_CLOCK: '1', OPENROUTER_API_KEY: '', DATABASE_URL: process.env.TEST_DATABASE_URL || '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '',
      KASI_SERVICE_KEY: 'test-key', STAR_MIN_SEC: '1', STAR_MAX_SEC: '1', KASI_API_URL: `http://127.0.0.1:${mock.address().port}/RiseSetInfoService/getAreaRiseSetInfo` },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc?.kill(); mock?.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
const kst = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(11, 16);
const sky = (d) => fetch(`${BASE}/api/sky?date=${d}`).then((r) => r.json());

test('천문연 값을 서울·날짜로 조회해 한국 시간 기준으로 저장하고, 모두에게 같은 값', async () => {
  const s = await sky('2026-12-04');
  assert.equal(s.today.source, 'kasi');
  assert.deepEqual([kst(s.today.civilDawn), kst(s.today.sunrise), kst(s.today.sunset), kst(s.today.civilDusk)], ['07:03', '07:32', '17:13', '17:42']);
  assert.ok(asked.some((a) => a.locdate === '20261204' && a.location === '서울' && a.key === 'test-key'));
  assert.equal(s.tomorrow.date, '2026-12-05');
  assert.equal(typeof s.serverNow, 'number');
});

test('조회가 실패하면 저장해 둔 그 날짜의 값, 그것도 없으면 서울 좌표로 계산', async () => {
  mode = 'fail';
  const n = asked.length;
  const saved = await sky('2026-12-04'); // 이미 저장된 천문연 값 → 다시 묻지 않음
  assert.equal(saved.today.source, 'kasi'); assert.equal(kst(saved.today.sunrise), '07:32');
  const calc = await sky('2027-03-20'); // 저장값 없음 + 조회 실패 → 계산
  assert.ok(asked.length > n); // 조회는 시도함
  assert.equal(calc.today.source, 'calc');
  assert.deepEqual([kst(calc.today.sunrise), kst(calc.today.sunset)], ['06:37', '18:43']);
  assert.ok(Date.parse(calc.today.civilDawn) < Date.parse(calc.today.sunrise) && Date.parse(calc.today.sunset) < Date.parse(calc.today.civilDusk));
});

test('별똥별은 서울의 밤(저녁 시민박명 끝 ~ 아침 시민박명 전)에만 저절로 지나감', async () => {
  mode = 'ok';
  const res = await fetch(`${BASE}/api/guest`, { method: 'POST' });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const s = await new Promise((r) => { const x = ioc(BASE, { extraHeaders: { cookie }, transports: ['websocket'] }); x.on('connect', () => r(x)); });
  await new Promise((r) => s.emit('join', { place: 'rooftop' }, r));
  let n = 0; s.on('star', () => { n++; });
  const clock = (at) => fetch(`${BASE}/api/test/clock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ at }) });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (const at of ['2026-12-04T12:00:00+09:00', '2026-12-04T17:20:00+09:00', '2026-12-04T07:10:00+09:00']) { // 낮 · 노을(일몰 뒤 박명) · 아침 박명
      await clock(at); n = 0; await wait(2600);
      assert.equal(n, 0, `${at}에는 별똥별이 없어야 함`);
    }
    for (const at of ['2026-12-04T22:00:00+09:00', '2026-12-05T03:00:00+09:00']) { // 밤 · 새벽(박명 전)
      await clock(at); n = 0; await wait(2600);
      assert.ok(n >= 1, `${at}에는 별똥별이 지나가야 함`);
    }
  } finally { s.close(); await fetch(`${BASE}/api/test/clock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: true }) }); }
});
