// 나만의 주간신문: 한 주(일~토, 한국 시간) 동안 나눈 짧은 대화에서 관심사를 찾아 자료를 검색하고 기사 한 편
//
//  1) 계획: AI가 "어떤 말에서 관심사가 드러났나?"와 "그 말에서 찾아볼 구체적인 질문은?"에 답할 수 있으면 검색어를 정함
//           (검색어엔 주제에 필요한 일반 단어만 — 닉네임·대화 원문 제외). 답할 수 없으면 그 주는 건너뜀
//  2) 검색: 위키백과(한국어 → 영어) 검색 API로 문서를 찾고 원문(본문 앞부분)을 가져옴. 출처가 없으면 건너뜀
//  3) 작성: AI가 가져온 원문에서 확인한 내용만으로 짧은 기사를 씀 + 출처 링크 + '이번 주에 이 주제를 고른 이유' 한 줄
//  4) 발행: 다음 일요일 18:00(KST)부터 읽을 수 있음. 사용자·주차마다 한 줄(UNIQUE)이라 재접속·재시도로 두 번 생기지 않음.
//           서버가 쉬다 깨어나도 주기 작업과 '가판대를 열 때' 확인으로 빠진 호를 다시 만듦
import crypto from 'node:crypto';
import express from 'express';
import { getDb, nowIso } from './db.js';
import { requireUser, wrap } from './auth.js';
import { askJson, line } from './ai.js';
import { now, weekStartOf, issueDateOf, publishAtOf, weekEndOf } from './kst.js';

const WIKI = {
  ko: (process.env.WIKI_API_KO || 'https://ko.wikipedia.org/w/api.php'),
  en: (process.env.WIKI_API_EN || 'https://en.wikipedia.org/w/api.php'),
  commons: (process.env.WIKI_API_COMMONS || 'https://commons.wikimedia.org/w/api.php'), // 대표 사진 검색
};
const WIKI_PAGE = { ko: 'https://ko.wikipedia.org/wiki/', en: 'https://en.wikipedia.org/wiki/' };
// 위키미디어 이용 정책: 요청자 이름에 연락할 수 있는 주소를 넣어야 요청 제한이 덜 걸림 (사이트 주소만, 개인 정보 없음)
const UA = `HaruHanjang/1.0 (${process.env.PUBLIC_URL || 'https://haru-hanjang.onrender.com'}; weekly newspaper of a personal diary app)`;

const PLAN_PROMPT = `[신문-계획] 너는 개인 주간신문의 편집자야. 아래는 사용자가 한 주 동안 일기 앱에서 AI와 짧게 나눈 대화야.
다음 두 가지에 답할 수 있는지 판단해:
 1) 사용자의 어떤 말에서 관심사가 드러났는가?
 2) 그 말에서 자료를 찾아볼 수 있는 구체적인 질문은 무엇인가? (예: "밤에 호수에 비친 불빛을 찍었는데 사진에서는 다 번졌어" → "밤에 찍은 호수 사진에서 불빛은 왜 번질까?")
- 대화가 한 번뿐이어도 두 질문에 답할 수 있으면 기사를 계획해. 관심사가 모호하면(예: "그냥 산책했어") 건너뛰어.
- 검색어는 주제에 필요한 일반 단어만(사람 이름·닉네임·사용자 문장을 그대로 쓰지 마), 백과사전 문서 제목처럼 짧게.
- 마지막 답은 JSON 하나만:
  {"skip":false,"evidence":"관심사가 드러난 사용자의 말을 짧게 요약(25자 이내)","question":"기사로 답할 질문","queries_ko":["한국어 검색어","한국어 검색어"],"query_en":"English search term"}
  또는 {"skip":true,"reason":"건너뛰는 이유"}`;

