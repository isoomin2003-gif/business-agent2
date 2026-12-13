// 나만의 주간신문: 한 주(일~토, 한국 시간) 동안 나눈 짧은 대화에서 관심사를 찾아 자료를 검색하고 기사 한 편
//
//  1) 계획(OpenRouter): 어떤 말에서 관심사가 드러났나? 그 말에서 찾아볼 구체적인 질문은? — 답할 수 없으면 그 주는 건너뜀
//     주제에 맞는 자료의 종류(언론·정부·공공기관·대학·연구·전문지·공식 사이트)와 최신 정보가 필요한지도 함께 정함
//     검색어는 주제에 필요한 일반 단어만 (닉네임·대화 원문 제외 — 외부 검색에는 이 검색어만 나감)
//  2) 웹 검색(websearch.js, 기본 Tavily): 한 호당 재검색을 포함해 최대 5번. 검색할 때마다 AI가 원문(본문)을 읽고
//     믿을 만한 출처인지·질문과 맞는지·서로 다른 출처 2~3곳이 같은 사실을 말하는지 확인 → 충분하면 더 검색하지 않음,
//     부족하면 검색어를 바꿔 다시. 위키백과는 배경 설명용으로 따로(무료) 찾음
//  3) 근거 판단: 최신 정보가 필요한 기사인데 서로 다른 출처 2곳 이상으로 확인하지 못하면 발행 보류(그 주는 건너뜀).
//     최신성이 중요하지 않은 주제는 웹 출처가 부족하거나 무료 사용량이 끝났으면 위키백과 검색으로 대체
//  4) 작성(OpenRouter): 출처 원문에서 확인한 내용만, 문장을 베끼지 않고 새로 써서 + 출처(언론사·제목·발행일·링크) + 고른 이유
//  5) 대표 이미지(newsimage.js): 위키미디어 공용 + Openverse, 이용 조건과 주소가 열리는지 확인한 것만
//  6) 발행: 다음 일요일 18:00(KST)부터 읽을 수 있음. 사용자·주차마다 한 줄(UNIQUE)이라 재접속·재시도로 두 번 생기지 않음
import crypto from 'node:crypto';
import express from 'express';
import { getDb, nowIso } from './db.js';
import { requireUser, wrap } from './auth.js';
import { askJson, line } from './ai.js';
import { now, weekStartOf, issueDateOf, publishAtOf, weekEndOf } from './kst.js';
import { webSearch, usage as webUsage, siteOf } from './websearch.js';
import { findImage } from './newsimage.js';

const WIKI = {
  ko: (process.env.WIKI_API_KO || 'https://ko.wikipedia.org/w/api.php'),
  en: (process.env.WIKI_API_EN || 'https://en.wikipedia.org/w/api.php'),
};
const WIKI_PAGE = { ko: 'https://ko.wikipedia.org/wiki/', en: 'https://en.wikipedia.org/wiki/' };
// 위키미디어 이용 정책: 요청자 이름에 연락할 수 있는 주소를 넣어야 요청 제한이 덜 걸림 (사이트 주소만, 개인 정보 없음)
const UA = `HaruHanjang/1.0 (${process.env.PUBLIC_URL || 'https://haru-hanjang.onrender.com'}; weekly newspaper of a personal diary app)`;
export const MAX_WEB_SEARCHES = Math.min(5, Math.max(0, Number(process.env.NEWS_MAX_WEB_SEARCHES ?? 5))); // 한 호당 웹 검색 (재검색 포함)

const PLAN_PROMPT = `[신문-계획] 너는 개인 주간신문의 편집자야. 아래는 사용자가 한 주 동안 일기 앱에서 AI와 짧게 나눈 대화야.
다음 두 가지에 답할 수 있는지 판단해:
 1) 사용자의 어떤 말에서 관심사가 드러났는가?
 2) 그 말에서 자료를 찾아볼 수 있는 구체적인 질문은 무엇인가? 개념 설명보다 독자가 몰랐을 흥미로운 새 정보를 줄 수 있는 질문이 좋아.
    (예: "밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어" → "밤에 찍은 호수 사진에서 불빛은 왜 번질까?")
- 대화가 한 번뿐이어도 두 질문에 답할 수 있으면 기사를 계획해. 관심사가 모호하면(예: "그냥 산책했어") 건너뛰어.
- recency: 이번 주·이번 달의 소식, 일정, 관측 시기, 공연·축제, 통계처럼 시기에 따라 답이 달라지면 "recent", 원리·역사처럼 시기와 상관없으면 "timeless".
- source_types: 이 주제에서 믿을 만한 자료의 종류를 2~3개. 예) 별똥별 → ["천문연구원 등 공공기관","관측 소식을 다룬 언론"], 여행 → ["관광공사·지자체","축제 공식 사이트","언론"],
  음악 → ["아티스트 소식을 다룬 언론","공연 공식 사이트","음악 전문지"], 심리 → ["대학·연구기관","전문 학회","언론"].
- web_queries: 웹 검색어 1~3개(한국어 또는 영어, 3~8단어). source_types에 맞는 기관·자료 이름을 넣어도 좋아(예: "한국천문연구원 12월 유성우 관측").
  주제에 필요한 일반 단어만 — 사람 이름·닉네임·사용자 문장을 그대로 쓰지 마.
- queries_ko, query_en: 배경 설명용 백과사전 검색어(문서 제목처럼 짧게).
- 마지막 답은 JSON 하나만:
  {"skip":false,"evidence":"관심사가 드러난 사용자의 말을 짧게 요약(25자 이내)","question":"기사로 답할 질문","recency":"recent","source_types":["..."],"web_queries":["..."],"queries_ko":["한국어 검색어"],"query_en":"English search term"}
  또는 {"skip":true,"reason":"건너뛰는 이유"}`;

