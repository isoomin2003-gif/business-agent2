// 주간신문 대표 이미지: 기사에서 정리한 장면으로 위키미디어 공용 + Openverse에서 찾고, 이용 조건·주소를 확인한 것만
//
//  1) 검색어: AI가 정리한 영어 검색어(4~7단어) → 앞쪽 4단어 → 3단어 → 넓은 검색어 → 다른 표현 검색어 → 영어 출처 문서 제목
//     (공용 검색은 모든 단어가 들어간 파일만 찾아서 긴 검색어는 결과가 0일 때가 많음 — 짧게 넓혀 감). 검색어는 최대 6개
//  2) 거르기: 자유 라이선스(CC0·퍼블릭 도메인·CC BY·CC BY-SA, 비영리·변경금지·공정 이용 제외), 가로 사진, 1000px 이상,
//     이모지·아이콘·클립아트·로고·지도 제외
//  3) 고르기: AI가 파일 이름·설명만 보고 장면과 맞는 후보를 최대 3개 순서대로 → 주소가 실제로 열리는(이미지로 응답하는) 첫 후보
//  4) 사진이 없으면 원리를 보여 주는 2D 도식·설명 그림으로 한 번 더. 그래도 없으면 이미지 없음(신문은 이미지 없이도 읽기 좋은 배치)
//  결과: { v: 6, kind, url, page, caption, artist, artistUrl, license, licenseUrl, source, scene }
//      | { v: 6, none: true, scene } (찾아봤지만 없음) | null (연결 실패: 다음에 다시)
import { askJson, line } from './ai.js';
import { noteEvent } from './ops.js';

const COMMONS = process.env.WIKI_API_COMMONS || 'https://commons.wikimedia.org/w/api.php';
const OPENVERSE = (process.env.OPENVERSE_BASE_URL || 'https://api.openverse.org/v1').replace(/\/$/, '');
const OPENVERSE_TOKEN = process.env.OPENVERSE_TOKEN || '';
const UA = `HaruHanjang/1.0 (${process.env.PUBLIC_URL || 'https://haru-hanjang.onrender.com'}; weekly newspaper of a personal diary app)`;
const MAX_QUERIES = 6;

const FREE_LICENSE = /^(cc0|public domain|pd\b|pd-|cc[- ]by(-sa)?( \d(\.\d)?)?\b|attribution|gfdl|no restrictions)/i;
const NOT_FREE = /fair use|non-free|\bnc\b|noncommercial|non-commercial|\bnd\b|noderiv/i;
const NOT_PHOTO = /(emoji|emojione|noto|twemoji|icon|logo|symbol|clip ?art|clipart|cartoon|pictogram|flag|coat of arms|emblem|map\b|locator|diagram|chart|graph|scheme|drawing|illustration|svg|vector|sign language|screenshot|stamp|banknote)/i;
const NOT_ILLUSTRATION = /(emoji|emojione|noto|twemoji|icon|logo|symbol|clip ?art|clipart|pictogram|flag|coat of arms|emblem|map\b|locator|sign language|stamp|banknote|wordmark|button)/i;
const stripHtml = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const firstHref = (h) => { const m = String(h || '').match(/href="([^"]+)"/); if (!m) return ''; const u = m[1]; return u.startsWith('//') ? `https:${u}` : u.startsWith('/') ? `https://commons.wikimedia.org${u}` : u; };