const WRITE_PROMPT = `[신문-기사] 너는 개인 주간신문의 기자야. 아래 '출처 원문'에서 확인한 내용만으로 질문에 답하는 짧은 기사를 써.
- 출처 원문에 없는 사실, 숫자, 인물은 쓰지 마. 확실하지 않으면 쓰지 마.
- 출처 원문이 영어여도 기사는 쉬운 우리말로 옮겨 써.
- title: 25자 이내.
- summary: 한 줄 요약(50자 이내). 기사에서 가장 흥미로운 사실 하나를 담아.
- body: 쉽고 따뜻한 한국어 4~5문단, 모두 합쳐 600자 이내. 이야기가 바뀌는 지점마다 새 문단, 한 문단은 1~3문장으로 짧게. 문단 사이는 빈 줄.
- reason: 편집자 메모 한두 문장(90자 이내). 사용자가 실제로 이야기한 요일과 내용이 이 기사로 어떻게 이어졌는지 보여 줘.
  예) "수요일에 밤 산책을 하면서 별이 잘 보이지 않는다고 이야기해서, 이번 주에는 도시의 밤하늘을 찾아봤어요." 사용자 문장을 길게 그대로 옮기지는 마.
- image: 대표 사진을 찾기 위한 장면 정리. scene은 본문에서 독자가 실제로 봐야 할 장면을 한 줄로(예: "해 질 녘, 상가 간판과 건물 창문에 불이 켜진 도심 거리"), query_en은 그 장면을 사진 저장소에서 찾을 영어 검색어(4~7단어, 예: "city street at dusk shop signs lit windows"), query_en_alt는 조금 더 넓은 검색어(2~4단어). 제목에서 단어 하나만 뽑지 마. kind는 장소·물건·사건처럼 실제로 찍을 수 있는 장면이면 "photo", 원리·구조·과정을 설명하는 기사(예: 빛이 렌즈에서 번지는 원리)라 실제 사진으로는 보여 주기 어려우면 "illustration"(그때 query_en은 도식 검색어, 예: "bokeh lens aperture diagram").
- used: 실제로 참고한 출처 번호 목록.
- 마지막 답은 JSON 하나만: {"title":"...","summary":"...","body":"...","reason":"...","image":{"kind":"photo","scene":"...","query_en":"...","query_en_alt":"..."},"used":[1,2]}`;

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

