// 주간신문의 외부 자료 검색 (웹 검색 서비스 교체 가능)
//
//  - 검색 서비스는 WEB_SEARCH_PROVIDER로 고름: 'tavily'(기본, TAVILY_API_KEY가 있을 때) | 'none'(웹 검색 안 함 → 위키백과만)
//    다른 서비스(예: OpenRouter 웹 검색)를 붙일 때는 아래 PROVIDERS에 같은 모양의 search 함수 하나를 더하면 됨
//      search(query, { recent, lang }) → { ok: true, results: [{ title, url, site, published, text }] }
//                                     | { ok: false, reason: 'quota' | 'auth' | 'error' }
//  - 외부로 나가는 것은 개인정보를 뺀 검색어 한 줄뿐 (일기·대화 원문·닉네임·계정 정보 없음)
//  - 무료 사용량 보호: 그달(한국 시간) 보낸 검색 수를 DB에 세고 WEB_SEARCH_MONTHLY_LIMIT(기본 900)에 닿으면,
//    또는 서비스가 '한도 초과'라고 답하면 그달은 더 보내지 않음 → 신문은 위키백과 검색으로 대체
//    (Tavily 무료 요금제는 매달 1,000 크레딧, 기본 검색 1회 = 1 크레딧. 종량제(Pay-as-you-go)를 켜지 않으면 결제되지 않음)
import { getDb, nowIso } from './db.js';
import { now, kstDate } from './kst.js';
import { noteEvent } from './ops.js';

const TAVILY_URL = (process.env.TAVILY_API_URL || 'https://api.tavily.com').replace(/\/$/, '');
const MONTHLY_LIMIT = Math.max(0, Number(process.env.WEB_SEARCH_MONTHLY_LIMIT ?? 900));

// 광고·출처가 불분명한 블로그·커뮤니티·SNS·동영상·사전형 위키 — 검색 단계에서 빼고, 남은 것도 AI가 신뢰도를 다시 판단
export const LOW_TRUST = ['blog.naver.com', 'm.blog.naver.com', 'cafe.naver.com', 'kin.naver.com', 'post.naver.com', 'tistory.com', 'brunch.co.kr', 'velog.io',
  'medium.com', 'blogspot.com', 'wordpress.com', 'namu.wiki', 'dcinside.com', 'theqoo.net', 'fmkorea.com', 'ruliweb.com', 'clien.net', 'instiz.net',
  'reddit.com', 'quora.com', 'pinterest.com', 'youtube.com', 'tiktok.com', 'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'threads.net',
  'linkedin.com', 'namu.moe', 'coupang.com', 'gmarket.co.kr', '11st.co.kr', 'amazon.com', 'aliexpress.com', 'tripadvisor.com'];