const VERIFY_PROMPT = `[신문-검증] 너는 신문 사실 확인 담당이야. 기사 질문에 답하려고 찾은 웹 자료 후보들의 원문(본문 앞부분)을 읽고 판단해.
- 각 후보: publisher는 언론사·기관·학교·회사 이름(원문과 주소로 확인되는 이름, 모르면 사이트 이름), type은 "언론"|"정부·공공기관"|"대학·연구"|"전문지"|"공식 사이트"|"기타",
  date는 원문에 적힌 발행일(YYYY-MM-DD, 모르면 ""), reliable은 광고·홍보 글·출처가 불분명한 개인 글·쇼핑 페이지가 아니면 true, relevant는 질문에 답하는 내용이 원문에 실제로 있으면 true.
  "원문 없음"으로 표시된 후보는 요약만 있으니 reliable·relevant여도 근거로 세지 마.
- confirmed: 서로 다른 publisher의 믿을 만한 후보들 중 기사 핵심 사실을 서로 확인해 주는 후보 번호들.
- enough: confirmed에 서로 다른 publisher가 2곳 이상이고, 최신 정보가 필요한 질문이면 그 날짜가 질문의 시기와 맞을 때만 true.
- enough가 false면 missing(무엇이 부족한지 한 줄)과 next_query(다른 각도로 찾을 웹 검색어 하나, 3~8단어, 일반 단어만)를 줘.
- 마지막 답은 JSON 하나만: {"sources":[{"n":1,"publisher":"...","type":"언론","date":"2026-12-01","reliable":true,"relevant":true}],"confirmed":[1,2],"enough":true,"missing":"","next_query":""}`;

const WRITE_PROMPT = `[신문-기사] 너는 개인 주간신문의 기자야. 아래 '출처 원문'에서 확인한 내용만으로 질문에 답하는 짧은 기사를 써.
- 출처 원문에 없는 사실, 숫자, 인물, 날짜는 쓰지 마. 확실하지 않으면 쓰지 마. 기사·링크를 지어내지 마.
- 언론·기관·연구 출처의 새로운 사실을 중심으로 쓰고, 위키백과(백과사전)는 배경 설명에만 써. 개념 설명만 늘어놓지 말고 독자가 몰랐을 흥미로운 정보를 담아.
- 원문 문장을 그대로 옮기지 말고 네 말로 새로 써(원문과 같은 표현을 길게 이어 쓰지 마). 영어 원문도 쉬운 우리말로.
- title: 25자 이내.
- summary: 한 줄 요약(50자 이내). 기사에서 가장 흥미로운 사실 하나를 담아.
- body: 쉽고 따뜻한 한국어 4~5문단, 모두 합쳐 600자 이내. 이야기가 바뀌는 지점마다 새 문단, 한 문단은 1~3문장으로 짧게. 문단 사이는 빈 줄.
- reason: 편집자 메모 한두 문장(90자 이내). 사용자가 실제로 이야기한 요일과 내용이 이 기사로 어떻게 이어졌는지 보여 줘.
  예) "수요일에 밤 산책을 하면서 별이 잘 보이지 않는다고 이야기해서, 이번 주에는 도시의 밤하늘을 찾아봤어요." 사용자 문장을 길게 그대로 옮기지는 마.
- image: 대표 이미지를 찾기 위한 장면 정리. scene은 본문에서 독자가 실제로 봐야 할 장면을 한 줄로(예: "해 질 녘, 상가 간판과 건물 창문에 불이 켜진 도심 거리"),
  query_en은 그 장면을 사진 저장소에서 찾을 영어 검색어(3~6단어), query_en_alt는 더 넓은 검색어(2~3단어), queries_alt는 같은 장면을 다른 표현으로 찾을 영어 검색어 2개(2~4단어).
  제목에서 단어 하나만 뽑지 마. kind는 실제로 찍을 수 있는 장면이면 "photo", 원리·구조·과정이라 사진으로 보여 주기 어려우면 "illustration"(그때 검색어는 도식 검색어, 예: "bokeh lens aperture diagram").
- used: 실제로 참고한 출처 번호 목록.
- 마지막 답은 JSON 하나만: {"title":"...","summary":"...","body":"...","reason":"...","image":{"kind":"photo","scene":"...","query_en":"...","query_en_alt":"...","queries_alt":["...","..."]},"used":[1,2]}`;

/** 위키백과 API 한 번 (요청 제한 429·503이면 안내된 시간만큼 기다렸다 최대 2번 다시) */
async function wikiCall(lang, params) {
  const url = `${WIKI[lang]}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', maxlag: '5', ...params })}`;
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: ctrl.signal });
      if ((r.status === 429 || r.status === 503) && attempt < 2) {
        const wait = Math.min(8000, (Number(r.headers.get('retry-after')) || 2 * (attempt + 1)) * 1000);
        await r.body?.cancel().catch(() => {}); await new Promise((ok) => setTimeout(ok, wait)); continue;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
}

/** 위키백과 검색 → 원문(본문 앞부분) 확인. [{ title, url, text }] */
async function wikiSearch(lang, query, limit = 2) {
  const call = (params) => wikiCall(lang, params);
  const found = await call({ action: 'query', list: 'search', srsearch: query, srlimit: String(limit), srnamespace: '0' });
  const titles = (found?.query?.search || []).map((s) => s.title).slice(0, limit);
  if (!titles.length) return [];
  const pages = await call({ action: 'query', prop: 'extracts', explaintext: '1', exchars: '1800', redirects: '1', titles: titles.join('|') });
  return (pages?.query?.pages || []).filter((p) => p.extract && p.extract.length > 120)
    .map((p) => ({ title: p.title, url: WIKI_PAGE[lang] + encodeURIComponent(p.title.replace(/ /g, '_')), text: p.extract.replace(/\s+/g, ' ').slice(0, 1800) }));
}

