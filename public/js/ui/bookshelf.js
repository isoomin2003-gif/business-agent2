// 책장: 연도별 책장(1~12월 책, ◀ ▶로 지난해) + '기억 찾기'
// 일반 화면은 질문 → 짧은 답 → 관련 일기 카드만. 검색 과정(검색어·건수·AI 판단)은 시연 모드에서만 펼쳐 볼 수 있음.
import { api, localToday, koDate, store, esc } from '../api.js';
import { openModal, toast } from './modal.js';

const shortDate = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
// 시연 모드: /demo에서 시연 키를 확인한 브라우저에만 켜짐. 서버도 키가 맞을 때만 검색 과정을 돌려줌
const demoKey = () => { try { return localStorage.getItem('haruDemoKey') || ''; } catch { return ''; } };

/** 시연 모드 전용: 서버가 실제로 실행한 단계(trace)를 그대로 풀어 씀 */
function traceHtml(r) {
  const rangeText = r.range ? `${esc(r.range.label)}(${r.range.from} ~ ${r.range.to})` : '전체 기간';
  const words = (ws) => ws.map((w) => `<code>${esc(w)}</code>`).join(' ') || '-';
  const rows = r.trace.map((t) => {
    if (t.kind === 'search') {
      return `<li><b>${t.round}차 검색</b> · ${rangeText}${t.round > 1 ? ' (같은 기간 유지)' : ''} · 검색어 ${words(t.terms)} → <b>${t.found}건</b>${t.dates?.length ? ` (${t.dates.map(shortDate).join(', ')})` : ''}</li>`;
    }
    if (t.kind === 'ai') {
      const what = t.action === 'answer' ? '근거 충분 → 답하기'
        : t.action === 'retry' ? `근거 부족 → 다른 단서로 다시 찾기 · 새 단서 ${words(t.keywords || [])}`
          : t.action === 'not_found' ? '근거 없음' : `연결 실패${t.note ? ` (${esc(t.note)})` : ''}`;
      return `<li><b>AI 판단</b> · ${what}</li>`;
    }
    return `<li><b>${esc(t.note || '')}</b></li>`;
  }).join('');
  const sent = r.sentToAi?.length
    ? `<details><summary>AI에 보낸 내용</summary><pre class="payload">${esc(JSON.stringify(r.sentToAi, null, 2))}</pre></details>`
    : '<p class="muted" style="font-size:13px;margin:4px 0">AI에는 아무것도 보내지 않았어요.</p>';
  return `<details class="trace"><summary>검색 과정 보기 <span class="badge">시연 모드</span></summary><ol>${rows}</ol>${sent}</details>`;
}

// 다이어리 보관 책장: 연도마다 12권(1~12월). 책장·책·장식·글자를 따로 그려서 기록·연도에 따라 바뀜
// - 기록이 없는 달: 베이지 천 표지 + 진한 갈색 그림 / 기록이 있는 달: 계정에 저장된 책 색 + 금색 그림
// - 책 색 이름 m1~m12 = 방 책장 그림에 칠한 그 달의 색 (방과 같은 색)
// - 자리·높이는 책장 그림의 px 기준 (PC 1268×812: 6권×2단, 모바일 739×1532: 3권×4단)
const IMG = '/img/bookshelf';
const BOOK_COLORS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10', 'm11', 'm12'];
// [x: 책 가운데, y: 선반 윗면(책 바닥), h: 책 높이] — 달마다 조금씩 다른 높이
const SLOT_PC = [[286, 384, 311], [428, 384, 305], [569, 384, 324], [711, 384, 305], [853, 384, 321], [994, 384, 315],
  [221, 748, 318], [365, 748, 312], [507, 748, 327], [652, 748, 315], [794, 748, 324], [935, 748, 318]];
const SLOT_M = [[286, 384], [428, 384], [569, 384], [230, 744], [372, 744], [514, 744],
  [230, 1104], [372, 1104], [514, 1104], [134, 1468], [276, 1468], [418, 1468]];
const RIBBON = new Set([4, 10]);
// 책장 그림은 방에 들어오면 미리 받아 둠 → 책장을 누르면 바로 한꺼번에 보임
const pad2 = (n) => String(n).padStart(2, '0');
const COMMON_IMGS = ['shelf-pc.webp', 'shelf-m.webp', 'plant.webp', 'cat.webp', 'label.webp', 'ribbon.webp', 'arrow-l.webp', 'arrow-r.webp',
  'book-base.webp', 'book-base-mid.webp', ...Array.from({ length: 12 }, (_, i) => `icon-${pad2(i + 1)}.png`)].map((f) => `${IMG}/${f}`);