const lowTrust = (url) => { try { const h = new URL(url).hostname.replace(/^www\./, ''); return LOW_TRUST.some((d) => h === d || h.endsWith(`.${d}`)); } catch { return true; } };
export const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// ── 검색 서비스들 ──
const PROVIDERS = {
  tavily: {
    key: () => process.env.TAVILY_API_KEY || '',
    /** Tavily 검색 1회(기본 깊이 = 1 크레딧). 본문(raw_content)도 함께 받아 원문 확인에 씀 */
    async search(query, { recent = false } = {}) {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000);
      try {
        const r = await fetch(`${TAVILY_URL}/search`, {
          method: 'POST', signal: ctrl.signal,
          headers: { Authorization: `Bearer ${this.key()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query, search_depth: 'basic', max_results: 8, include_raw_content: 'text', include_answer: false, include_images: false, include_usage: true,
            topic: recent ? 'news' : 'general', ...(recent ? { time_range: 'month' } : {}), exclude_domains: LOW_TRUST,
          }),
        });
        // 401 키 오류, 429 요청이 너무 잦음, 432 요금제 한도 초과, 433 종량제 한도 초과
        if (r.status === 432 || r.status === 433) return { ok: false, reason: 'quota' };
        if (r.status === 429) return { ok: false, reason: 'busy' }; // 잠시 너무 잦음 (한도 소진 아님)
        if (r.status === 401 || r.status === 403) return { ok: false, reason: 'auth' };
        if (!r.ok) return { ok: false, reason: 'error', status: r.status };
        const j = await r.json();
        return { ok: true, credits: Number(j.usage?.credits ?? 1), results: (j.results || []).map((x) => ({ title: clean(x.title, 140), url: String(x.url || ''), site: siteOf(x.url), published: clean(x.published_date, 40), text: clean(x.raw_content || x.content, 6000), snippet: clean(x.content, 400) })) };
      } catch (e) { return { ok: false, reason: 'error', status: e.name === 'AbortError' ? 'timeout' : e.message }; } finally { clearTimeout(timer); }
    },
  },
  none: { key: () => '', async search() { return { ok: false, reason: 'off' }; } },
};

export function providerName() {
  const want = (process.env.WEB_SEARCH_PROVIDER || 'tavily').toLowerCase();
  return PROVIDERS[want] ? want : 'none';
}
const monthOf = (ms = now()) => kstDate(ms).slice(0, 7);

/** 이번 달 사용량 { provider, configured, month, calls, limit, exhausted, available } */
export async function usage() {
  const name = providerName(), p = PROVIDERS[name];
  const row = await getDb().get('SELECT calls, exhausted FROM search_usage WHERE month = ? AND provider = ?', [monthOf(), name]);
  const calls = Number(row?.calls || 0), exhausted = !!Number(row?.exhausted || 0) || calls >= MONTHLY_LIMIT;
  const configured = name !== 'none' && !!p.key();
  return { provider: name, configured, month: monthOf(), calls, limit: MONTHLY_LIMIT, exhausted, available: configured && !exhausted };
}

async function count(name, exhausted = false) {
  await getDb().run(`INSERT INTO search_usage (month, provider, calls, exhausted, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (month, provider) DO UPDATE SET calls = search_usage.calls + excluded.calls, exhausted = CASE WHEN excluded.exhausted = 1 THEN 1 ELSE search_usage.exhausted END, updated_at = excluded.updated_at`,
  [monthOf(), name, exhausted ? 0 : 1, exhausted ? 1 : 0, nowIso()]);
}

/**
 * 웹 검색 1회 (호출하는 쪽이 신문 한 호당 횟수를 셈)
 * → { ok: true, results } | { ok: false, reason: 'unavailable' | 'quota' | 'auth' | 'error' }
 * 결과에서 출처가 불분명한 사이트와 본문이 너무 짧은 페이지는 뺌
 */
export async function webSearch(query, opts = {}) {
  const u = await usage();
  if (!u.available) return { ok: false, reason: u.configured ? 'quota' : 'unavailable' };
  const name = u.provider;
  await count(name); // 보내기 전에 셈 (실패해도 크레딧이 쓰였을 수 있으므로)
  const r = await PROVIDERS[name].search(clean(query, 120), opts);
  if (!r.ok) {
    noteEvent('websearch', `${name}_${r.reason}${r.status && r.reason === 'error' ? `_${r.status}` : ''}`);
    if (r.reason === 'quota') { await count(name, true); console.warn('[websearch] 무료 사용량 소진 — 이번 달은 위키백과 검색으로 대체'); }
    else console.warn(`[websearch] ${name} 검색 실패: ${r.reason} ${r.status || ''}`);
    return r;
  }
  const seen = new Set();
  const results = r.results.filter((x) => /^https?:\/\//.test(x.url) && !lowTrust(x.url) && x.text.length >= 200 && !seen.has(x.url) && seen.add(x.url));
  return { ok: true, results, raw: r.results.length, credits: r.credits ?? 1 };
}

// ── 관리자 페이지용 ──
/** 달별 사용량 기록 (이 서버가 보낸 검색 수) */
export async function usageHistory() {
  const rows = await getDb().all('SELECT month, provider, calls, exhausted FROM search_usage ORDER BY month DESC LIMIT 24', []);
  return rows.map((r) => ({ month: r.month, provider: r.provider, calls: Number(r.calls), exhausted: !!Number(r.exhausted) }));
}
/** Tavily 계정의 실제 사용량 (GET /usage — 크레딧을 쓰지 않는 조회). 10분 캐시, 실패하면 null */
let acct = { at: 0, value: null };
export async function tavilyAccount() {
  const key = PROVIDERS.tavily.key();
  if (!key) return { ok: false, reason: 'no_key' };
  if (Date.now() - acct.at < 10 * 60_000 && acct.value) return acct.value;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${TAVILY_URL}/usage`, { headers: { Authorization: `Bearer ${key}` }, signal: ctrl.signal });
    if (!r.ok) return { ok: false, reason: `http_${r.status}` };
    const j = await r.json();
    const n = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
    const value = { ok: true, plan: j.account?.current_plan ? String(j.account.current_plan).slice(0, 40) : null,
      keyUsage: n(j.key?.usage), keyLimit: n(j.key?.limit), planUsage: n(j.account?.plan_usage), planLimit: n(j.account?.plan_limit), payg: n(j.account?.paygo_usage), paygLimit: n(j.account?.paygo_limit) };
    acct = { at: Date.now(), value };
    return value;
  } catch (e) { return { ok: false, reason: e.name === 'AbortError' ? 'timeout' : 'network' }; } finally { clearTimeout(timer); }
}