/** 사용자 대화 원문이 검색어에 그대로 들어가지 않게 (닉네임이 들어가거나, 8자 이상이 대화와 그대로 겹치면 버림) */
function cleanQuery(q, answers, nickname, max = 40) {
  const s = line(q, max).replace(/["'“”‘’]/g, '');
  if (!s) return null;
  if (nickname && s.includes(nickname)) return null;
  const flat = answers.join(' ');
  if (s.length >= 8 && flat.includes(s)) return null;
  // 검색어 안의 8자 이상 조각이 대화 문장과 그대로 겹쳐도 버림 (대화 일부를 잘라 붙인 검색어)
  const t = s.replace(/\s+/g, ''), f = flat.replace(/\s+/g, '');
  for (let i = 0; i + 12 <= t.length; i++) if (f.includes(t.slice(i, i + 12))) return null;
  return s;
}

/** 검색 결과에 본문이 없으면 그 페이지를 직접 열어 글자만 (무료, 짧게) */
async function fetchOriginal(url) {
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain' }, redirect: 'follow', signal: ctrl.signal });
    if (!r.ok || !/text\/(html|plain)/.test(r.headers.get('content-type') || '')) { await r.body?.cancel().catch(() => {}); return ''; }
    const html = (await r.text()).slice(0, 600_000);
    return html.replace(/<(script|style|noscript|nav|header|footer|aside)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().slice(0, 6000);
  } catch { return ''; } finally { clearTimeout(timer); }
}

/** 본문이 출처 원문을 길게 그대로 옮겼는지 (공백을 뺀 30자가 그대로 겹치면 베낀 것으로 봄) */
function copiedFrom(body, sources) {
  const b = body.replace(/\s+/g, '');
  const texts = sources.map((s) => s.text.replace(/\s+/g, ''));
  for (let i = 0; i + 30 <= b.length; i += 5) { const piece = b.slice(i, i + 30); if (texts.some((t) => t.includes(piece))) return true; }
  return false;
}

const dayOf = (s) => { const m = String(s || '').match(/(\d{4})[-.\/년 ]\s*(\d{1,2})[-.\/월 ]\s*(\d{1,2})/); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''; };

/**
 * 웹 검색 + 확인 (한 호당 최대 MAX_WEB_SEARCHES번). 충분하면 멈추고, 부족하면 AI가 정한 다른 검색어로 다시
 * → { ok: true, kept: [출처], enough, searches, state } | { ok: false } (AI 연결 실패: 다음에 다시)
 */
async function gatherWeb(question, recency, queries, answers, nickname) {
  const pool = []; const tried = new Set(); const queue = [...queries];
  let searches = 0, credits = 0, verdict = null, state = 'ok'; const log = [];
  while (searches < MAX_WEB_SEARCHES && queue.length) {
    const q = queue.shift(); if (!q || tried.has(q)) continue; tried.add(q);
    const r = await webSearch(q, { recent: recency === 'recent' });
    if (!r.ok && (r.reason === 'unavailable' || r.reason === 'quota' || r.reason === 'off')) { state = r.reason === 'quota' ? 'quota' : 'unavailable'; break; } // 보내지 않음
    searches++;
    log.push({ query: q, ok: r.ok, reason: r.ok ? null : r.reason, returned: r.raw ?? 0, kept: r.results?.length ?? 0 });
    if (!r.ok) { state = r.reason; if (r.reason === 'auth') break; continue; }
    credits += r.credits ?? 1;
    for (const x of r.results) if (pool.length < 12 && !pool.some((p) => p.url === x.url)) pool.push(x);
    // 본문이 짧으면(요약만 온 경우) 직접 열어 원문 확인
    await Promise.all(pool.filter((p) => !p.checked).map(async (p) => {
      p.checked = true;
      if (p.text.length < 600) { const t = await fetchOriginal(p.url); if (t.length > p.text.length) p.text = t; }
      p.original = p.text.length >= 600 && p.text !== p.snippet;
    }));
    if (!pool.length) continue;
    const list = pool.map((p, i) => `[${i + 1}] ${p.site} · ${p.title}${p.published ? ` · ${p.published}` : ''}\n주소: ${p.url}\n${p.original ? `원문: ${p.text.slice(0, 1500)}` : `원문 없음 — 요약: ${p.snippet}`}`).join('\n\n');
    const v = await askJson(VERIFY_PROMPT, `질문: ${question}\n최신 정보 필요: ${recency === 'recent' ? '예' : '아니오'}\n오늘(한국 시간): ${new Date(now() + 9 * 3600e3).toISOString().slice(0, 10)}\n\n후보:\n${list}`, { maxTokens: 1800, temperature: 0.1, timeoutMs: 40000, title: 'Haru Hanjang Newspaper' });
    if (!v.ok) return { ok: false, searches, credits, log };
    verdict = v.json;
    if (enoughOf(verdict, pool).enough) break;
    const next = cleanQuery(verdict.next_query, answers, nickname, 80);
    if (next) queue.unshift(next);
  }
  const { kept, enough } = verdict ? enoughOf(verdict, pool) : { kept: [], enough: false };
  return { ok: true, kept, enough, searches, credits, log, state };
}
/** AI 판단을 서버가 다시 확인: 원문이 있는, 믿을 만하고 관련 있는 출처만 / 확인한 출처의 사이트가 서로 다른 곳 2곳 이상이어야 충분 */
function enoughOf(verdict, pool) {
  const info = new Map((Array.isArray(verdict?.sources) ? verdict.sources : []).map((x) => [Number(x?.n), x]));
  const kept = pool.map((p, i) => ({ p, v: info.get(i + 1), n: i + 1 })).filter(({ p, v }) => v && v.reliable === true && v.relevant === true && p.original)
    .map(({ p, v, n }) => ({ n, title: p.title, url: p.url, text: p.text, publisher: line(v.publisher, 40) || p.site, type: line(v.type, 20) || '기타', date: dayOf(v.date) || dayOf(p.published) }));
  const confirmed = new Set((Array.isArray(verdict?.confirmed) ? verdict.confirmed : []).map(Number));
  const sites = new Set(kept.filter((k) => confirmed.has(k.n)).map((k) => siteOf(k.url).split('.').slice(-3).join('.')));
  const pubs = new Set(kept.filter((k) => confirmed.has(k.n)).map((k) => k.publisher));
  return { kept, enough: verdict?.enough === true && sites.size >= 2 && pubs.size >= 2 };
}

/**
 * 한 주 대화(질문·답)로 기사 초안 만들기 — 저장하지 않음
 * → { status: 'published', title, body, reason, question, sources, queries } | { status: 'skipped', skip_reason } | { status: 'retry' } (AI·검색 연결 실패: 다음에 다시)
 */
export async function draftIssue(turns, nickname) {
  if (!turns.length) return { status: 'skipped', skip_reason: 'no_conversation' };
  // 1) 계획 (대화한 요일과 질문·답만 보냄 — 닉네임·계정 정보 없음). 요일은 편집자 메모("수요일에 ~ 이야기해서")에 씀
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const dow = (d) => (d ? `${DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]}요일 ` : '');
  const convo = turns.map((t) => `${dow(t.day)}질문: ${t.question}\n답: ${t.answer}`).join('\n');
  const plan = await askJson(PLAN_PROMPT, `이번 주 대화:\n${convo}`, { maxTokens: 1500, temperature: 0.3, title: 'Haru Hanjang Newspaper' });
  if (!plan.ok) return { status: 'retry', step: 'plan', why: plan.status, raw: plan.raw };
  if (plan.json.skip || !plan.json.question) return { status: 'skipped', skip_reason: `vague: ${line(plan.json.reason, 80)}` };
  const answers = turns.map((t) => t.answer);
  const question = line(plan.json.question, 100);
  const recency = plan.json.recency === 'recent' ? 'recent' : 'timeless';
  // 2) 웹 검색 (개인정보를 뺀 검색어만 외부로)
  const webQueries = (Array.isArray(plan.json.web_queries) ? plan.json.web_queries : []).map((q) => cleanQuery(q, answers, nickname, 80)).filter(Boolean).slice(0, 3);
  const web = webQueries.length ? await gatherWeb(question, recency, webQueries, answers, nickname) : { ok: true, kept: [], enough: false, searches: 0, credits: 0, log: [], state: 'none' };
  const meta = { recency, sourceTypes: (Array.isArray(plan.json.source_types) ? plan.json.source_types : []).map((x) => line(x, 30)).slice(0, 4), webSearches: web.searches, credits: web.credits, searchLog: web.log, webState: web.state, enough: !!web.enough };
  if (!web.ok) return { meta, status: 'retry', step: 'verify' };
  // 최신 정보가 필요한데 서로 다른 출처로 확인하지 못했으면 발행 보류 (지어내지 않음)
  if (recency === 'recent' && !web.enough) {
    if (web.state === 'error' && !web.kept.length) return { meta, status: 'retry', step: 'web', queries: webQueries }; // 검색 서비스 일시 장애: 다음에 다시
    return { meta, status: 'skipped', skip_reason: `insufficient_evidence: recent (${web.state}, ${web.searches} searches)`, queries: webQueries };
  }
  // 위키백과: 배경 설명용 (무료). 웹 출처가 부족하거나 무료 사용량이 끝났으면 이것으로 대체
  const wikiQueries = [
    ...(Array.isArray(plan.json.queries_ko) ? plan.json.queries_ko : []).map((q) => ['ko', cleanQuery(q, answers, nickname)]).filter(([, q]) => q).slice(0, 2),
    ['en', cleanQuery(plan.json.query_en, answers, nickname)],
  ].filter(([, q]) => q);
  const wiki = [];
  try {
    for (const [lang, q] of wikiQueries) {
      for (const s of (await wikiSearch(lang, q)).map((x) => ({ ...x, lang }))) if (!wiki.some((x) => x.url === s.url) && wiki.length < (web.enough ? 2 : 5)) wiki.push(s);
    }
  } catch (e) { console.warn('[news] wiki search failed:', e.message); if (!web.enough) return { meta, status: 'retry', step: 'search', why: e.message, queries: wikiQueries }; }
  const webSources = web.enough ? web.kept : web.kept.slice(0, 3);
  const sources = [
    ...webSources.map((s) => ({ ...s, kind: 'web' })),
    ...wiki.map((w) => ({ title: w.title, url: w.url, text: w.text, lang: w.lang, publisher: w.lang === 'en' ? 'Wikipedia' : '위키백과', type: '백과사전(배경 설명)', date: '', kind: 'wiki' })),
  ];
  const queries = [...webQueries, ...wikiQueries.map(([, q]) => q)];
  if (!sources.length) return { meta, status: 'skipped', skip_reason: 'no_sources', queries };
  // 3) 작성: 원문에서 확인한 내용만, 새로 써서
  const srcText = sources.map((s, i) => `[${i + 1}] ${s.publisher} · ${s.title}${s.date ? ` · ${s.date}` : ''} (${s.type})\n주소: ${s.url}\n원문: ${s.text.slice(0, 2200)}`).join('\n\n');
  const ask = (extra = '') => askJson(WRITE_PROMPT, `질문: ${question}\n관심사가 드러난 말(요약): ${line(plan.json.evidence, 60)}\n\n이번 주 대화:\n${convo}\n\n출처 원문:\n${srcText}${extra}`, { maxTokens: 3000, temperature: 0.4, timeoutMs: 45000, title: 'Haru Hanjang Newspaper' });
  let art = await ask();
  if (!art.ok) return { meta, status: 'retry', step: 'write', why: art.status, raw: art.raw, queries };
  if (copiedFrom(String(art.json.body || ''), sources)) { // 원문을 그대로 옮긴 문장이 있으면 한 번 더 새로 쓰게
    art = await ask('\n\n[주의] 앞서 쓴 본문에 출처 원문 문장을 그대로 옮긴 부분이 있었어. 모든 문장을 네 말로 새로 써.');
    if (!art.ok) return { meta, status: 'retry', step: 'write', why: art.status, queries };
    if (copiedFrom(String(art.json.body || ''), sources)) return { meta, status: 'skipped', skip_reason: 'copied_text', queries };
  }
  const used = [...new Set((Array.isArray(art.json.used) ? art.json.used : []).map(Number).filter((n) => n >= 1 && n <= sources.length))];
  const title = line(art.json.title, 60), body = String(art.json.body || '').trim().replace(/\n{3,}/g, '\n\n').slice(0, 1600), reason = line(art.json.reason, 160);
  const summary = line(art.json.summary, 90);
  if (!title || !body || !used.length) return { meta, status: 'skipped', skip_reason: 'no_grounded_article', queries };
  if (recency === 'recent' && used.filter((n) => sources[n - 1].kind === 'web').length < 2) return { meta, status: 'skipped', skip_reason: 'insufficient_evidence: recent article not grounded', queries };
  // 4) 대표 이미지 (못 찾으면 이미지 없이 발행, 연결 실패면 나중에 예전 호 채우기에서 다시)
  const im = art.json.image || {};
  const cq = (q) => cleanQuery(q, answers, nickname, 80);
  const image = await findImage({ ...im, topic: `${title} — ${summary}`, topicTerms: used.map((n) => sources[n - 1]).filter((x) => x.kind === 'wiki' && x.lang === 'en').map((x) => x.title),
    query_en: cq(im.query_en), query_en_alt: cq(im.query_en_alt), queries_alt: (Array.isArray(im.queries_alt) ? im.queries_alt : []).map(cq).filter(Boolean).slice(0, 3) });
  return { meta, status: 'published', title, summary, body, reason, question, queries, image: image ? { ...image, tries: 1, at: nowIso() } : null,
    sources: used.map((n) => sources[n - 1]).map((s) => ({ title: s.title, url: s.url, publisher: s.publisher, date: s.date || null, type: s.type })) };
}

/** 한 사람의 한 주 기사를 만들어 'published' | 'skipped' 줄로 저장 ('retry'는 저장하지 않음) */
async function buildIssue(user, weekStart) {
  const db = getDb();
  const turns = await db.all("SELECT day, question, answer FROM chat_turns WHERE user_id = ? AND week_start = ? AND status = 'answered' ORDER BY day, seq", [user.id, weekStart]);
  const d = await draftIssue(turns, user.nickname);
  if (d.status === 'retry') return 'retry';
  await db.run(`INSERT INTO newspapers (id, user_id, week_start, issue_date, publish_at, status, skip_reason, title, summary, body, reason, question, sources, image, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`, [crypto.randomUUID(), user.id, weekStart, issueDateOf(weekStart), new Date(publishAtOf(weekStart)).toISOString(),
    d.status, d.skip_reason || null, d.title || null, d.summary || null, d.body || null, d.reason || null, d.question || null, d.sources ? JSON.stringify(d.sources) : null, d.image ? JSON.stringify(d.image) : null, nowIso()]); // {v:2,none:true} = 찾아봤지만 맞는 사진 없음, null = 다음에 다시
  return d.status;
}

/** 아직 기사를 만들지 않은 지난 주들 (주가 끝난 뒤, 대화가 있는 주) */
async function pendingWeeks(userId = null, limit = 20) {
  const t = now();
  const current = weekStartOf(t);
  const rows = await getDb().all(`SELECT DISTINCT c.user_id, c.week_start FROM chat_turns c
    WHERE c.status = 'answered' AND c.week_start < ? ${userId ? 'AND c.user_id = ?' : ''}
      AND NOT EXISTS (SELECT 1 FROM newspapers n WHERE n.user_id = c.user_id AND n.week_start = c.week_start)
    ORDER BY c.week_start LIMIT ${limit}`, userId ? [current, userId] : [current]);
  return rows.filter((r) => weekEndOf(r.week_start) <= t);
}

const running = new Map(); // `${user}:${week}` → 진행 중 작업 (같은 호를 동시에 두 번 만들지 않음)
async function ensure(userId, weekStart) {
  const key = `${userId}:${weekStart}`;
  if (running.has(key)) return running.get(key);
  const job = (async () => {
    const user = await getDb().get('SELECT id, nickname FROM users WHERE id = ?', [userId]);
    if (!user) return 'skipped';
    return buildIssue(user, weekStart);
  })().catch((e) => { console.error('[news] build failed:', e.message); return 'retry'; }).finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

/** 빠진 호 만들기 (한 사람 또는 전체) */
export async function catchUp(userId = null) {
  const out = [];
  for (const r of await pendingWeeks(userId)) out.push([r.week_start, await ensure(r.user_id, r.week_start)]);
  return out;
}

// ── 이미 발행된 예전 호 채우기: 한 줄 요약과 대표 이미지가 없는 호에만 (제목·본문·출처·발행일·읽음 표시는 그대로) ──
const FILL_PROMPT = `[신문-보충] 너는 개인 주간신문의 편집자야. 이미 발행된 아래 기사에 덧붙일 두 가지를 정해.
- summary: 한 줄 요약(50자 이내). 기사 본문에 있는 내용 중 가장 흥미로운 사실 하나. 본문에 없는 사실은 쓰지 마.
- image: 대표 이미지를 찾기 위한 장면 정리. scene은 본문에서 독자가 실제로 봐야 할 장면을 한 줄로(예: "해 질 녘, 상가 간판과 건물 창문에 불이 켜진 도심 거리"),
  query_en은 그 장면을 사진 저장소에서 찾을 영어 검색어(3~6단어), query_en_alt는 더 넓은 검색어(2~3단어), queries_alt는 같은 장면을 다른 표현으로 찾을 영어 검색어 2개(2~4단어).
  제목에서 단어 하나만 뽑지 마. kind는 실제로 찍을 수 있는 장면이면 "photo", 원리·구조·과정이라 사진으로 보여 주기 어려우면 "illustration"(그때 검색어는 도식 검색어, 예: "bokeh lens aperture diagram").
- 마지막 답은 JSON 하나만: {"summary":"...","image":{"kind":"photo","scene":"...","query_en":"...","query_en_alt":"...","queries_alt":["...","..."]}}`;
const IMAGE_TRIES = 3; // '이미지 없음'으로 끝난 호도 하루 간격으로 최대 3번까지 다시 찾음
const parseImage = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
/** 이미지를 (다시) 찾아야 하는 호인지: 비어 있음 | 예전 방식(v5 이하)의 '없음' | 새 방식 '없음'이지만 횟수가 남았고 하루가 지남 */
function needsImage(row) {
  if (row.image == null) return true;
  const im = parseImage(row.image);
  if (!im?.none) return false;
  if (!(im.v >= 6)) return true;
  return (im.tries || 1) < IMAGE_TRIES && now() - Date.parse(im.at || 0) >= 20 * 3600e3;
}
/** row(발행된 예전 호) 하나 채우기. AI·검색 연결이 안 되면 다음에 다시 */
async function fillIssue(row) {
  const db = getDb();
  const sources = JSON.parse(row.sources || '[]').map((x) => ({ ...x, lang: /\/\/en\./.test(x.url) ? 'en' : 'ko' }));
  const wantImage = needsImage(row);
  let summary = row.summary, im = {};
  if (!summary || wantImage) {
    const r = await askJson(FILL_PROMPT, `제목: ${row.title}\n\n본문:\n${row.body}\n\n출처:\n${sources.map((x, i) => `[${i + 1}] ${x.title} (${x.url})`).join('\n')}`, { maxTokens: 800, temperature: 0.3, title: 'Haru Hanjang Newspaper' });
    if (!r.ok) return 'retry';
    if (!summary) summary = line(r.json.summary, 90) || null;
    im = r.json.image || {};
  }
  let image = row.image;
  if (wantImage) {
    const prev = parseImage(row.image);
    const tries = (prev?.none && prev.v >= 6 ? prev.tries || 1 : 0) + 1;
    const found = await findImage({ ...im, topic: `${row.title} — ${summary || ''}`, topicTerms: sources.filter((x) => /wikipedia\.org/.test(x.url) && x.lang === 'en').map((x) => x.title) });
    if (!found) { if (summary !== row.summary) await db.run('UPDATE newspapers SET summary = ? WHERE id = ?', [summary, row.id]); return 'retry'; }
    image = JSON.stringify({ ...found, tries, at: nowIso() });
  }
  // 요약·이미지 칸만 바꿈 (제목·본문·출처·발행일·읽음 표시는 그대로)
  await db.run('UPDATE newspapers SET summary = ?, image = ? WHERE id = ?', [summary, image, row.id]);
  return /"none":true/.test(image || '') ? 'no_image' : 'image';
}
/** 예전 방식으로 고른 대표 이미지(출처 문서 안의 그림: 이모지 등이 섞일 수 있었음)는 비워 새 방식으로 다시 고름 */
async function resetOldImages() {
  await getDb().run("UPDATE newspapers SET image = NULL WHERE status = 'published' AND image IS NOT NULL AND image NOT LIKE '%\"none\":true%' AND image NOT LIKE '%\"v\":3%' AND image NOT LIKE '%\"v\":4%' AND image NOT LIKE '%\"v\":5%' AND image NOT LIKE '%\"v\":6%'");
}
let filling = null;
/** 요약이나 이미지가 비어 있는 발행된 호들을 채움 (한 번에 한 작업, 이미지 검색 요청이 몰리지 않게 천천히) */
export function fillOldIssues(userId = null, limit = 30) {
  if (filling) return filling;
  filling = (async () => {
    await resetOldImages();
    const rows = (await getDb().all(`SELECT * FROM newspapers WHERE status = 'published' AND (summary IS NULL OR image IS NULL OR image LIKE '%"none":true%') ${userId ? 'AND user_id = ?' : ''} ORDER BY issue_date DESC LIMIT 200`, userId ? [userId] : []))
      .filter((r) => !r.summary || needsImage(r)).slice(0, limit);
    const out = [];
    for (const row of rows) { out.push(await fillIssue(row).catch((e) => { console.warn('[news] fill failed:', e.message); return 'retry'; })); await new Promise((r) => setTimeout(r, 400)); }
    if (rows.length) console.log(`[news] 예전 호 채우기: ${out.join(', ')}`);
    return out;
  })().finally(() => { filling = null; });
  return filling;
}

/** 서버가 켜져 있는 동안 주기적으로 (잠들었다 깨어나도 첫 주기에 밀린 호를 만듦) */
export function startNewsScheduler(intervalMs = 10 * 60_000) {
  const tick = () => catchUp().then(() => fillOldIssues()).catch((e) => console.error('[news] catch-up failed:', e.message));
  setTimeout(tick, 15_000).unref?.();
  setInterval(tick, intervalMs).unref?.();
}

const articleJson = (r) => {
  const [y, m] = r.issue_date.split('-').map(Number);
  let image = null; try { image = r.image ? JSON.parse(r.image) : null; } catch { /* */ }
  if (!image || image.none || !(image.v >= 2)) image = null; // 맞는 사진이 없거나 예전 방식이면 이미지 영역 없이
  else image = { kind: image.kind, url: image.url, page: image.page, caption: image.caption, artist: image.artist, artistUrl: image.artistUrl, license: image.license, licenseUrl: image.licenseUrl, source: image.source || null, v: image.v };
  return { id: r.id, issueDate: r.issue_date, year: y, month: m, weekStart: r.week_start, title: r.title, summary: r.summary || null, body: r.body, reason: r.reason, question: r.question, sources: JSON.parse(r.sources || '[]'), image };
};

export const newsRouter = express.Router();
newsRouter.use('/news', requireUser);

// 신문 자료 검색 상태 (운영 확인용 — 개인 정보 없이 숫자만): 웹 검색 서비스·이번 달 사용량, 발행된 호 중 대표 이미지가 있는 수
newsRouter.get('/news-status', wrap(async (req, res) => {
  const u = await webUsage();
  const rows = await getDb().all("SELECT image FROM newspapers WHERE status = 'published'");
  const withImage = rows.filter((r) => { const im = parseImage(r.image); return im && !im.none && im.v >= 2; }).length;
  res.json({ webSearch: { provider: u.provider, configured: u.configured, month: u.month, used: u.calls, limit: u.limit, exhausted: u.exhausted, fallback: u.available ? null : 'wikipedia' },
    maxSearchesPerIssue: MAX_WEB_SEARCHES, issues: { published: rows.length, withImage, withoutImage: rows.length - withImage } });
}));

// 가판대: 발행 시각이 지난 내 기사만 (월별 12칸 — 연도와 상관없이 발행일의 달에 쌓임, 최신순)
newsRouter.get('/news', wrap(async (req, res) => {
  // 들어올 때마다 이 사람의 빠진 호를 확인 (오래 걸리면 기다리지 않고 '인쇄 중'으로 알림)
  const job = catchUp(req.user.id).then(() => fillOldIssues(req.user.id));
  const done = await Promise.race([job.then(() => true), new Promise((r) => setTimeout(() => r(false), Number(req.query.wait ?? 12000)))]);
  const rows = await getDb().all("SELECT * FROM newspapers WHERE user_id = ? AND status = 'published' AND publish_at <= ? ORDER BY issue_date DESC", [req.user.id, new Date(now()).toISOString()]);
  const months = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, []]));
  // 읽음 표시: 이 계정이 본문을 연 호 (배지 = 그달의 안 읽은 호 수)
  const read = new Set((await getDb().all('SELECT newspaper_id FROM news_reads WHERE user_id = ?', [req.user.id])).map((x) => x.newspaper_id));
  for (const r of rows) { const a = articleJson(r); a.read = read.has(a.id); months[a.month].push(a); }
  // 발행 시각이 지났는데 아직 만드는 중인 호가 있으면 알려 줌
  const waiting = !done || (await pendingWeeks(req.user.id, 5)).some((w) => publishAtOf(w.week_start) <= now());
  res.json({ months, total: rows.length, unread: rows.length - rows.filter((r) => read.has(r.id)).length, printing: waiting });
}));