// ── 대표 사진: 본문에서 독자가 봐야 할 장면(scene)을 정리해 위키미디어 공용에서 사진을 검색하고, 장면과 맞는 후보만 ──
//  1) 검색: 장면을 영어 검색어로(넓은 검색어도 한 번) — 사진 파일(JPEG)만
//  2) 거르기: 이용 조건이 확인된 자유 라이선스, 가로로 긴 사진(약 4:3~21:9), 1000px 이상. 이모지·아이콘·클립아트·로고·지도·도식은 제외
//  3) 고르기: AI가 후보들의 파일 이름·설명만 보고 장면과 실제로 맞는 사진을 고르고, 그 사진 설명에 적힌 내용으로 캡션 한 줄. 맞는 게 없으면 이미지 없음
const FREE_LICENSE = /^(cc0|public domain|pd\b|pd-|cc[- ]by(-sa)?( \d(\.\d)?)?\b|attribution|gfdl|no restrictions)/i;
const NOT_PHOTO = /(emoji|emojione|noto|twemoji|icon|logo|symbol|clip ?art|clipart|cartoon|pictogram|flag|coat of arms|emblem|map\b|locator|diagram|chart|graph|scheme|drawing|illustration|svg|vector|sign language|screenshot|stamp|banknote)/i;
const stripHtml = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const firstHref = (h) => { const m = String(h || '').match(/href="([^"]+)"/); if (!m) return ''; const u = m[1]; return u.startsWith('//') ? `https:${u}` : u.startsWith('/') ? `https://commons.wikimedia.org${u}` : u; };
const PICK_PROMPT = `[신문-사진] 너는 신문 사진 편집자야. 아래 장면에 쓸 사진을 후보 중에서 골라. 너는 사진을 직접 볼 수 없으니 파일 이름과 설명만 근거로 판단해.
- 장면과 같은 모습이 찍힌 사진이 가장 좋아. 똑같은 장면이 없으면, 기사 주제를 독자가 한눈에 알아볼 수 있는 가까운 장면도 괜찮아.
  (예: 장면이 '뚜껑을 막 딴 탄산음료 병에서 솟는 거품'이면 '잔 속에서 올라오는 탄산 거품' 사진도 좋음)
- 기사 주제와 관련이 없거나, 이모지·아이콘·그림·로고처럼 실제 사진이 아니면 고르지 마. 고를 만한 게 없으면 0.
- caption: 고른 사진의 설명에 실제로 적혀 있는 내용만으로, 사진에 보이는 것을 한 줄(30자 이내) 한국어로. 기사 내용을 덧붙이지 마.
- 마지막 답은 JSON 하나만: {"choice":번호 또는 0,"caption":"..."}`;
/** 공용에서 사진 후보 검색 → [{ title, url, page, width, height, desc, artist, artistUrl, license, licenseUrl }] */
async function commonsPhotos(query, dbg) {
  const r = await wikiCall('commons', { action: 'query', generator: 'search', gsrnamespace: '6', gsrsearch: `${query} filetype:bitmap`, gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280' });
  return (r?.query?.pages || []).map((pg) => {
    const ii = pg.imageinfo?.[0] || {}; const meta = ii.extmetadata || {};
    return { title: pg.title, url: ii.thumburl, page: ii.descriptionurl, width: ii.width, height: ii.height, mime: ii.mime,
      desc: stripHtml(meta.ImageDescription?.value).slice(0, 220), cats: stripHtml(meta.Categories?.value).slice(0, 160),
      artist: stripHtml(meta.Artist?.value).slice(0, 60), artistUrl: firstHref(meta.Artist?.value),
      license: stripHtml(meta.LicenseShortName?.value), licenseUrl: stripHtml(meta.LicenseUrl?.value), usage: stripHtml(meta.UsageTerms?.value) };
  }).filter((c) => (dbg && dbg.push({ raw: 1 }), true)).filter((c) => c.url && c.mime === 'image/jpeg' && c.width >= 1000 && c.width / c.height >= 1.3 && c.width / c.height <= 2.4
    && FREE_LICENSE.test(c.license) && !/fair use|non-free/i.test(c.license + c.usage) && !NOT_PHOTO.test(`${c.title} ${c.desc} ${c.cats}`));
}
// 원리 기사용 2D 삽화(도식·설명 그림): 공용의 도면 파일(SVG 등)을 PNG로 받아 씀. 이모지·아이콘·로고·클립아트·국기·지도·문장은 여전히 제외
const NOT_ILLUSTRATION = /(emoji|emojione|noto|twemoji|icon|logo|symbol|clip ?art|clipart|pictogram|flag|coat of arms|emblem|map\b|locator|sign language|stamp|banknote|wordmark|button)/i;
const PICK_ILLUST_PROMPT = `[신문-삽화] 너는 신문 삽화 편집자야. 아래 원리를 설명하는 기사에 쓸 2D 도식·설명 그림을 후보 중에서 골라. 너는 그림을 직접 볼 수 없으니 파일 이름과 설명만 근거로 판단해.
- 기사에서 설명하는 원리·구조·과정을 실제로 그린 도식이면 좋아. 이모지·아이콘·로고·클립아트·장식 그림이나 주제와 다른 그림은 고르지 마. 고를 만한 게 없으면 0.
- caption: 고른 그림의 설명에 실제로 적혀 있는 내용만으로, 그림이 보여 주는 것을 한 줄(30자 이내) 한국어로.
- 마지막 답은 JSON 하나만: {"choice":번호 또는 0,"caption":"..."}`;
async function commonsIllustrations(query) {
  const r = await wikiCall('commons', { action: 'query', generator: 'search', gsrnamespace: '6', gsrsearch: `${query} filetype:drawing`, gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280' });
  return (r?.query?.pages || []).map((pg) => {
    const ii = pg.imageinfo?.[0] || {}; const meta = ii.extmetadata || {};
    return { title: pg.title, url: ii.thumburl, page: ii.descriptionurl, width: ii.width, height: ii.height, mime: ii.mime,
      desc: stripHtml(meta.ImageDescription?.value).slice(0, 220), cats: stripHtml(meta.Categories?.value).slice(0, 160),
      artist: stripHtml(meta.Artist?.value).slice(0, 60), artistUrl: firstHref(meta.Artist?.value),
      license: stripHtml(meta.LicenseShortName?.value), licenseUrl: stripHtml(meta.LicenseUrl?.value), usage: stripHtml(meta.UsageTerms?.value) };
  }).filter((c) => c.url && /svg|png/.test(c.mime || '') && c.width / c.height >= 1.15 && c.width / c.height <= 2.8
    && FREE_LICENSE.test(c.license) && !/fair use|non-free/i.test(c.license + c.usage) && !NOT_ILLUSTRATION.test(`${c.title} ${c.desc} ${c.cats}`));
}
/** 원리 기사의 2D 삽화 → { v: 5, kind: 'illustration', … } | { v: 5, none: true } | null */
async function findIllustration(req, scene, tries) {
  let cands = [];
  try {
    for (const q of tries) {
      for (const c of await commonsIllustrations(q)) if (!cands.some((x) => x.title === c.title)) cands.push(c);
      if (cands.length >= 8) break;
    }
  } catch (e) { console.warn('[news] illustration search failed:', e.message); return null; }
  cands = cands.slice(0, 12);
  if (!cands.length) return { v: 5, none: true, scene };
  const list = cands.map((c, i) => `[${i + 1}] ${c.title.replace(/^File:/, '')} — ${c.desc || '(설명 없음)'}${c.cats ? ` · 분류: ${c.cats}` : ''}`).join('\n');
  const topic = line(req?.topic, 140);
  const pick = await askJson(PICK_ILLUST_PROMPT, `원리: ${scene}${topic ? `\n기사 주제: ${topic}` : ''}\n\n후보:\n${list}`, { maxTokens: 600, temperature: 0.1, title: 'Haru Hanjang Newspaper' });
  if (!pick.ok) return null;
  const n = Number(pick.json.choice);
  if (!(n >= 1 && n <= cands.length)) return { v: 5, none: true, scene };
  const c = cands[n - 1];
  return { v: 5, kind: 'illustration', url: c.url, page: c.page, caption: line(pick.json.caption, 40) || line(c.desc, 40), artist: c.artist || '위키미디어 공용', artistUrl: c.artistUrl || c.page, license: c.license, licenseUrl: c.licenseUrl || c.page, scene };
}

/** 장면(scene)에 맞는 대표 사진 → { v: 5, url, page, caption, artist, artistUrl, license, licenseUrl, scene } | { v: 5, none: true } | null(연결 실패: 다음에 다시) */
export async function findScenePhoto(req) {
  const scene = line(req?.scene, 80), q1 = line(req?.query_en, 80), q2 = line(req?.query_en_alt, 60);
  if (!scene || !q1) return { v: 5, none: true };
  let cands = [];
  // 공용 검색은 검색어의 모든 단어가 들어간 파일만 찾으므로, 긴 검색어에서 결과가 적으면 앞쪽 4단어 → 3단어 → 넓은 검색어로 넓혀 감
  const words = q1.split(/\s+/);
  // 그래도 후보가 적으면 영어 출처 문서 제목(예: 'Carbonated water')으로 — 주제를 보여 주는 사진을 찾기 쉬움
  const topicTerms = (req?.topicTerms || []).map((t) => line(t, 60)).filter(Boolean);
  const tries = [...new Set([...[q1, words.slice(0, 4).join(' '), words.slice(0, 3).join(' '), q2].filter((q) => q && q.split(/\s+/).length >= 2), ...topicTerms])];
  if (req?.kind === 'illustration') return findIllustration(req, scene, tries); // 원리 기사: 사진 대신 2D 도식 (없으면 이미지 없음)
  try {
    for (const q of tries) {
      const raw = []; const got = await commonsPhotos(q, raw);
      req?.dbg?.push({ words: q.split(/\s+/).length, raw: raw.length, ok: got.length });
      for (const c of got) if (!cands.some((x) => x.title === c.title)) cands.push(c);
      if (cands.length >= 8) break;
    }
  } catch (e) { console.warn('[news] photo search failed:', e.message); return null; }
  cands = cands.slice(0, 12);
  if (!cands.length) return { v: 5, none: true, scene };
  const list = cands.map((c, i) => `[${i + 1}] ${c.title.replace(/^File:/, '')} — ${c.desc || '(설명 없음)'}${c.cats ? ` · 분류: ${c.cats}` : ''}`).join('\n');
  const topic = line(req?.topic, 140);
  req?.dbg?.push({ cands: cands.length });
  const pick = await askJson(PICK_PROMPT, `장면: ${scene}${topic ? `\n기사 주제: ${topic}` : ''}\n\n후보:\n${list}`, { maxTokens: 600, temperature: 0.1, title: 'Haru Hanjang Newspaper' });
  if (!pick.ok) return null;
  const n = Number(pick.json.choice);
  req?.dbg?.push({ choice: n });
  if (!(n >= 1 && n <= cands.length)) return { v: 5, none: true, scene };
  const c = cands[n - 1];
  return { v: 5, kind: 'photo', url: c.url, page: c.page, caption: line(pick.json.caption, 40) || line(c.desc, 40), artist: c.artist || '위키미디어 공용', artistUrl: c.artistUrl || c.page, license: c.license, licenseUrl: c.licenseUrl || c.page, scene };
}

/** 사용자 대화 원문이 검색어에 그대로 들어가지 않게 (8자 이상 겹치면 버림) */
function cleanQuery(q, answers, nickname) {
  const s = line(q, 40).replace(/["'“”‘’]/g, '');
  if (!s) return null;
  if (nickname && s.includes(nickname)) return null;
  const flat = answers.join(' ');
  if (s.length >= 8 && flat.includes(s)) return null;
  return s;
}

/**
// ── 임시 점검: 대표 이미지가 빠진 원인 (토큰 필요, 제목·본문·사용자 정보 없이 숫자·상태만) ──
export async function diagNewsImages(token, rerun = false) {
  if (crypto.createHash('sha256').update(String(token || '')).digest('hex') !== '0b9100e41eeaad4a1e1151f367d8c671c91ba8022a1b5d32b0232f07c268f3cc') return null;
  const rows = await getDb().all("SELECT id, issue_date, title, summary, body, sources, image FROM newspapers WHERE status = 'published' ORDER BY issue_date DESC LIMIT 8");
  const out = [];
  for (const [i, row] of rows.entries()) {
    let im = null; try { im = row.image ? JSON.parse(row.image) : null; } catch { im = 'bad'; }
    const o = { i, issue: row.issue_date, state: im == null ? 'null' : im === 'bad' ? 'bad' : im.none ? 'none' : 'ok', v: im?.v, kind: im?.kind };
    if (o.state === 'ok') { try { const r = await fetch(im.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }); o.http = r.status; o.type = r.headers.get('content-type'); o.host = new URL(im.url).host; } catch (e) { o.http = e.message; } }
    if (rerun && o.state !== 'ok' && i < 2) {
      const sources = JSON.parse(row.sources || '[]').map((x) => ({ ...x, lang: /\/\/en\./.test(x.url) ? 'en' : 'ko' }));
      const r = await askJson(FILL_PROMPT, `제목: ${row.title}\n\n본문:\n${row.body}\n\n출처:\n${sources.map((x, j) => `[${j + 1}] ${x.title} (${x.url})`).join('\n')}`, { maxTokens: 800, temperature: 0.3, title: 'Haru Hanjang Newspaper' });
      o.planOk = r.ok;
      if (r.ok) {
        const dbg = []; const req = r.json.image || {};
        o.planKind = req.kind; o.hasScene = !!req.scene; o.hasQuery = !!req.query_en;
        const found = await findScenePhoto({ ...req, topic: row.title, topicTerms: sources.filter((x) => x.lang === 'en').map((x) => x.title), dbg }).catch((e) => ({ err: e.message }));
        o.steps = dbg; o.retry = found == null ? 'null(연결 실패)' : found.err ? found.err : found.none ? 'none' : 'found';
      }
    }
    out.push(o);
  }
  return out;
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
  // 한국어 검색어 최대 2개 + 영어 1개 (한국어 문서가 없거나 짧은 주제도 영어 위키백과에서 찾도록)
  const queries = [
    ...(Array.isArray(plan.json.queries_ko) ? plan.json.queries_ko : []).map((q) => ['ko', cleanQuery(q, answers, nickname)]).filter(([, q]) => q).slice(0, 2),
    ['en', cleanQuery(plan.json.query_en, answers, nickname)],
  ].filter(([, q]) => q);
  // 2) 검색 (검색어만 외부로)
  const sources = [];
  try {
    for (const [lang, q] of queries) {
      for (const s of (await wikiSearch(lang, q)).map((x) => ({ ...x, lang }))) if (!sources.some((x) => x.url === s.url) && sources.length < 5) sources.push(s); // 한국어 최대 4 + 영어 최소 1
    }
  } catch (e) { console.warn('[news] search failed:', e.message); return { status: 'retry', step: 'search', why: e.message, queries }; }
  if (!sources.length) return { status: 'skipped', skip_reason: 'no_sources', queries };
  // 3) 작성: 원문에서 확인한 내용만
  const question = line(plan.json.question, 100);
  const srcText = sources.map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n원문: ${s.text}`).join('\n\n');
  const art = await askJson(WRITE_PROMPT, `질문: ${question}\n관심사가 드러난 말(요약): ${line(plan.json.evidence, 60)}\n\n이번 주 대화:\n${convo}\n\n출처 원문:\n${srcText}`, { maxTokens: 3000, temperature: 0.4, timeoutMs: 40000, title: 'Haru Hanjang Newspaper' });
  if (!art.ok) return { status: 'retry', step: 'write', why: art.status, raw: art.raw, queries };
  const used = (Array.isArray(art.json.used) ? art.json.used : []).map(Number).filter((n) => n >= 1 && n <= sources.length);
  const title = line(art.json.title, 60), body = String(art.json.body || '').trim().replace(/\n{3,}/g, '\n\n').slice(0, 1600), reason = line(art.json.reason, 160);
  const summary = line(art.json.summary, 90);
  if (!title || !body || !used.length) return { status: 'skipped', skip_reason: 'no_grounded_article', queries };
  // 4) 대표 사진: 본문에서 정리한 장면으로 검색해 맞는 사진만 (못 찾으면 이미지 없이 발행, 연결 실패면 나중에 예전 호 채우기에서 다시)
  const im = art.json.image || {};
  const image = await findScenePhoto({ ...im, topic: `${title} — ${summary}`, topicTerms: [...new Set(used)].map((n) => sources[n - 1]).filter((x) => x.lang === 'en').map((x) => x.title), query_en: cleanQuery(im.query_en, answers, nickname), query_en_alt: cleanQuery(im.query_en_alt, answers, nickname) });
  return { status: 'published', title, summary, body, reason, question, queries, image, sources: [...new Set(used)].map((n) => ({ title: sources[n - 1].title, url: sources[n - 1].url })) };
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

// ── 이미 발행된 예전 호 채우기: 한 줄 요약과 대표 이미지가 없는 호에만 (제목·본문·출처·발행일은 그대로) ──
const FILL_PROMPT = `[신문-보충] 너는 개인 주간신문의 편집자야. 이미 발행된 아래 기사에 덧붙일 두 가지를 정해.
- summary: 한 줄 요약(50자 이내). 기사 본문에 있는 내용 중 가장 흥미로운 사실 하나. 본문에 없는 사실은 쓰지 마.
- image: 대표 사진을 찾기 위한 장면 정리. scene은 본문에서 독자가 실제로 봐야 할 장면을 한 줄로(예: "해 질 녘, 상가 간판과 건물 창문에 불이 켜진 도심 거리"), query_en은 그 장면을 사진 저장소에서 찾을 영어 검색어(4~7단어), query_en_alt는 조금 더 넓은 검색어(2~4단어). 제목에서 단어 하나만 뽑지 마. kind는 장소·물건·사건처럼 실제로 찍을 수 있는 장면이면 "photo", 원리·구조·과정을 설명하는 기사(예: 빛이 렌즈에서 번지는 원리)라 실제 사진으로는 보여 주기 어려우면 "illustration"(그때 query_en은 도식 검색어, 예: "bokeh lens aperture diagram").
- 마지막 답은 JSON 하나만: {"summary":"...","image":{"kind":"photo","scene":"...","query_en":"...","query_en_alt":"..."}}`;
/** row(발행된 예전 호) 하나 채우기. 맞는 사진이 없으면 {v:2,none:true}로 표시해 다시 찾지 않음. AI·검색 연결이 안 되면 다음에 다시 */
async function fillIssue(row) {
  const db = getDb();
  const sources = JSON.parse(row.sources || '[]').map((x) => ({ ...x, lang: /\/\/en\./.test(x.url) ? 'en' : 'ko' }));
  let summary = row.summary, im = {};
  if (!summary || row.image == null) {
    const r = await askJson(FILL_PROMPT, `제목: ${row.title}\n\n본문:\n${row.body}\n\n출처:\n${sources.map((x, i) => `[${i + 1}] ${x.title} (${x.url})`).join('\n')}`, { maxTokens: 800, temperature: 0.3, title: 'Haru Hanjang Newspaper' });
    if (!r.ok) return 'retry';
    if (!summary) summary = line(r.json.summary, 90) || null;
    im = r.json.image || {};
  }
  let image = row.image;
  if (image == null) {
    const found = await findScenePhoto({ ...im, topic: `${row.title} — ${summary || ''}`, topicTerms: sources.filter((x) => x.lang === 'en').map((x) => x.title) });
    if (!found) { if (summary !== row.summary) await db.run('UPDATE newspapers SET summary = ? WHERE id = ?', [summary, row.id]); return 'retry'; }
    image = JSON.stringify(found);
  }
  await db.run('UPDATE newspapers SET summary = ?, image = ? WHERE id = ?', [summary, image, row.id]);
  return /"none":true/.test(image) ? 'no_image' : 'image';
}
/** 예전 방식으로 고른 대표 이미지(출처 문서 안의 그림: 이모지 등이 섞일 수 있었음)는 비워 새 방식으로 다시 고름 */
async function resetOldImages() {
  await getDb().run("UPDATE newspapers SET image = NULL WHERE status = 'published' AND image IS NOT NULL AND ((image NOT LIKE '%\"v\":3%' AND image NOT LIKE '%\"v\":4%' AND image NOT LIKE '%\"v\":5%') OR (image LIKE '%\"none\":true%' AND image NOT LIKE '%\"v\":5%'))");
}
let filling = null;
/** 요약이나 이미지가 비어 있는 발행된 호들을 채움 (한 번에 한 작업, 위키미디어 요청이 몰리지 않게 천천히) */
export function fillOldIssues(userId = null, limit = 30) {
  if (filling) return filling;
  filling = (async () => {
    await resetOldImages();
    const rows = await getDb().all(`SELECT * FROM newspapers WHERE status = 'published' AND (summary IS NULL OR image IS NULL) ${userId ? 'AND user_id = ?' : ''} ORDER BY issue_date LIMIT ${limit}`, userId ? [userId] : []);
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
  return { id: r.id, issueDate: r.issue_date, year: y, month: m, weekStart: r.week_start, title: r.title, summary: r.summary || null, body: r.body, reason: r.reason, question: r.question, sources: JSON.parse(r.sources || '[]'), image };
};

export const newsRouter = express.Router();
newsRouter.use('/news', requireUser);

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
