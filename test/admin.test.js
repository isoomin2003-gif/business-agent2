// 관리자 페이지: 권한(ADMIN_USER_IDS의 정식 계정만, 나머지는 404), 이용 현황, 개인 정보 비노출, 회원 검색·이용 정지/해제
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';

const PORT = 4400 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-admin-'));
let proc;
const sockets = [];
async function startServer(adminIds = '') {
  proc?.kill();
  if (proc) await new Promise((r) => proc.once('exit', r));
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_KEY: 'demo-key', ADMIN_USER_IDS: adminIds, ALLOW_TEST_CLOCK: '1', OPENROUTER_API_KEY: '', TAVILY_API_KEY: '', DATABASE_URL: process.env.TEST_DATABASE_URL || '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', PRESENCE_GRACE_MS: '100' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) { try { await fetch(`${BASE}/healthz`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
}
before(() => startServer(''));
after(() => { sockets.forEach((s) => s.close()); proc?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let seq = 0;
async function person({ register = true, nick = '회원' } = {}) {
  const r = await fetch(`${BASE}/api/guest`, { method: 'POST' });
  let cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (p, body, method = body ? 'POST' : 'GET', headers = {}) => {
    const x = await fetch(BASE + p, { method, headers: { cookie, 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = x.headers.get('set-cookie'); if (sc && sc.startsWith('haru_guest=') && !sc.startsWith('haru_guest=;')) cookie = sc.split(';')[0];
    const text = await x.text();
    let json = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: x.status, body: json, text, type: x.headers.get('content-type') || '' };
  };
  const nickname = `${nick}${++seq}`;
  if (register) assert.equal((await call('/api/account/register', { nickname, password: 'password-1', passwordConfirm: 'password-1' })).status, 200);
  const me = (await call('/api/me')).body.user;
  const p = { id: me.id, nickname: me.nickname, call, get cookie() { return cookie; } };
  p.admin = (q, body, method) => call(`/api/manage${q}`, body, method, { 'X-Haru-Admin': '1' });
  return p;
}
const anon = (p) => fetch(BASE + p).then(async (r) => ({ status: r.status, text: await r.text() }));

let A, B, G;
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
test('관리자를 정하기 전: /admin은 정식 계정에게만 자기 ID를 알려 주고, 게스트·로그인 안 한 사람에게는 없는 주소', async () => {
  A = await person({ nick: '운영자' }); B = await person({ nick: '회원' }); G = await person({ register: false });
  assert.equal((await anon('/admin')).status, 404);
  assert.equal((await G.call('/admin')).status, 404);
  const setup = await A.call('/admin');
  assert.equal(setup.status, 200); assert.match(setup.text, new RegExp(A.id)); assert.match(setup.text, /ADMIN_USER_IDS/);
  assert.equal((await A.admin('/overview')).status, 404); // 아직 관리자 아님
});

test('ADMIN_USER_IDS의 계정만: 페이지·스크립트·API 모두 열림, 다른 사람은 설정 화면도 없이 404', async () => {
  await startServer(A.id);
  for (const p of ['/admin', '/admin/admin.js', '/admin/admin.css']) {
    assert.equal((await anon(p)).status, 404, p);
    assert.equal((await B.call(p)).status, 404, p);
    assert.equal((await G.call(p)).status, 404, p);
  }
  assert.doesNotMatch((await B.call('/admin')).text, /ADMIN_USER_IDS|운영자|관리자/);
  const page = await A.call('/admin');
  assert.equal(page.status, 200); assert.match(page.type, /html/); assert.match(page.text, /관리자/);
  assert.equal((await A.call('/admin/admin.js')).status, 200);
  // 일반 화면(공개 파일)에는 관리자 메뉴·주소가 없음
  for (const f of ['/', '/js/main.js']) assert.doesNotMatch((await anon(f)).text, /\/admin|api\/manage/);
  // API: 관리자가 아니면 404, 관리자라도 관리자 화면 머리글이 없으면 거절
  assert.equal((await B.admin('/overview')).status, 404);
  assert.equal((await B.admin(`/users/${A.id}/suspend`, {})).status, 404);
  assert.equal((await A.call('/api/manage/overview')).status, 400);
  assert.equal((await A.admin('/overview')).status, 200);
  // 발표용 시연 기능(ADMIN_KEY)은 그대로
  assert.equal((await fetch(`${BASE}/api/admin/check`, { headers: { 'x-admin-key': 'demo-key' } })).status, 200);
});

test('이용 현황·API 현황: 회원·게스트·오늘 방문·장소별 접속자·다이어리·신문 수, 개인 내용은 응답에 없음', async () => {
  const v = await B.call('/api/videos/sample', { sampleId: 'rain' });
  const SECRET = '아무도모르는비밀문장';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  assert.equal((await B.call(`/api/diary/day/${today}`, { sentence: SECRET, videoId: v.body.videoId }, 'PUT')).status, 200);
  const s = ioc(BASE, { extraHeaders: { cookie: B.cookie }, transports: ['websocket'] }); sockets.push(s);
  await new Promise((r) => s.on('connect', r));
  assert.equal((await new Promise((r) => s.emit('join', { place: 'shop' }, r))).ok, true);
  await sleep(100);
  const o = (await A.admin('/overview')).body;
  assert.equal(o.users.members, 2); assert.equal(o.users.guests, 1);
  assert.ok(o.users.visitedToday >= 3);
  assert.equal(o.diaries, 1);
  assert.equal(o.newspapers.published, 0);
  assert.equal(o.online.places.shop, 1); assert.ok(o.online.total >= 1);
  const sv = await A.admin('/services');
  assert.equal(sv.status, 200);
  assert.equal(sv.body.tavily.limit - sv.body.tavily.used, sv.body.tavily.remaining);
  assert.equal(sv.body.openrouter.key.ok, false); // 키 없음 → 조회하지 않음 (비용 없음)
  assert.equal(sv.body.daily.length, 14);
  const users = await A.admin(`/users?q=${encodeURIComponent('회원')}`);
  assert.deepEqual(users.body.users.map((u) => u.nickname), [B.nickname]);
  assert.deepEqual(Object.keys(users.body.users[0]).sort(), ['admin', 'createdAt', 'id', 'lastSeenAt', 'nickname', 'registered', 'registeredAt', 'suspendedAt']);
  for (const r of [o, sv.body, users.body, (await A.admin('/users')).body]) {
    const j = JSON.stringify(r);
    assert.ok(!j.includes(SECRET) && !j.includes(v.body.videoId) && !/password|token|recovery/i.test(j), '개인 내용·비밀값 없음');
  }
  // 검색어의 % _ 는 글자 그대로
  assert.equal((await A.admin(`/users?q=${encodeURIComponent('%')}`)).body.total, 0);
  s.close();
});

test('이용 정지: 바로 접속 끊김·로그인 불가(비밀번호가 맞을 때만 정지 안내), 기록은 그대로, 해제하면 다시 이용 / 관리자는 정지 불가', async () => {
  const s = ioc(BASE, { extraHeaders: { cookie: B.cookie }, transports: ['websocket'] }); sockets.push(s);
  await new Promise((r) => s.on('connect', r));
  const gone = new Promise((r) => s.on('disconnect', r));
  const r = await A.admin(`/users/${B.id}/suspend`, {});
  assert.equal(r.status, 200); assert.ok(r.body.suspendedAt);
  await gone;
  assert.deepEqual((await B.call('/api/me')).body, { user: null, suspended: true });
  assert.equal((await B.call(`/api/diary/day/${TODAY}`)).status, 403);
  const login = (pw) => fetch(`${BASE}/api/account/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname: B.nickname, password: pw }) });
  assert.equal((await login('wrong-pass')).status, 401);
  const blocked = await login('password-1');
  assert.equal(blocked.status, 403); assert.equal((await blocked.json()).error, 'suspended');
  assert.ok((await A.admin('/users')).body.users.find((u) => u.id === B.id).suspendedAt);
  assert.equal((await A.admin('/overview')).body.users.suspended, 1);
  // 해제 → 같은 세션으로 다시, 기록 그대로
  assert.equal((await A.admin(`/users/${B.id}/unsuspend`, {})).status, 200);
  assert.equal((await B.call('/api/me')).body.user.id, B.id);
  assert.equal((await login('password-1')).status, 200);
  assert.equal((await B.call(`/api/diary/day/${TODAY}`)).body.entry.sentence, '아무도모르는비밀문장');
  // 관리자 자신·없는 회원
  assert.equal((await A.admin(`/users/${A.id}/suspend`, {})).status, 400);
  assert.equal((await A.admin('/users/nope/suspend', {})).status, 404);
});

test('공지사항: 관리자만 쓰기·고치기·삭제, 사용자에게는 게시된 것만(고정 → 최신순), 읽음 표시는 계정별', async () => {
  // 관리자가 아니면 공지 관리 API도 없는 주소
  assert.equal((await B.admin('/notices')).status, 404);
  assert.equal((await B.admin('/notices', { title: 't', body: 'b', published: true })).status, 404);
  assert.equal((await G.admin('/notices', { title: 't', body: 'b', published: true })).status, 404);
  assert.equal((await A.call('/api/manage/notices', { title: 't', body: 'b' })).status, 400); // 관리자 화면 머리글 없음
  // 길이·빈 값 검사
  assert.equal((await A.admin('/notices', { title: '', body: '내용' })).status, 400);
  assert.equal((await A.admin('/notices', { title: '가'.repeat(61), body: '내용' })).status, 400);
  assert.equal((await A.admin('/notices', { title: '제목', body: '가'.repeat(2001) })).status, 400);

  const draft = (await A.admin('/notices', { title: '아직 비밀', body: '임시 저장', published: false })).body.id;
  const first = (await A.admin('/notices', { title: '첫 공지', body: '<script>alert(1)</script>\n둘째 줄', published: true })).body.id;
  await sleep(5);
  const imp = (await A.admin('/notices', { title: '중요 공지', body: '꼭 읽어 주세요', important: true, published: true })).body.id;
  await sleep(5);
  const pin = (await A.admin('/notices', { title: '고정 공지', body: '맨 위', pinned: true, published: true })).body.id;

  // 로그인 안 한 사람도 목록은 봄 (읽음 표시 없음), 임시 저장은 안 보임
  const pub = JSON.parse((await anon('/api/notices')).text);
  assert.deepEqual(pub.notices.map((n) => n.id), [pin, imp, first]);
  assert.equal(pub.notices[0].read, undefined);
  assert.equal(pub.notices[2].body, '<script>alert(1)</script>\n둘째 줄'); // 글자 그대로 저장 (화면에서 이스케이프)
  assert.ok(!JSON.stringify(pub).includes(draft));

  let mine = (await B.call('/api/notices')).body;
  assert.equal(mine.unread, 3); assert.ok(mine.notices.every((n) => n.read === false));
  // 읽음: 게시된 것만, 다른 계정에는 영향 없음
  assert.equal((await B.call('/api/notices/read', { ids: [imp, draft, 'nope'] })).body.marked, 1);
  mine = (await B.call('/api/notices')).body;
  assert.equal(mine.unread, 2); assert.equal(mine.notices.find((n) => n.id === imp).read, true);
  assert.equal((await G.call('/api/notices')).body.unread, 3);
  assert.equal((await anon('/api/notices/read')).status, 404); // GET은 없음
  assert.equal((await fetch(`${BASE}/api/notices/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"ids":[]}' })).status, 401);

  // 고치기: 게시일·읽음 표시는 그대로 / 내리면 사용자에게 안 보임
  const before = (await A.admin('/notices')).body.notices.find((n) => n.id === imp);
  assert.equal(before.reads, 1);
  await sleep(5);
  assert.equal((await A.admin(`/notices/${imp}`, { title: '중요 공지(수정)', body: '꼭 읽어 주세요!', important: true, published: true }, 'PUT')).status, 200);
  const after1 = (await A.admin('/notices')).body.notices.find((n) => n.id === imp);
  assert.equal(after1.publishedAt, before.publishedAt); assert.equal(after1.reads, 1); assert.equal(after1.title, '중요 공지(수정)');
  assert.equal((await A.admin(`/notices/${pin}`, { title: '고정 공지', body: '맨 위', pinned: true, published: false }, 'PUT')).status, 200);
  assert.ok(!(await B.call('/api/notices')).body.notices.some((n) => n.id === pin));
  // 임시 저장을 게시하면 그때 게시일이 정해짐
  assert.equal((await A.admin(`/notices/${draft}`, { title: '이제 공개', body: '게시', published: true }, 'PUT')).status, 200);
  assert.equal((await B.call('/api/notices')).body.notices[0].id, draft);
  // 삭제 (읽음 기록도 함께)
  assert.equal((await A.admin(`/notices/${imp}`, null, 'DELETE')).status, 200);
  assert.equal((await A.admin(`/notices/${imp}`, null, 'DELETE')).status, 404);
  assert.ok(!(await B.call('/api/notices')).body.notices.some((n) => n.id === imp));
  assert.equal((await B.admin(`/notices/${first}`, null, 'DELETE')).status, 404); // 일반 회원은 못 지움
  assert.ok((await B.call('/api/notices')).body.notices.some((n) => n.id === first));
});