// 방 벽 포스트잇용: 발행된 호 중 이 계정이 아직 읽지 않은 수 (가볍게 개수만 — 새 호 만들기는 가판대를 열 때)
newsRouter.get('/news/unread', wrap(async (req, res) => {
  const r = await getDb().get(`SELECT COUNT(*) AS n FROM newspapers p WHERE p.user_id = ? AND p.status = 'published' AND p.publish_at <= ?
    AND NOT EXISTS (SELECT 1 FROM news_reads r WHERE r.user_id = p.user_id AND r.newspaper_id = p.id)`, [req.user.id, new Date(now()).toISOString()]);
  res.json({ unread: Number(r.n) });
}));

// 본문을 정상적으로 연 호를 읽음으로 (같은 호를 다시 열어도 한 줄). 내 계정의 발행된 호만
newsRouter.post('/news/:id/read', wrap(async (req, res) => {
  const row = await getDb().get("SELECT id FROM newspapers WHERE id = ? AND user_id = ? AND status = 'published' AND publish_at <= ?", [String(req.params.id), req.user.id, new Date(now()).toISOString()]);
  if (!row) return res.status(404).json({ error: 'not_found', message: '읽을 수 있는 신문이 없어요.' });
  await getDb().run('INSERT INTO news_reads (user_id, newspaper_id, read_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [req.user.id, row.id, nowIso()]);
  res.json({ ok: true, id: row.id });
}));

// ── 다시 만들어 보기 (미리보기): 내 호를 그 주의 대화로 새 검색 방식으로 다시 써 보고, 비교한 뒤 내가 고를 때만 교체 ──
//  - 내 계정의 발행된 호만. 원래 호는 '교체'를 누르기 전까지 바뀌지 않음 (발행일·읽음 표시는 교체해도 그대로)
//  - 교체하면 이전 내용을 남겨 '되돌리기'로 복구 가능. 웹 검색은 한 번에 최대 5번, 하루 3번까지 (무료 크레딧 보호)
const REDRAFTS_PER_DAY = 3;
const redraftJobs = new Map(); // newspaper_id → 진행 중 작업
const pickArticle = (r) => ({ title: r.title, summary: r.summary || null, body: r.body, reason: r.reason, question: r.question, sources: typeof r.sources === 'string' ? JSON.parse(r.sources || '[]') : (r.sources || []), image: typeof r.image === 'string' ? r.image : (r.image ? JSON.stringify(r.image) : null) });
const redraftJson = (x) => {
  if (!x) return null;
  let draft = null, meta = null;
  try { draft = x.draft ? JSON.parse(x.draft) : null; meta = x.meta ? JSON.parse(x.meta) : null; } catch { /* */ }
  return { id: x.id, status: x.status, createdAt: x.created_at, updatedAt: x.updated_at, meta, canRevert: x.status === 'applied' && !!x.previous,
    draft: draft && { ...draft, image: articleJson({ issue_date: '2000-01-01', image: draft.image, sources: '[]' }).image } };
};
async function ownIssue(req) {
  return getDb().get("SELECT * FROM newspapers WHERE id = ? AND user_id = ? AND status = 'published' AND publish_at <= ?", [String(req.params.id), req.user.id, new Date(now()).toISOString()]);
}
const latestRedraft = (id, userId) => getDb().get('SELECT * FROM news_redrafts WHERE newspaper_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1', [id, userId]);

newsRouter.get('/news/:id/redraft', wrap(async (req, res) => {
  const row = await ownIssue(req);
  if (!row) return res.status(404).json({ error: 'not_found', message: '이 신문을 찾을 수 없어요.' });
  const used = await getDb().get('SELECT COUNT(*) AS n FROM news_redrafts WHERE user_id = ? AND created_at >= ?', [req.user.id, new Date(now() - 24 * 3600e3).toISOString()]);
  res.json({ current: articleJson(row), redraft: redraftJson(await latestRedraft(row.id, req.user.id)), left: Math.max(0, REDRAFTS_PER_DAY - Number(used.n)), web: await webUsage().then((u) => ({ provider: u.provider, available: u.available })) });
}));

newsRouter.post('/news/:id/redraft', wrap(async (req, res) => {
  const db = getDb();
  const row = await ownIssue(req);
  if (!row) return res.status(404).json({ error: 'not_found', message: '이 신문을 찾을 수 없어요.' });
  if (redraftJobs.has(row.id)) return res.status(202).json({ status: 'running' });
  const used = await db.get('SELECT COUNT(*) AS n FROM news_redrafts WHERE user_id = ? AND created_at >= ?', [req.user.id, new Date(now() - 24 * 3600e3).toISOString()]);
  if (Number(used.n) >= REDRAFTS_PER_DAY) return res.status(429).json({ error: 'limit', message: `다시 만들기는 하루 ${REDRAFTS_PER_DAY}번까지예요.` });
  const turns = await db.all("SELECT day, question, answer FROM chat_turns WHERE user_id = ? AND week_start = ? AND status = 'answered' ORDER BY day, seq", [req.user.id, row.week_start]);
  if (!turns.length) return res.status(409).json({ error: 'no_conversation', message: '이 호를 만든 주의 대화가 남아 있지 않아요.' });
  const id = crypto.randomUUID(), t = nowIso();
  await db.run('INSERT INTO news_redrafts (id, newspaper_id, user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [id, row.id, req.user.id, 'running', t, t]);
  const job = (async () => {
    const d = await draftIssue(turns, req.user.nickname);
    const status = d.status === 'published' ? 'ready' : d.status === 'skipped' ? 'skipped' : 'failed';
    const draft = d.status === 'published' ? { title: d.title, summary: d.summary, body: d.body, reason: d.reason, question: d.question, sources: d.sources, image: d.image ? JSON.stringify(d.image) : null } : null;
    const meta = { ...(d.meta || {}), queries: d.queries || [], skipReason: d.skip_reason || null, step: d.step || null };
    await db.run('UPDATE news_redrafts SET status = ?, draft = ?, meta = ?, updated_at = ? WHERE id = ?', [status, draft ? JSON.stringify(draft) : null, JSON.stringify(meta), nowIso(), id]);
    console.log(`[news] 다시 만들기: ${status} · 웹 검색 ${meta.webSearches ?? 0}번 · 크레딧 ${meta.credits ?? 0}`);
  })().catch(async (e) => { console.error('[news] redraft failed:', e.message); await db.run('UPDATE news_redrafts SET status = ?, meta = ?, updated_at = ? WHERE id = ?', ['failed', JSON.stringify({ error: 'internal' }), nowIso(), id]); })
    .finally(() => redraftJobs.delete(row.id));
  redraftJobs.set(row.id, job);
  res.status(202).json({ status: 'running', id });
}));

// 새로 만든 기사로 교체: 제목·요약·본문·이유·출처·이미지만 바꾸고 발행일·읽음 표시는 그대로, 이전 내용은 남겨 둠
newsRouter.post('/news/:id/redraft/apply', wrap(async (req, res) => {
  const db = getDb();
  const row = await ownIssue(req);
  if (!row) return res.status(404).json({ error: 'not_found', message: '이 신문을 찾을 수 없어요.' });
  const x = await latestRedraft(row.id, req.user.id);
  if (!x || x.status !== 'ready') return res.status(409).json({ error: 'not_ready', message: '바꿀 수 있는 새 기사가 없어요.' });
  const d = JSON.parse(x.draft);
  await db.run('UPDATE newspapers SET title = ?, summary = ?, body = ?, reason = ?, question = ?, sources = ?, image = ? WHERE id = ? AND user_id = ?',
    [d.title, d.summary, d.body, d.reason, d.question, JSON.stringify(d.sources || []), d.image, row.id, req.user.id]);
  await db.run('UPDATE news_redrafts SET status = ?, previous = ?, updated_at = ? WHERE id = ?', ['applied', JSON.stringify(pickArticle(row)), nowIso(), x.id]);
  res.json({ ok: true, current: articleJson(await ownIssue(req)) });
}));
newsRouter.post('/news/:id/redraft/discard', wrap(async (req, res) => {
  const row = await ownIssue(req);
  if (!row) return res.status(404).json({ error: 'not_found', message: '이 신문을 찾을 수 없어요.' });
  const x = await latestRedraft(row.id, req.user.id);
  if (!x || !['ready', 'skipped', 'failed'].includes(x.status)) return res.status(409).json({ error: 'nothing', message: '정리할 미리보기가 없어요.' });
  await getDb().run('UPDATE news_redrafts SET status = ?, updated_at = ? WHERE id = ?', ['discarded', nowIso(), x.id]);
  res.json({ ok: true });
}));
// 교체를 되돌리기: 교체 직전 내용으로
newsRouter.post('/news/:id/redraft/revert', wrap(async (req, res) => {
  const db = getDb();
  const row = await ownIssue(req);
  if (!row) return res.status(404).json({ error: 'not_found', message: '이 신문을 찾을 수 없어요.' });
  const x = await latestRedraft(row.id, req.user.id);
  if (!x || x.status !== 'applied' || !x.previous) return res.status(409).json({ error: 'nothing', message: '되돌릴 내용이 없어요.' });
  const p = JSON.parse(x.previous);
  await db.run('UPDATE newspapers SET title = ?, summary = ?, body = ?, reason = ?, question = ?, sources = ?, image = ? WHERE id = ? AND user_id = ?',
    [p.title, p.summary, p.body, p.reason, p.question, JSON.stringify(p.sources || []), p.image, row.id, req.user.id]);
  await db.run('UPDATE news_redrafts SET status = ?, updated_at = ? WHERE id = ?', ['reverted', nowIso(), x.id]);
  res.json({ ok: true, current: articleJson(await ownIssue(req)) });
}));