async function getJson(url, headers = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json', ...headers }, signal: ctrl.signal });
      if ((r.status === 429 || r.status === 503) && attempt < 2) {
        const wait = Math.min(8000, (Number(r.headers.get('retry-after')) || 2 * (attempt + 1)) * 1000);
        await r.body?.cancel().catch(() => {}); await new Promise((ok) => setTimeout(ok, wait)); continue;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
}

// ── 후보 검색 ──
async function commons(query, kind) {
  const p = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', maxlag: '5', action: 'query', generator: 'search', gsrnamespace: '6',
    gsrsearch: `${query} filetype:${kind === 'photo' ? 'bitmap' : 'drawing'}`, gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280' });
  const r = await getJson(`${COMMONS}?${p}`);
  return (r?.query?.pages || []).map((pg) => {
    const ii = pg.imageinfo?.[0] || {}; const meta = ii.extmetadata || {};
    return { id: `c:${pg.title}`, title: pg.title.replace(/^File:/, ''), url: ii.thumburl, page: ii.descriptionurl, width: ii.width, height: ii.height, mime: ii.mime,
      desc: stripHtml(meta.ImageDescription?.value).slice(0, 220), cats: stripHtml(meta.Categories?.value).slice(0, 160),
      artist: stripHtml(meta.Artist?.value).slice(0, 60), artistUrl: firstHref(meta.Artist?.value), source: '위키미디어 공용',
      license: stripHtml(meta.LicenseShortName?.value), licenseUrl: stripHtml(meta.LicenseUrl?.value), usage: stripHtml(meta.UsageTerms?.value) };
  }).filter((c) => c.url && (kind === 'photo' ? c.mime === 'image/jpeg' : /svg|png/.test(c.mime || '')));
}
const OV_LICENSE = { cc0: 'CC0', pdm: 'Public Domain Mark', by: 'CC BY', 'by-sa': 'CC BY-SA' };
async function openverse(query, kind) {
  const p = new URLSearchParams({ q: query.slice(0, 80), license: 'cc0,pdm,by,by-sa', category: kind === 'photo' ? 'photograph' : 'illustration,digitized_artwork', page_size: '20', mature: 'false' });
  const r = await getJson(`${OPENVERSE}/images/?${p}`, OPENVERSE_TOKEN ? { Authorization: `Bearer ${OPENVERSE_TOKEN}` } : {});
  return (r?.results || []).filter((x) => OV_LICENSE[x.license]).map((x) => ({
    id: `o:${x.id}`, title: stripHtml(x.title).slice(0, 120) || '(제목 없음)', url: x.url, page: x.foreign_landing_url || x.url, width: Number(x.width) || 0, height: Number(x.height) || 0,
    mime: kind === 'photo' ? 'image/jpeg' : 'image/png', desc: (x.tags || []).map((t) => t.name).slice(0, 12).join(', '), cats: x.source || '',
    artist: stripHtml(x.creator).slice(0, 60), artistUrl: x.creator_url || x.foreign_landing_url || '', source: `Openverse · ${x.source || x.provider || ''}`.replace(/ · $/, ''),
    license: `${OV_LICENSE[x.license]}${x.license_version && !/^(cc0|pdm)$/.test(x.license) ? ` ${x.license_version}` : ''}`, licenseUrl: x.license_url || '', usage: '',
  }));
}
function usable(c, kind) {
  const r = c.width / c.height;
  if (!(c.width && c.height)) return false;
  if (!FREE_LICENSE.test(c.license) || NOT_FREE.test(`${c.license} ${c.usage}`)) return false;
  if (kind === 'photo') return c.width >= 1000 && r >= 1.3 && r <= 2.4 && !NOT_PHOTO.test(`${c.title} ${c.desc} ${c.cats}`);
  return r >= 1.15 && r <= 2.8 && !NOT_ILLUSTRATION.test(`${c.title} ${c.desc} ${c.cats}`);
}

/** 이미지 주소가 실제로 열리는지 (앞부분만 받아 이미지 응답인지 확인) */
export async function imageOpens(url) {
  if (!/^https?:\/\//.test(url || '')) return false;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-2047' }, redirect: 'follow', signal: ctrl.signal });
    await r.body?.cancel().catch(() => {});
    return (r.status === 200 || r.status === 206) && /^image\//.test(r.headers.get('content-type') || '');
  } catch { return false; } finally { clearTimeout(timer); }
}

const PICK = {
  photo: `[신문-사진] 너는 신문 사진 편집자야. 아래 장면에 쓸 사진을 후보 중에서 골라. 너는 사진을 직접 볼 수 없으니 파일 이름·설명·태그만 근거로 판단해.
- 장면과 같은 모습이 찍힌 사진이 가장 좋아. 똑같은 장면이 없으면, 기사 주제를 독자가 한눈에 알아볼 수 있는 가까운 장면도 괜찮아.
  (예: 장면이 '뚜껑을 막 딴 탄산음료 병에서 솟는 거품'이면 '잔 속에서 올라오는 탄산 거품' 사진도 좋음)
- 기사 주제와 관련이 없거나, 이모지·아이콘·그림·로고·광고처럼 실제 사진이 아니면 고르지 마.
- 맞는 후보를 좋은 순서로 최대 3개. 고를 만한 게 없으면 빈 목록.
- caption: 그 사진의 설명에 실제로 적혀 있는 내용만으로, 사진에 보이는 것을 한 줄(30자 이내) 한국어로. 기사 내용을 덧붙이지 마.
- 마지막 답은 JSON 하나만: {"choices":[{"n":번호,"caption":"..."}]}`,
  illustration: `[신문-삽화] 너는 신문 삽화 편집자야. 아래 원리를 설명하는 기사에 쓸 2D 도식·설명 그림을 후보 중에서 골라. 너는 그림을 직접 볼 수 없으니 파일 이름·설명·태그만 근거로 판단해.
- 기사에서 설명하는 원리·구조·과정을 실제로 그린 도식이면 좋아. 이모지·아이콘·로고·클립아트·장식 그림이나 주제와 다른 그림은 고르지 마.
- 맞는 후보를 좋은 순서로 최대 3개. 고를 만한 게 없으면 빈 목록.
- caption: 그 그림의 설명에 실제로 적혀 있는 내용만으로, 그림이 보여 주는 것을 한 줄(30자 이내) 한국어로.
- 마지막 답은 JSON 하나만: {"choices":[{"n":번호,"caption":"..."}]}`,
};

/** 한 종류(사진 또는 삽화)로 찾기 → 결과 | 'none' | null(연결 실패) */
async function findKind(kind, scene, topic, tries) {
  const cands = []; let failed = 0;
  for (const q of tries) {
    const got = await Promise.allSettled([commons(q, kind), openverse(q, kind)]);
    for (const g of got) {
      if (g.status === 'rejected') { failed++; continue; }
      for (const c of g.value) if (usable(c, kind) && !cands.some((x) => x.url === c.url || x.id === c.id)) cands.push(c);
    }
    if (cands.length >= 10) break;
  }
  if (!cands.length) return failed >= tries.length * 2 ? null : 'none'; // 두 곳 모두 매번 연결 실패면 다음에 다시
  const list = cands.slice(0, 14);
  const text = list.map((c, i) => `[${i + 1}] ${c.title} — ${c.desc || '(설명 없음)'}${c.cats ? ` · 분류: ${c.cats}` : ''}`).join('\n');
  const pick = await askJson(PICK[kind], `${kind === 'photo' ? '장면' : '원리'}: ${scene}${topic ? `\n기사 주제: ${topic}` : ''}\n\n후보:\n${text}`, { maxTokens: 700, temperature: 0.1, title: 'Haru Hanjang Newspaper' });
  if (!pick.ok) return null;
  const choices = Array.isArray(pick.json.choices) ? pick.json.choices : pick.json.choice ? [{ n: pick.json.choice, caption: pick.json.caption }] : [];
  for (const ch of choices.slice(0, 3)) {
    const c = list[Number(ch?.n) - 1];
    if (!c || !(await imageOpens(c.url))) continue; // 열리지 않는 주소는 저장하지 않음
    return { v: 6, kind, url: c.url, page: c.page, caption: line(ch.caption, 40) || line(c.desc, 40), artist: c.artist || c.source, artistUrl: c.artistUrl || c.page,
      license: c.license, licenseUrl: c.licenseUrl || c.page, source: c.source, scene };
  }
  return 'none';
}

/**
 * req: { kind: 'photo'|'illustration', scene, query_en, query_en_alt, queries_alt: [..], topic, topicTerms: [..] }
 */
export async function findImage(req) {
  const scene = line(req?.scene, 80), q1 = line(req?.query_en, 80), q2 = line(req?.query_en_alt, 60);
  if (!scene || !q1) return { v: 6, none: true };
  const words = q1.split(/\s+/);
  const alts = (Array.isArray(req?.queries_alt) ? req.queries_alt : []).map((q) => line(q, 60));
  const topicTerms = (req?.topicTerms || []).map((t) => line(t, 60));
  const tries = [...new Set([q1, words.slice(0, 4).join(' '), words.slice(0, 3).join(' '), q2, ...alts, ...topicTerms].filter((q) => q && q.length >= 3))].slice(0, MAX_QUERIES);
  const topic = line(req?.topic, 140);
  const order = req?.kind === 'illustration' ? ['illustration', 'photo'] : ['photo', 'illustration'];
  let offline = false;
  for (const kind of order) {
    const r = await findKind(kind, scene, topic, tries).catch((e) => { console.warn('[news] image search failed:', e.message); noteEvent('image', /HTTP \d+/.test(e.message) ? e.message.replace(/\s+/g, '_') : e.name === 'AbortError' ? 'timeout' : 'error'); return null; });
    if (r && r !== 'none') return r;
    if (r === null) offline = true;
  }
  return offline ? null : { v: 6, none: true, scene };
}
