// AI와 나누는 짧은 대화 + 나만의 주간신문: 주차(한국 시간 일~토), 하루 질문 수, 건너뛰기, 일요일 18시 발행, 빠진 호 복구, 월별 배치
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockOpenRouter } from './mock-openrouter.js';
import { startMockWiki } from './mock-wiki.js';
import { startMockTavily } from './mock-tavily.js';
import { startMockOpenverse } from './mock-openverse.js';
import { weekStartOf, issueDateOf, publishAtOf, kstDate } from '../server/kst.js';

const PORT = 4500 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-news-'));
const orLog = path.join(dataDir, 'or.log');
let proc, orr, wiki, tav, ov;

before(async () => {
  orr = await startMockOpenRouter(0, orLog);
  wiki = await startMockWiki();
  tav = await startMockTavily();
  ov = await startMockOpenverse();
  proc = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_KEY: '', DATABASE_URL: '', SUPABASE_URL: '', OPENROUTER_API_KEY: 'k', OPENROUTER_BASE_URL: `${orr.url}/api/v1`, WIKI_API_KO: wiki.url, WIKI_API_EN: wiki.url, WIKI_API_COMMONS: wiki.url, TAVILY_API_URL: tav.url, TAVILY_API_KEY: 'tvly-test', WEB_SEARCH_PROVIDER: 'tavily', OPENVERSE_BASE_URL: ov.url, ALLOW_TEST_CLOCK: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
after(() => { proc?.kill(); orr?.close(); wiki?.close(); tav?.close(); ov?.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const clock = (at) => fetch(`${BASE}/api/test/clock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ at }) });
async function guest(nickname) {
  const r = await fetch(`${BASE}/api/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nickname ? { nickname } : {}) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (p, method = 'GET', body) => { const x = await fetch(BASE + p, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, body: await x.json() }; };
  return { call, today: () => call('/api/chat/today'), answer: (text) => call('/api/chat/answer', 'POST', { text }), more: () => call('/api/chat/more', 'POST'), skip: () => call('/api/chat/skip', 'POST'), news: () => call('/api/news?wait=20000') };
}
/** 그 시각(KST)에 대화 한 번: 질문 받고 답하기 */
async function talk(g, kst, answer) { await clock(`${kst}+09:00`); const q = await g.today(); assert.equal(q.body.status, 'ask'); return g.answer(answer); }

test('주차 계산: 한국 시간 일요일 0시 경계, 발행일과 월호', () => {
  assert.equal(weekStartOf(Date.parse('2026-11-28T23:59:00+09:00')), '2026-11-22'); // 토요일 밤
  assert.equal(weekStartOf(Date.parse('2026-11-29T00:00:00+09:00')), '2026-11-29'); // 일요일 0시 = 새 주
  assert.equal(weekStartOf(Date.parse('2026-11-29T17:59:00+09:00')), '2026-11-29'); // 일요일 18시 전 대화도 새 주(다음 호)
  assert.equal(kstDate(Date.parse('2026-11-28T15:30:00Z')), '2026-11-29'); // UTC 토요일 오후 = KST 일요일
  assert.equal(issueDateOf('2026-11-22'), '2026-11-29');
  assert.equal(new Date(publishAtOf('2026-11-22')).toISOString(), '2026-11-29T09:00:00.000Z'); // 일요일 18:00 KST
  assert.equal(issueDateOf('2024-11-24'), '2024-12-01'); // 토요일 11월 30일 → 다음 날 12월 1일 발행 = 12월호
});

test('대화: 그 주 첫 질문, 하루 최대 2개, 같은 날 다시 와도 상태 유지, 다음 질문은 내 말에서 이어짐', async () => {
  const a = await guest('하늘');
  await clock('2026-11-25T20:00:00+09:00'); // 수요일 처음 방문 → 수요일에 그 주 첫 질문
  const q1 = (await a.today()).body;
  assert.equal(q1.status, 'ask'); assert.equal(q1.weekStart, '2026-11-22'); assert.ok(q1.turns[0].greeting); assert.equal(q1.turns.length, 1);
  assert.equal((await a.more()).status, 409); // 답하기 전엔 두 번째 질문 없음
  const r1 = (await a.answer('할머니 집에서 듣던 옛날 노래가 생각나')).body;
  assert.equal(r1.status, 'answered');
  // 새로고침·책상 다시 누르기: 같은 질문과 답 그대로, 새 질문 생기지 않음
  const again = (await a.today()).body;
  assert.deepEqual(again.turns.map((t) => [t.seq, t.question, t.answer]), r1.turns.map((t) => [t.seq, t.question, t.answer]));
  const q2 = (await a.more()).body;
  assert.equal(q2.status, 'ask'); assert.equal(q2.turns.length, 2); assert.equal(q2.turns[1].greeting, '');
  assert.match(q2.turns[1].question, /할머니 집에서/); // 내가 한 말에서 이어지는 질문
  assert.equal((await a.answer('밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어')).body.status, 'done');
  assert.equal((await a.more()).status, 409); // 하루 최대 2개
  assert.equal((await a.today()).body.turns.length, 2);
  // 다음 날: 그 주의 대화에서 이어짐 (새 주제를 만들지 않음)
  await clock('2026-11-26T09:00:00+09:00');
  const next = (await a.today()).body;
  assert.match(next.turns[0].question, /밤에 호수에 비|할머니/);
});

test('오늘은 바로 쓰기: 건너뛰면 다시 와도 바로 다이어리, 그 주를 모두 건너뛰면 기사 없음', async () => {
  const b = await guest();
  await clock('2026-11-24T21:00:00+09:00');
  assert.equal((await b.today()).body.status, 'ask');
  assert.equal((await b.skip()).body.status, 'done');
  assert.equal((await b.today()).body.status, 'done');
  assert.equal((await b.answer('늦은 답')).status, 409);
  await clock('2026-11-29T18:00:00+09:00');
  assert.equal((await b.news()).body.total, 0);
});

test('토요일 밤과 일요일 아침 대화는 다른 주, 새 주의 첫 질문은 지난 주제와 다른 주제', async () => {
  const c = await guest();
  await talk(c, '2026-11-28T23:50:00', '밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어');
  await clock('2026-11-29T08:00:00+09:00');
  const sun = (await c.today()).body;
  assert.equal(sun.weekStart, '2026-11-29');
  const firsts = fs.readFileSync(orLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => /^\[대화-첫질문\]/.test(x.body.messages?.[0]?.content || ''));
  const lastCall = firsts.at(-1).body.messages[1].content;
  assert.match(lastCall, /최근 주제와 질문:\n- /); // 지난주 주제를 참고해서
  assert.equal(firsts.length >= 2, true); // 일요일 아침에 새 주의 첫 질문을 새로 만듦
});

test('발행: 일요일 17:59에는 안 보이고 18:00부터 보임, 출처·이유 포함, 다른 사람은 볼 수 없음, 검색어에 개인 정보 없음', async () => {
  const d = await guest('비밀닉네임');
  await talk(d, '2026-11-23T21:00:00', '밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어');
  await clock('2026-11-29T17:59:00+09:00');
  assert.equal((await d.news()).body.total, 0);
  await clock('2026-11-29T18:00:00+09:00');
  const n = (await d.news()).body;
  assert.equal(n.total, 1);
  const art = n.months[11][0];
  assert.equal(art.issueDate, '2026-11-29'); assert.equal(art.year, 2026);
  assert.ok(art.title && art.body && art.reason);
  // 한 줄 요약, 짧은 문단, 편집자 메모(대화한 요일), 대표 이미지(이용 조건이 확인된 사진 + 설명·출처)
  assert.ok(art.summary);
  assert.ok(art.body.split('\n\n').length >= 2);
  assert.match(art.reason, /월요일/); // 11/23(월) 대화
  // 대표 사진: 본문 장면으로 검색 → 이모지·세로·저해상도·공정 이용·관련 없는 사진은 빼고 장면과 맞는 사진, 캡션은 그 사진에 보이는 것
  assert.equal(art.image.v, 6);
  assert.match(art.image.page, /Shopping_street_at_dusk|Shopping%20street%20at%20dusk/);
  assert.equal(art.image.caption, '해 질 녘 간판에 불이 켜진 상가 거리');
  assert.equal(art.image.artist, 'Street Shooter'); assert.match(art.image.artistUrl, /^https:\/\/commons\.wikimedia\.org\/wiki\/User:/);
  assert.equal(art.image.license, 'CC BY-SA 4.0'); assert.ok(art.image.licenseUrl);
  assert.ok(wiki.queries.some((q) => q.startsWith('commons:city street at dusk')));
  assert.ok(art.sources.length >= 1 && art.sources.every((s) => /^https:\/\/(ko|en)\.wikipedia\.org\/wiki\//.test(s.url)));
  const e = await guest();
  assert.equal((await e.news()).body.total, 0);
  assert.ok(wiki.queries.length && wiki.queries.every((q) => !q.includes('비밀닉네임') && !q.includes('호수에 비친 불빛을 찍었는데')));
});

test('발행 시각에 접속하지 않은 사용자: 나중에 처음 들어왔을 때 읽을 수 있고, 여러 번 들어와도 한 번만 생김', async () => {
  const f = await guest();
  await talk(f, '2026-11-24T10:00:00', '할머니 집에서 듣던 옛날 노래가 생각나');
  await clock('2026-12-03T12:00:00+09:00'); // 발행 시각(11/29 18시)이 한참 지나서 처음 접속
  const [x, y] = await Promise.all([f.news(), f.news()]);
  assert.equal(x.body.total, 1); assert.equal(y.body.total, 1);
  await fetch(`${BASE}/api/test/catch-up`, { method: 'POST' });
  assert.equal((await f.news()).body.total, 1);
  const only = (await f.news()).body.months[11];
  assert.equal(only.length, 1);
  assert.equal(only[0].image, null); // 공정 이용(비자유) 이미지뿐이라 이미지 없이 발행
});

test('관심사가 모호하거나 출처가 없으면 그 주는 건너뜀', async () => {
  const g = await guest();
  await talk(g, '2026-11-25T10:00:00', '그냥 산책했어');
  const h = await guest();
  await talk(h, '2026-11-25T10:00:00', '출처없음 이야기');
  await clock('2026-11-29T18:00:00+09:00');
  assert.equal((await g.news()).body.total, 0);
  assert.equal((await h.news()).body.total, 0);
});

test('월호 배치: 다섯 번째 일요일, 월말(11/29 주 → 12월호), 여러 해의 같은 달은 같은 칸', async () => {
  const m = await guest();
  // 2026년 11월 일요일: 1, 8, 15, 22, 29 → 다섯 호 모두 11월
  for (const wed of ['2026-10-28', '2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25']) await talk(m, `${wed}T20:00:00`, '밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어');
  await talk(m, '2026-12-02T20:00:00', '밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어'); // 11/29 주 → 12/6 발행 = 12월호
  await talk(m, '2025-11-12T20:00:00', '할머니 집에서 듣던 옛날 노래가 생각나'); // 2025년 11월 16일 발행
  await clock('2026-11-29T18:00:00+09:00');
  let n = (await m.news()).body;
  assert.deepEqual(n.months[11].map((a) => a.issueDate), ['2026-11-29', '2026-11-22', '2026-11-15', '2026-11-08', '2026-11-01', '2025-11-16']);
  assert.equal(n.months[12].length, 0); // 12월 6일 18시 전
  await clock('2026-12-06T18:00:00+09:00');
  n = (await m.news()).body;
  assert.deepEqual(n.months[12].map((a) => a.issueDate), ['2026-12-06']);
});

test('이미 발행된 예전 호(요약·이미지 없음, 예전 방식으로 고른 이모지)를 가판대를 열 때 채움: 제목·본문은 그대로, 이용 조건이 확인된 이미지만', async () => {
  const o = await guest();
  await talk(o, '2026-10-07T20:00:00', '밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어'); // 10/11 발행
  await talk(o, '2026-10-14T20:00:00', '할머니 집에서 듣던 옛날 노래가 생각나'); // 10/18 발행 (트로트: 공정 이용 이미지뿐)
  await clock('2026-10-19T12:00:00+09:00');
  const before = (await o.news()).body.months[10];
  // 예전 방식으로 발행된 호처럼 요약·이미지를 비움
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(path.join(dataDir, 'haru.sqlite'));
  d.prepare("UPDATE newspapers SET summary = NULL, image = NULL WHERE issue_date = '2026-10-18'").run();
  // 예전 방식(출처 문서 안의 그림)으로 나무 이모지가 골라져 있던 호 → 새 방식으로 다시 고름
  d.prepare(`UPDATE newspapers SET summary = NULL, image = '{"url":"https://upload.wikimedia.org/x/Emojione_1F333.svg","page":"https://commons.wikimedia.org/wiki/File:Emojione_1F333.svg","kind":"illustration","caption":"해 질 녘 도시를 밝히는 건물 조명과 간판의 불빛"}' WHERE issue_date = '2026-10-11'`).run(); d.close();
  const after = (await o.news()).body.months[10];
  const byDate = Object.fromEntries(after.map((a) => [a.issueDate, a]));
  assert.ok(byDate['2026-10-11'].summary && byDate['2026-10-18'].summary);
  assert.match(byDate['2026-10-11'].image.page, /Shopping/); // 이모지 대신 장면과 맞는 사진
  assert.doesNotMatch(JSON.stringify(after), /Emojione/);
  assert.equal(byDate['2026-10-18'].image, null); // 쓸 수 있는 이미지가 없으면 이미지 없이
  for (const a of before) { assert.equal(byDate[a.issueDate].title, a.title); assert.equal(byDate[a.issueDate].body, a.body); }
});


test('가판대 빨간 숫자 = 그달의 안 읽은 호: 첫 호 2→1, 같은 호 다시 1, 둘째 호 0, 다시 불러와도 0, 남의 호는 표시 못 함', async () => {
  const g = await guest(), other = await guest();
  await talk(g, '2026-11-02T10:00:00', '호수 사진을 찍었는데 불빛이 번졌어');
  await talk(g, '2026-11-10T10:00:00', '할머니 집에서 듣던 옛날 노래가 생각나');
  await clock('2026-11-16T12:00:00+09:00');
  const list = () => g.news().then((r) => r.body.months[11]);
  const unread = (l) => l.filter((a) => !a.read).length;
  let l = await list();
  assert.equal(l.length, 2); assert.equal(unread(l), 2);
  const [first, second] = l;
  assert.equal((await other.call(`/api/news/${first.id}/read`, 'POST')).status, 404); // 다른 계정의 호
  assert.equal(unread(await list()), 2);
  assert.equal((await g.call(`/api/news/${first.id}/read`, 'POST')).status, 200);
  assert.equal(unread(await list()), 1);
  await g.call(`/api/news/${first.id}/read`, 'POST'); // 같은 호를 다시 열어도
  assert.equal(unread(await list()), 1);
  assert.equal((await g.call('/api/news/unread')).body.unread, 1); // 방 벽 포스트잇: 하나 남음 → 빨강
  await g.call(`/api/news/${second.id}/read`, 'POST');
  assert.equal((await g.call('/api/news/unread')).body.unread, 0); // 모두 읽음 → 회색
  assert.equal((await other.call('/api/news/unread')).body.unread, 0); // 남의 호는 세지 않음
  l = await list();
  assert.equal(unread(l), 0); assert.equal((await g.news()).body.unread, 0);
});

test('최신 소식 주제: 웹 검색(Tavily)으로 서로 다른 기관·언론 원문을 확인해 발행, 출처는 언론사·제목·발행일, 블로그·원문 없는 페이지 제외, Openverse 사진은 열리는 것만', async () => {
  const before = tav.calls.length;
  const g = await guest('별지기닉네임');
  await talk(g, '2026-12-09T22:00:00', '어젯밤 별똥별을 봤는데 이번 주에 유성우가 또 온대');
  await clock('2026-12-13T18:00:00+09:00');
  const n = (await g.news()).body;
  assert.equal(n.total, 1);
  const a = n.months[12][0];
  const pubs = a.sources.map((s) => s.publisher);
  assert.ok(pubs.includes('한국천문연구원') && pubs.includes('연합뉴스'), JSON.stringify(a.sources));
  assert.ok(a.sources.find((s) => s.publisher === '연합뉴스').date === '2026-12-09');
  assert.ok(a.sources.every((s) => !/blog\.naver|summary-only/.test(s.url)));
  // 웹 검색: 한 번에 충분 → 더 검색하지 않음. 키는 서버에서만, 검색어에 닉네임·대화 원문 없음, 블로그 등 제외 목록 함께
  const mine = tav.calls.slice(before);
  assert.equal(mine.length, 1);
  assert.ok(mine.every((c) => c.auth && c.topic === 'news' && c.exclude.includes('blog.naver.com') && !c.query.includes('별지기닉네임') && !c.query.includes('어젯밤 별똥별을 봤는데')));
  // 대표 사진: 비영리 조건·작은 사진·열리지 않는 주소는 건너뛰고 열리는 사진
  assert.equal(a.image.v, 6); assert.match(a.image.url, /\/img\/good\.jpg$/);
  assert.equal(a.image.license, 'CC BY 2.0'); assert.equal(a.image.artist, 'Sky Watcher'); assert.match(a.image.source, /Openverse/);
  assert.ok(ov.images.length >= 1);
});

test('최신 정보가 필요한데 출처가 한 곳뿐이면 검색어를 바꿔 다시 찾되 최대 5번, 그래도 부족하면 발행 보류', async () => {
  const before = tav.calls.length;
  const g = await guest();
  await talk(g, '2026-12-16T22:00:00', '희귀한 하늘 현상이 이번 주에 있다던데');
  await clock('2026-12-20T18:00:00+09:00');
  assert.equal((await g.news()).body.total, 0);
  const mine = tav.calls.slice(before).filter((c) => /희귀/.test(c.query));
  assert.equal(mine.length, 5);
  assert.equal(new Set(mine.map((c) => c.query)).size, 5); // 매번 다른 검색어
});

test('무료 사용량 소진(432): 그달은 더 보내지 않고, 시기와 상관없는 주제는 위키백과로 대체, 최신 소식 주제는 발행 보류', async () => {
  const before = tav.calls.length;
  const a = await guest(), b = await guest();
  await talk(a, '2027-01-06T20:00:00', '한도노래 할머니 집에서 듣던 옛날 노래');
  await talk(b, '2027-01-06T21:00:00', '한도별 이번 주 밤하늘 궁금해');
  await clock('2027-01-10T18:00:00+09:00');
  const na = (await a.news()).body, nb = (await b.news()).body;
  const sent = tav.calls.slice(before);
  assert.equal(sent.length, 1); // 첫 432 이후로는 보내지 않음
  assert.equal(na.total, 1); assert.ok(na.months[1][0].sources.every((s) => /wikipedia\.org/.test(s.url)));
  assert.equal(nb.total, 0);
  const st = (await fetch(`${BASE}/api/news-status`)).json ? await (await fetch(`${BASE}/api/news-status`)).json() : null;
  assert.equal(st.webSearch.provider, 'tavily'); assert.equal(st.webSearch.exhausted, true); assert.equal(st.webSearch.fallback, 'wikipedia');
  assert.equal(st.maxSearchesPerIssue, 5);
  assert.doesNotMatch(JSON.stringify(st), /tvly-|한도|nickname/);
});

test('이미지 없음으로 끝난 예전 호(v5)도 다시 찾아 채움: 제목·본문·발행일·읽음 표시는 그대로', async () => {
  const o = await guest();
  await talk(o, '2026-09-02T20:00:00', '밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어'); // 9/6 발행
  await clock('2026-09-07T12:00:00+09:00');
  const first = (await o.news()).body.months[9][0];
  await o.call(`/api/news/${first.id}/read`, 'POST');
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(path.join(dataDir, 'haru.sqlite'));
  d.prepare(`UPDATE newspapers SET image = '{"v":5,"none":true,"scene":"x"}' WHERE id = ?`).run(first.id); d.close();
  const after = (await o.news()).body.months[9][0];
  assert.equal(after.title, first.title); assert.equal(after.body, first.body); assert.equal(after.issueDate, first.issueDate); assert.equal(after.read, true);
  assert.equal(after.image.v, 6); assert.match(after.image.page, /Shopping/);
});

test('다시 만들기 기능은 없음: 관련 API는 모두 404, 예전에 교체한 호는 가판대·자동 채우기·새 주 발행을 거쳐도 그대로', async () => {
  const g = await guest();
  await talk(g, '2026-12-23T22:00:00', '별똥별 사진을 찍고 싶은데 유성우가 언제 오는지 궁금해');
  await clock('2026-12-27T19:00:00+09:00');
  const orig = (await g.news()).body.months[12][0];
  await g.call(`/api/news/${orig.id}/read`, 'POST');
  // 예전에 '바꾸기'로 교체해 둔 상태를 그대로 재현: 호 내용은 새 기사, 기록에는 이전 내용(applied)
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(path.join(dataDir, 'haru.sqlite'));
  const img = JSON.stringify({ v: 6, kind: 'photo', url: 'https://upload.wikimedia.org/x.jpg', page: 'https://commons.wikimedia.org/wiki/File:x.jpg', caption: '새 사진', artist: 'a', license: 'CC BY 4.0', tries: 1, at: '2026-12-13T00:00:00Z' });
  d.prepare('UPDATE newspapers SET title = ?, summary = ?, body = ?, sources = ?, image = ? WHERE id = ?')
    .run('교체한 새 기사', '새 요약', '새 본문 첫 문단.', JSON.stringify([{ title: '유성우 관측', url: 'https://www.kasi.re.kr/x', publisher: '한국천문연구원', date: '2026-12-01', type: '공공기관' }]), img, orig.id);
  d.prepare("INSERT INTO news_redrafts (id, newspaper_id, user_id, status, draft, meta, previous, created_at, updated_at) VALUES ('rd1', ?, ?, 'applied', '{}', '{}', ?, '2026-12-13', '2026-12-13')")
    .run(orig.id, d.prepare('SELECT user_id FROM newspapers WHERE id = ?').get(orig.id).user_id, JSON.stringify({ title: '예전 제목', body: '예전 본문', sources: [], image: null }));
  d.close();
  for (const [m, u] of [['GET', ''], ['POST', ''], ['POST', '/apply'], ['POST', '/discard'], ['POST', '/revert']])
    assert.equal((await g.call(`/api/news/${orig.id}/redraft${u}`, m)).status, 404, `${m} redraft${u}`);
  // 다음 주 대화 → 새 호 자동 발행(웹 검색 방식), 그동안 가판대 열기·예전 호 채우기 반복
  await talk(g, '2026-12-29T22:00:00', '할머니 집에서 듣던 옛날 노래가 생각나');
  await clock('2027-01-03T19:00:00+09:00');
  await fetch(`${BASE}/api/test/catch-up`, { method: 'POST' });
  const list = (await g.news()).body; await g.news();
  const kept = list.months[12].find((x) => x.id === orig.id);
  assert.equal(kept.title, '교체한 새 기사'); assert.equal(kept.summary, '새 요약'); assert.equal(kept.body, '새 본문 첫 문단.');
  assert.equal(kept.sources[0].publisher, '한국천문연구원'); assert.equal(kept.image.url, 'https://upload.wikimedia.org/x.jpg');
  assert.equal(kept.issueDate, orig.issueDate); assert.equal(kept.read, true);
  assert.ok(list.months[1].length >= 1, '새 주의 호가 자동으로 발행됨');
});