const COLOR_IMGS = BOOK_COLORS.flatMap((c) => [`${IMG}/book-${c}.webp`, `${IMG}/book-${c}-mid.webp`]);
const loaded = new Map(); // url → Promise (받아서 그릴 준비까지)
function loadImg(url) {
  if (!loaded.has(url)) {
    const im = new Image(); im.decoding = 'async'; im.src = url;
    loaded.set(url, (im.decode ? im.decode() : new Promise((ok, no) => { im.onload = ok; im.onerror = no; })).catch(() => {}));
  }
  return loaded.get(url);
}
/** 방에 들어온 뒤 한가할 때: 책장 화면 그림을 모두 미리 받아 둠 (약 350KB, 한 번만) */
export function preloadBookshelf() {
  const run = () => [...COMMON_IMGS, ...COLOR_IMGS].forEach(loadImg);
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 }); else setTimeout(run, 800);
}
/** urls가 모두 준비되거나 ms가 지나면 */
const ready = (urls, ms = 2500) => Promise.race([Promise.all(urls.map(loadImg)), new Promise((r) => setTimeout(r, ms))]);
const MONTH_ICON = ['눈꽃', '하트', '새싹', '벚꽃', '나뭇잎', '우산', '조개', '해바라기', '초승달과 별', '단풍잎', '도토리', '크리스마스트리'];
const bookHtml = (i) => {
  const mo = i + 1, [x, y, h] = SLOT_PC[i], [xm, ym] = SLOT_M[i];
  return `<button type="button" class="bs-book" data-m="${mo}" style="--x:${x};--y:${y};--xm:${xm};--ym:${ym};--h:${h};--img:url(${IMG}/book-base.webp);--mid:url(${IMG}/book-base-mid.webp)">
    <i class="bs-t"></i><i class="bs-m"></i><i class="bs-b"></i>
    ${RIBBON.has(mo) ? '<i class="bs-ribbon"></i>' : ''}
    <span class="bs-label">${mo}월</span>
    <i class="bs-icon" style="--icon:url(${IMG}/icon-${String(mo).padStart(2, '0')}.png)" role="img" aria-label="${MONTH_ICON[i]}"></i>
  </button>`;
};
const yearShelfHtml = () => `<div class="bs" id="bs">
  <div class="bs-head">
    <button type="button" class="bs-arrow" data-dy="-1" aria-label="이전 해 책장"><img src="${IMG}/arrow-l.webp" alt="" draggable="false"></button>
    <b class="bs-year" id="ys-year" aria-live="polite">…</b>
    <button type="button" class="bs-arrow" data-dy="1" aria-label="다음 해 책장"><img src="${IMG}/arrow-r.webp" alt="" draggable="false"></button>
  </div>
  <div class="bs-case bs-wait" id="ys-case">
    <img class="bs-shelf pc" src="${IMG}/shelf-pc.webp" alt="" draggable="false">
    <img class="bs-shelf mo" src="${IMG}/shelf-m.webp" alt="" draggable="false">
    ${Array.from({ length: 12 }, (_, i) => bookHtml(i)).join('')}
    <img class="bs-plant" src="${IMG}/plant.webp" alt="" draggable="false">
    <img class="bs-cat" src="${IMG}/cat.webp" alt="" draggable="false">
  </div>
  <p class="bs-note" id="ys-note">책을 누르면 그달의 일기가 열려요.</p>
</div>`;

