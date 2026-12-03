// 메일 발송(Brevo): 모의 Brevo 서버로 실제 요청 모양 확인 — api-key 헤더, 보내는 사람(이름·주소), 받는 사람, 본문 링크(PUBLIC_URL)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4500 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-mail-'));
let proc, mock, fail = false;
const got = [];
before(async () => {
  mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      got.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      res.writeHead(fail ? 400 : 201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fail ? { code: 'invalid_parameter', message: 'sender is not valid' } : { messageId: '<test-1@smtp-relay.mailin.fr>' }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: {
      ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ALLOW_TEST_CLOCK: '', MAIL_OUTBOX: '', OPENROUTER_API_KEY: '', DATABASE_URL: '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '',
      BREVO_API_KEY: 'test-brevo-key', BREVO_API_URL: `http://127.0.0.1:${mock.address().port}/v3/smtp/email`, RESEND_API_KEY: 'should-not-be-used',
      MAIL_FROM: '하루 한 장 <sender@example.com>', PUBLIC_URL: 'https://haru.example',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc?.kill(); mock?.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('Brevo로 복구 이메일 인증 메일: 키·보내는 사람·받는 사람·링크, 실패하면 sent:false', async () => {
  const g = await fetch(`${BASE}/api/guest`, { method: 'POST' });
  const cookie = g.headers.get('set-cookie').split(';')[0];
  const call = (p, body) => fetch(BASE + p, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.equal((await call('/api/account/register', { nickname: `메일점검${Date.now() % 1000}`, password: 'password-1', passwordConfirm: 'password-1' })).status, 200);
  const r = await call('/api/account/email', { email: 'Someone@Example.com', password: 'password-1' });
  assert.equal(r.status, 200); assert.equal(r.body.sent, true);
  assert.equal(got.length, 1);
  const m = got[0];
  assert.equal(m.url, '/v3/smtp/email');
  assert.equal(m.headers['api-key'], 'test-brevo-key'); // Resend가 아니라 Brevo로
  assert.deepEqual(m.body.sender, { name: '하루 한 장', email: 'sender@example.com' });
  assert.deepEqual(m.body.to, [{ email: 'someone@example.com' }]);
  assert.match(m.body.subject, /복구 이메일 인증/);
  assert.match(m.body.textContent, /^[\s\S]*https:\/\/haru\.example\/\?verify=[A-Za-z0-9_-]{20,}/);
  // 같은 계정은 1분에 한 통 (제한 그대로)
  assert.equal((await call('/api/account/email', { email: 'other@example.com', password: 'password-1' })).status, 429);
  // Brevo가 거절하면(예: 인증 안 된 발신자) 앱은 sent:false로 알려 줌 — 다른 계정으로
  fail = true;
  const g2 = await fetch(`${BASE}/api/guest`, { method: 'POST' });
  const c2 = g2.headers.get('set-cookie').split(';')[0];
  const call2 = (p, body) => fetch(BASE + p, { method: 'POST', headers: { cookie: c2, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.equal((await call2('/api/account/register', { nickname: `메일실패${Date.now() % 1000}`, password: 'password-1', passwordConfirm: 'password-1' })).status, 200);
  const r3 = await call2('/api/account/email', { email: 'third@example.com', password: 'password-1' });
  assert.equal(r3.status, 200); assert.equal(r3.body.sent, false);
  assert.equal(got.length, 2);
});
