// OpenRouter에 짧게 묻고 JSON 하나를 받는 공통 함수 (대화 질문·신문 기사에서 씀)
import { config } from './config.js';
import { noteEvent } from './ops.js';

/** { ok: true, json } | { ok: false, status: 'no_key' | 'api_error' | 'bad_json' } */
export async function askJson(system, user, opts = {}) {
  const r = await askOnce(system, user, opts);
  // 답이 길이 제한에 걸려 잘렸으면 한 번만 넉넉하게 다시
  if (!r.ok && r.status === 'bad_json' && r.truncated) return askOnce(system, user, { ...opts, maxTokens: (opts.maxTokens || 1500) * 2 });
  return r;
}

async function askOnce(system, user, { maxTokens = 1500, temperature = 0.7, timeoutMs = 25000, title = 'Haru Hanjang' } = {}) {
  if (!config.openrouter.apiKey) return { ok: false, status: 'no_key' };
  noteEvent('openrouter', 'request');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.openrouter.baseUrl}/chat/completions`, {
      method: 'POST', signal: ctrl.signal,
      headers: { Authorization: `Bearer ${config.openrouter.apiKey}`, 'Content-Type': 'application/json', ...(config.publicUrl ? { 'HTTP-Referer': config.publicUrl } : {}), 'X-Title': title },
      body: JSON.stringify({ model: config.openrouter.model, temperature, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!res.ok) { console.warn(`[ai] OpenRouter HTTP ${res.status}`); noteEvent('openrouter', `http_${res.status}`); return { ok: false, status: 'api_error' }; }
    const choice = (await res.json())?.choices?.[0];
    const content = String(choice?.message?.content || '');
    const truncated = choice?.finish_reason === 'length';
    try { return { ok: true, json: JSON.parse(content.match(/\{[\s\S]*\}/)?.[0] || '') }; } catch { console.warn(`[ai] JSON이 아닌 응답: ${content.slice(0, 200)}`); noteEvent('openrouter', truncated ? 'truncated' : 'bad_json'); return { ok: false, status: 'bad_json', truncated, raw: content.slice(0, 600) }; }
  } catch (e) {
    console.warn(`[ai] OpenRouter error: ${e.message}`);
    noteEvent('openrouter', e.name === 'AbortError' ? 'timeout' : 'network');
    return { ok: false, status: 'api_error' };
  } finally { clearTimeout(timer); }
}

/** 한 줄 문자열로 정리 */
export const line = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** OpenRouter 키의 사용량·한도 (GET /key — 비용이 들지 않는 조회). 10분 캐시. 금액 단위는 USD 크레딧 */
let keyInfo = { at: 0, value: null };
export async function openrouterKeyInfo() {
  if (!config.openrouter.apiKey) return { ok: false, reason: 'no_key' };
  if (Date.now() - keyInfo.at < 10 * 60_000 && keyInfo.value) return keyInfo.value;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${config.openrouter.baseUrl}/key`, { headers: { Authorization: `Bearer ${config.openrouter.apiKey}` }, signal: ctrl.signal });
    if (!r.ok) return { ok: false, reason: `http_${r.status}` };
    const d = (await r.json())?.data || {};
    const n = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));
    const value = { ok: true, model: config.openrouter.model, usage: n(d.usage), usageDaily: n(d.usage_daily), usageWeekly: n(d.usage_weekly), usageMonthly: n(d.usage_monthly),
      limit: n(d.limit), limitRemaining: n(d.limit_remaining), limitReset: d.limit_reset ? String(d.limit_reset).slice(0, 20) : null, freeTier: d.is_free_tier == null ? null : !!d.is_free_tier };
    keyInfo = { at: Date.now(), value };
    return value;
  } catch (e) { return { ok: false, reason: e.name === 'AbortError' ? 'timeout' : 'network' }; } finally { clearTimeout(timer); }
}