export async function openBookshelf({ onOpenMonth, onOpenExample, startMode = 'mine', year: startYear = null }) {
  const m = openModal({
    wide: true, label: '내 책장', cls: 'shelf-modal',
    html: `${yearShelfHtml()}
    <section class="memory">
      <h2 style="margin-bottom:8px">🔎 기억 찾기</h2>
      <div class="tabs" role="tablist">
        <button class="tab on" data-mode="mine" role="tab">내 일기</button>
        <button class="tab" data-mode="example" role="tab">예시 일기로 체험</button>
      </div>
      <form class="row" id="m-form" autocomplete="off">
        <input type="text" id="m-q" maxlength="120" style="flex:1;min-width:200px" placeholder="비 오는 날 창밖을 찍었던 게 언제였지?" aria-label="기억 찾기 질문">
        <button class="btn btn-primary" id="m-go">찾기</button>
      </form>
      <p class="ai-note" id="m-notice" hidden>질문하면 질문과 관련 일기의 <b>날짜·문장</b>이 AI(OpenRouter)로 전송돼요. 영상과 계정 정보는 보내지 않아요.
        <button type="button" class="link-btn" id="m-notice-ok">알겠어요</button></p>
      <div class="chips" id="m-chips" style="margin-top:8px"></div>
      <div id="m-result" aria-live="polite" style="margin-top:12px"></div>
      <div id="m-examples" hidden></div>
    </section>`,
  });
  const $ = m.$;
  let mode = 'mine';
  let examples = [];

  // 외부 AI 사용 안내: 처음 한 번만 (확인을 누르거나 첫 검색을 하면 다음부터 보이지 않음)
  if (!store.get('aiNoticeSeen')) $('#m-notice').hidden = false;
  $('#m-notice-ok').addEventListener('click', () => { store.set('aiNoticeSeen', true); $('#m-notice').hidden = true; });

  // 연도별 책장: 올해 책장으로 열고(책을 읽고 돌아오면 보던 해), 〈 〉로 기록이 있는 해를 오감. 책 자리·책장 크기는 늘 같음
  let shown = null, info = null, years = [];
  async function showYear(year) {
    try { info = await api(`/api/books${year ? `?year=${year}` : ''}`); } catch (e) { toast(e.message); $('#ys-case').classList.remove('bs-wait'); return; }
    shown = info.year;
    years = [...new Set([...info.years.map(Number), info.thisYear])].filter((y) => y <= info.thisYear).sort((a, b) => a - b);
    $('#ys-year').textContent = `${shown}년`;
    m.$('[data-dy="-1"]').disabled = !years.some((y) => y < shown);
    m.$('[data-dy="1"]').disabled = !years.some((y) => y > shown);
    const has = new Map(info.books.map((b) => [b.month, b]));
    const colorOf = (mo) => { const b = has.get(mo); return b ? (BOOK_COLORS.includes(b.color) ? b.color : `m${mo}`) : 'base'; };
    const colors = [...new Set(Array.from({ length: 12 }, (_, i) => colorOf(i + 1)))];
    await ready([...COMMON_IMGS, ...colors.flatMap((c) => [`${IMG}/book-${c}.webp`, `${IMG}/book-${c}-mid.webp`])]);
    if (!m.el.isConnected) return;
    m.$$('.bs-book').forEach((el) => {
      const mo = Number(el.dataset.m), b = has.get(mo);
      const color = colorOf(mo);
      el.classList.toggle('on', !!b);
      el.style.setProperty('--img', `url(${IMG}/book-${color}.webp)`);
      el.style.setProperty('--mid', `url(${IMG}/book-${color}-mid.webp)`);
      el.setAttribute('aria-label', `${shown}년 ${mo}월 다이어리${b ? `, ${b.count}장` : ', 아직 기록 없음'}`);
      el.title = `${mo}월${b ? ` · ${b.count}장` : ' · 아직 기록 없음'}`;
    });
    $('#ys-case').classList.remove('bs-wait');
  }
  m.$$('.bs-book').forEach((el) => el.addEventListener('click', () => {
    const mo = Number(el.dataset.m);
    if (!info?.books.some((b) => b.month === mo)) { toast(`${shown}년 ${mo}월에는 아직 일기가 없어요.`); return; }
    m.close(); onOpenMonth(`${shown}-${String(mo).padStart(2, '0')}`, null, { year: shown });
  }));
  m.$$('[data-dy]').forEach((b) => b.addEventListener('click', () => {
    if (!shown) return;
    const next = Number(b.dataset.dy) < 0 ? [...years].reverse().find((y) => y < shown) : years.find((y) => y > shown);
    if (next) showYear(next);
  }));
  showYear(startYear);

  const chips = {
    mine: ['이번 달에 친구랑 웃었던 날이 언제였지?', '비 오는 날 창밖을 찍었던 게 언제였지?'],
    example: ['이번 달에 친구랑 웃었던 날이 언제였지?', '지난달에 비 오는 날 창밖을 찍었던 게 언제였지?', '바다에서 수영한 날이 언제였지?'],
  };
  const renderChips = () => {
    $('#m-chips').innerHTML = chips[mode].map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('');
    $('#m-chips').querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { $('#m-q').value = c.dataset.q; ask(); }));
  };
  async function setMode(next) {
    mode = next;
    m.$$('.tab').forEach((t) => t.classList.toggle('on', t.dataset.mode === mode));
    $('#m-result').innerHTML = '';
    const box = $('#m-examples');
    if (mode === 'example') {
      const r = await api(`/api/memory/examples?today=${localToday()}`);
      examples = r.records;
      box.hidden = false;
      box.innerHTML = '<p class="muted" style="font-size:13px;margin:12px 0 4px">체험용 예시 일기 (내 책장과 분리되어 있어요)</p>' +
        examples.map((e) => `<button class="source" data-ex="${e.id}"><time>${koDate(e.date, false)}</time>${esc(e.sentence)}</button>`).join('');
      box.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => onOpenExample(examples, b.dataset.ex)));
    } else box.hidden = true;
    renderChips();
  }
  m.$$('.tab').forEach((t) => t.addEventListener('click', () => setMode(t.dataset.mode)));
  renderChips();
  if (startMode === 'example') setMode('example');

  const card = (s) => `<button class="memory-card" data-id="${s.id}" data-date="${s.date}" title="그날의 일기 열기">
    <time>${koDate(s.date)}</time><span>“${esc(s.sentence)}”</span><em class="open-hint">그날의 일기 열기 ›</em></button>`;

  function render(r) {
    const out = $('#m-result');
    let html = '';
    if (r.status === 'ok') {
      html = `<p class="answer">${esc(r.answer)}</p>${r.sources.length ? `<p class="muted cards-label">관련 일기</p>${r.sources.map(card).join('')}` : ''}`;
    } else if (r.status === 'not_found') {
      html = `<p class="answer">관련된 기록을 찾지 못했어요.</p>
        <p class="muted hint-line">다른 단서로 다시 물어봐 주세요. 그날 함께한 사람, 장소, 날씨처럼 일기에 적었을 법한 말을 넣으면 찾기 쉬워요.</p>`;
    } else if (r.status === 'no_key' || r.status === 'api_error') {
      const found = r.candidates || [];
      html = `<p class="answer">지금은 AI에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        <button class="btn btn-small" id="m-retry">다시 시도</button>
        ${found.length ? `<p class="muted cards-label">관련 일기</p>${found.map(card).join('')}` : ''}`;
    } else {
      html = `<p class="answer">${esc(r.message)}</p>`; // 기록 없음 / 그 기간에 기록 없음
    }
    if (r.demo && r.trace) html += traceHtml(r);
    out.innerHTML = `<div class="result" data-status="${r.status}">${html}</div>`;
    out.querySelector('#m-retry')?.addEventListener('click', ask);
    out.querySelectorAll('.memory-card').forEach((b) => b.addEventListener('click', () => {
      if (mode === 'example') onOpenExample(examples, b.dataset.id);
      else { m.close(); onOpenMonth(b.dataset.date.slice(0, 7), b.dataset.id); }
    }));
  }

  let busy = false;
  async function ask() {
    const q = $('#m-q').value.trim();
    if (!q || busy) return;
    busy = true; $('#m-go').disabled = true;
    store.set('aiNoticeSeen', true);
    const out = $('#m-result');
    out.innerHTML = '<div class="result searching"><span class="dots"></span> 일기를 찾고 있어요…</div>';
    try {
      const k = demoKey();
      render(await api('/api/memory/search', { method: 'POST', body: { question: q, mode, today: localToday() }, headers: k ? { 'X-Admin-Key': k } : undefined }));
    } catch (e) {
      out.innerHTML = `<div class="result" data-status="error"><p class="answer">${e.status === 429 ? '질문이 너무 잦아요.' : '지금은 기억 찾기를 할 수 없어요.'} 잠시 후 다시 시도해 주세요.</p>
        <button class="btn btn-small" id="m-retry">다시 시도</button></div>`;
      out.querySelector('#m-retry').addEventListener('click', ask);
    } finally { busy = false; $('#m-go').disabled = false; }
  }
  $('#m-form').addEventListener('submit', (e) => { e.preventDefault(); ask(); });
  return m;
}
