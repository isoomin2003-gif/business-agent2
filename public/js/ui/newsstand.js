// 나만의 주간신문 가판대: 1~12월 고정 12칸 (해가 바뀌어도 같은 달 칸에 쌓임)
// - 달을 누르면 가장 최근 기사부터, 넘기면 이전 기사로. 연도 바로가기
// - 비어 있는 달은 표지와 '아직 이달에 발행된 신문이 없어요'
import { api, esc, koDate } from '../api.js';
import { openModal, toast } from './modal.js';
import { V } from '../render/backdrops.js';

const IMG = `/img/scenes/newsstand.webp?v=${V}`;
const W = 1672, H = 941;
const COLS = [[303, 557], [580, 833], [852, 1103], [1122, 1375]]; // 신문꽂이 그림(rack)의 표지 칸 (원본 px)
const ROWS = [[122, 330], [362, 572], [602, 815]];
/** 그림 속 n월 신문의 위치 (원본 px) */
const slot = (month) => { const [x0, x1] = COLS[(month - 1) % 4], [y0, y1] = ROWS[Math.floor((month - 1) / 4)]; return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
const pct = (v, total) => `${(v / total) * 100}%`;
/** n월 표지를 그림에서 잘라 보여 주는 배경 스타일 */
const coverStyle = (month) => { const s = slot(month); return `background-image:url(${IMG});background-size:${(W / s.w) * 100}% auto;background-position:${(s.x / (W - s.w)) * 100}% ${(s.y / (H - s.h)) * 100}%;aspect-ratio:${s.w}/${s.h}`; };

/** 본문 → 짧은 문단들. 빈 줄로 나뉜 문단은 그대로, 너무 긴 한 덩어리(예전 호)는 2~3문장씩 나눔 */
function paragraphs(text) {
  let ps = String(text || '').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
  ps = ps.flatMap((p) => {
    if (p.length < 220) return [p];
    const sents = p.match(/[^.!?。]+[.!?。]+["”’)]?\s*|[^.!?。]+$/g) || [p];
    const out = []; let cur = '';
    for (const t of sents) { if (cur && (cur + t).length > 160) { out.push(cur.trim()); cur = ''; } cur += t; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  });
  return ps.map((p) => `<p>${esc(p)}</p>`).join('');
}
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** onUnread(n): 전체 안 읽은 호 수가 바뀔 때마다 (방 벽 포스트잇을 바로 빨강·회색으로) */
export async function openNewsstand({ onUnread } = {}) {
  const m = openModal({ title: '🗞️ 나만의 주간신문', wide: true, cls: 'newsstand', label: '주간신문 가판대', html: '<p class="news-loading">가판대를 여는 중…</p>' });
  let data;
  try { data = await api('/api/news'); } catch (e) { m.close(); toast(e.message); return; }
  if (!m.el.isConnected) return;
  const unreadAll = () => Object.values(data.months).flat().filter((x) => !x.read).length;
  onUnread?.(unreadAll());

  function stand() {
    m.body.innerHTML = `
      <div class="stand" style="aspect-ratio:${W}/${H}">
        <img src="${IMG}" alt="1월부터 12월까지 칸이 있는 신문 가판대" draggable="false">
        ${Array.from({ length: 12 }, (_, i) => {
          const month = i + 1, s = slot(month), n = data.months[month].length, unread = data.months[month].filter((x) => !x.read).length;
          // 빨간 배지 = 이 계정이 아직 본문을 열지 않은 그달의 호 수 (0이면 숨김)
          return `<button class="stand-slot" data-m="${month}" style="left:${pct(s.x, W)};top:${pct(s.y, H)};width:${pct(s.w, W)};height:${pct(s.h, H)}" aria-label="${month}월 신문 ${n ? `${n}부${unread ? `, 안 읽은 신문 ${unread}부` : ''}` : '없음'}">${unread ? `<span class="stand-count">${unread}</span>` : ''}</button>`;
        }).join('')}
      </div>
      <p class="hint-line">매주 일요일 저녁 6시, 지난 일요일~토요일의 대화에서 고른 기사 한 편이 발행일의 달 칸에 꽂혀요.${data.printing ? ' <b>지금 이번 호를 인쇄하고 있어요. 잠시 뒤 다시 열어 보세요.</b>' : ''}</p>`;
    m.body.querySelectorAll('.stand-slot').forEach((b) => { b.onclick = () => reader(Number(b.dataset.m), 0); });
  }

  /** 읽음 표시: 화면의 숫자는 바로 줄이고, 서버 저장에 실패하면 되돌림 (가판대가 열려 있으면 다시 그림) */
  function markRead(a) {
    a.read = true;
    onUnread?.(unreadAll());
    api(`/api/news/${encodeURIComponent(a.id)}/read`, { method: 'POST' }).catch(() => {
      a.read = false;
      onUnread?.(unreadAll());
      if (m.el.isConnected && m.body.querySelector('.stand')) stand();
    });
  }

  function reader(month, idx) {
    const list = data.months[month];
    const back = '<button class="btn btn-small" data-a="stand">← 가판대</button>';
    if (!list.length) {
      m.body.innerHTML = `<div class="news-paper empty">${back}<div class="news-cover" style="${coverStyle(month)}" role="img" aria-label="${month}월호 표지"></div><p class="news-empty">아직 이달에 발행된 신문이 없어요</p></div>`;
    } else {
      const a = list[idx];
      const years = [...new Set(list.map((x) => x.year))];
      const older = list[idx + 1], newer = list[idx - 1];
      const dot = (d) => d.replaceAll('-', '.');
      // 대표 사진 (16:9). 캡션은 사진에 보이는 것 한 줄, 그 아래 사진가·제공처와 라이선스를 짧은 이름 링크로 (긴 주소는 보이지 않게)
      const im = a.image;
      const who = im ? (/^https?:\/\//.test(im.artist || '') ? host(im.artist) || '사진 제공처' : (im.artist || '위키미디어 공용')) : '';
      const link = (href, text) => (href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));
      const img = im?.url ? `<figure class="np-figure${im.kind === 'illustration' ? ' illust' : ''}">
          <div class="np-photo"><img src="${esc(im.url)}" alt="${esc(im.caption || '')}" loading="lazy" referrerpolicy="no-referrer"></div>
          <figcaption>${im.caption ? `<span class="np-cap">${esc(im.caption)}</span>` : ''}<small>${im.kind === 'illustration' ? '그림' : '사진'} ${link(im.artistUrl || im.page, who)} · ${link(im.licenseUrl, im.license || '라이선스')} · ${link(im.page, '원본')}${im.source && /Openverse/.test(im.source) ? ` · ${esc(im.source)}` : ''}</small></figcaption>
        </figure>` : '';
      m.body.innerHTML = `<article class="np" aria-label="${esc(a.title)}">
        <div class="np-top">${back}<span class="np-pos">${month}월호 · ${idx + 1} / ${list.length}</span></div>
        ${years.length > 1 ? `<div class="np-years" role="group" aria-label="연도 바로가기">${years.map((y) => `<button class="chip${y === a.year ? ' on' : ''}" data-y="${y}">${y}년</button>`).join('')}</div>` : ''}
        <header class="np-mast"><span class="np-name">하루 한 장 주간신문</span><time datetime="${a.issueDate}">${a.year}년 ${koDate(a.issueDate).replace(/^\d+년 /, '').replace(/\s*\((.)\)$/, ' $1요일')} 발행</time></header>
        <h3 class="np-title">${esc(a.title)}</h3>
        ${a.summary ? `<p class="np-summary">${esc(a.summary)}</p>` : ''}
        ${img}
        <div class="np-body${img ? '' : ' no-img'}">${paragraphs(a.body)}</div>
        ${a.reason ? `<aside class="np-memo"><b>✎ 이번 주에 이 주제를 고른 이유</b><p>${esc(a.reason)}</p></aside>` : ''}
        ${a.sources?.length ? `<section class="np-sources"><b>출처</b><ol>${a.sources.map((s) => `<li><span class="np-pub">${esc(s.publisher || host(s.url))}</span> · <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>${s.date ? ` · <time datetime="${esc(s.date)}">${esc(dot(s.date))}</time>` : ''}</li>`).join('')}</ol></section>` : ''}
        ${a.id ? `<div class="np-redo"><button class="btn btn-small" data-a="redo">🔎 새 검색 방식으로 다시 만들어 보기</button><small>미리보기만 만들어요. 비교한 뒤 내가 고를 때만 바뀌어요.</small></div>` : ''}
        <nav class="np-nav" aria-label="호 넘기기">
          <button class="btn" data-a="older" ${older ? '' : 'disabled'}><span>◀ 지난 호</span><small>${older ? dot(older.issueDate) : '없음'}</small></button>
          <span class="np-now">${dot(a.issueDate)}</span>
          <button class="btn" data-a="newer" ${newer ? '' : 'disabled'}><span>다음 호 ▶</span><small>${newer ? dot(newer.issueDate) : '없음'}</small></button>
        </nav>
      </article>`;
      const fig = m.body.querySelector('.np-figure img');
      if (fig) fig.onerror = () => fig.closest('figure').remove(); // 이미지를 못 불러오면 본문이 요약 바로 다음에 이어짐
      m.body.querySelector('[data-a=newer]').onclick = () => reader(month, idx - 1);
      m.body.querySelector('[data-a=older]').onclick = () => reader(month, idx + 1);
      m.body.querySelectorAll('[data-y]').forEach((b) => { b.onclick = () => reader(month, list.findIndex((x) => x.year === Number(b.dataset.y))); });
      if (!a.read && m.body.querySelector('.np-body p')) markRead(a); // 본문이 정상적으로 열렸으면 그 호를 읽음으로
      m.body.querySelector('[data-a=redo]').onclick = () => redo(month, idx);
    }
    m.body.querySelector('[data-a=stand]').onclick = stand;
    m.body.scrollTop = 0; m.el.scrollTop = 0;
  }

  // ── 다시 만들어 보기: 같은 주의 대화로 새 검색 방식(웹 검색·원문 확인·새 대표 이미지)으로 다시 써 보고 비교 → 내가 고를 때만 교체 ──
  const mini = (x, label) => {
    const im = x?.image;
    return `<section class="np-col"><h4 class="np-col-label">${label}</h4>${!x ? '<p class="np-col-empty">새 기사를 만들지 않았어요.</p>' : `
      <h3 class="np-title">${esc(x.title)}</h3>${x.summary ? `<p class="np-summary">${esc(x.summary)}</p>` : ''}
      ${im?.url ? `<figure class="np-figure"><div class="np-photo"><img src="${esc(im.url)}" alt="${esc(im.caption || '')}" loading="lazy" referrerpolicy="no-referrer"></div><figcaption>${im.caption ? `<span class="np-cap">${esc(im.caption)}</span>` : ''}<small>${esc(im.artist || '')} · ${esc(im.license || '')}${im.source ? ` · ${esc(im.source)}` : ''}</small></figcaption></figure>` : '<p class="np-col-noimg">대표 이미지 없음</p>'}
      <div class="np-body">${paragraphs(x.body)}</div>
      ${x.reason ? `<aside class="np-memo"><b>✎ 이번 주에 이 주제를 고른 이유</b><p>${esc(x.reason)}</p></aside>` : ''}
      <section class="np-sources"><b>출처 ${x.sources?.length || 0}곳</b><ol>${(x.sources || []).map((s) => `<li><span class="np-pub">${esc(s.publisher || host(s.url))}</span> · <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>${s.date ? ` · ${esc(s.date.replaceAll('-', '.'))}` : ''}${s.type ? ` <small>(${esc(s.type)})</small>` : ''}</li>`).join('')}</ol></section>`}</section>`;
  };
  const SKIP = { 'insufficient_evidence': '최신 정보가 필요한 주제인데 서로 다른 출처 2곳 이상으로 확인하지 못해 발행을 보류했어요.', vague: '이 주의 대화에서 관심사를 특정하기 어려웠어요.', no_sources: '쓸 만한 자료를 찾지 못했어요.', copied_text: '원문을 베끼지 않고 쓰기가 어려워 보류했어요.', no_grounded_article: '자료로 뒷받침되는 기사를 쓰지 못했어요.' };
  const statsHtml = (meta) => {
    if (!meta) return '';
    const log = meta.searchLog || [];
    return `<section class="np-stats"><b>검색 기록</b>
      <ul><li>웹 검색(Tavily Basic) <b>${meta.webSearches ?? 0}번</b> / 최대 5번 · 사용한 크레딧 <b>${meta.credits ?? 0}</b></li>
      <li>최신 정보 필요: ${meta.recency === 'recent' ? '예' : '아니오'} · 서로 다른 출처로 확인: ${meta.enough ? '됨' : '안 됨'}${meta.webState && !['ok', 'none'].includes(meta.webState) ? ` · 검색 상태: ${esc(meta.webState)}` : ''}</li>
      ${meta.sourceTypes?.length ? `<li>찾아본 자료 종류: ${meta.sourceTypes.map(esc).join(', ')}</li>` : ''}
      ${log.map((l, i) => `<li>${i + 1}번째 검색 “${esc(l.query)}” → 결과 ${l.returned}건, 걸러진 뒤 ${l.kept}건${l.ok ? '' : ` (실패: ${esc(l.reason || '')})`}</li>`).join('')}</ul></section>`;
  };
  async function redo(month, idx) {
    const a = data.months[month][idx];
    const top = `<div class="np-top"><button class="btn btn-small" data-a="back">← 신문으로</button><span class="np-pos">${a.issueDate.replaceAll('-', '.')} 호 다시 만들기</span></div>`;
    const wire = () => { m.body.querySelector('[data-a=back]').onclick = () => reader(month, idx); m.body.scrollTop = 0; m.el.scrollTop = 0; };
    const show = (html) => { m.body.innerHTML = `<article class="np np-redraft">${top}${html}</article>`; wire(); };
    const replaceLocal = (cur) => { Object.assign(a, cur, { read: a.read }); };
    let st;
    try { st = await api(`/api/news/${encodeURIComponent(a.id)}/redraft`); } catch (e) { toast(e.message); return; }
    const r = st.redraft;
    if (r?.status === 'running') return poll();
    if (r && ['ready', 'skipped', 'failed'].includes(r.status)) return compare(r);
    show(`<div class="np-redo-intro">
      <p>이 호를 만든 주의 대화로 <b>새 검색 방식</b>을 써서 기사를 다시 만들어 봐요. 웹 검색(Tavily)으로 언론·공공기관·연구기관 자료를 찾고, 원문을 서로 비교해 확인한 뒤 쓰며, 대표 이미지도 새로 골라요.</p>
      <ul><li>웹 검색은 최대 5번(무료 크레딧 1번에 1)</li><li>기존 신문은 바로 바뀌지 않아요. 나란히 비교한 뒤 <b>바꾸기</b>를 눌렀을 때만 바뀌고, 바꾼 뒤에도 되돌릴 수 있어요.</li><li>검색에는 주제 검색어만 쓰고 대화 원문이나 닉네임은 보내지 않아요.</li></ul>
      ${r?.status === 'applied' ? `<p class="np-applied">이 호는 새로 만든 기사로 바뀌어 있어요.${r.canRevert ? ' <button class="btn btn-small" data-a="revert">이전 기사로 되돌리기</button>' : ''}</p>` : ''}
      <p class="np-left">오늘 남은 횟수: ${st.left}번${st.web?.available ? '' : ' · 지금은 웹 검색을 쓸 수 없어 위키백과로만 찾아요'}</p>
      <button class="btn btn-primary" data-a="start" ${st.left ? '' : 'disabled'}>다시 만들어 보기</button></div>`);
    m.body.querySelector('[data-a=start]').onclick = async () => {
      try { await api(`/api/news/${encodeURIComponent(a.id)}/redraft`, { method: 'POST' }); poll(); } catch (e) { toast(e.message); }
    };
    const rv = m.body.querySelector('[data-a=revert]');
    if (rv) rv.onclick = async () => { try { const x = await api(`/api/news/${encodeURIComponent(a.id)}/redraft/revert`, { method: 'POST' }); replaceLocal(x.current); toast('이전 기사로 되돌렸어요'); reader(month, idx); } catch (e) { toast(e.message); } };

    async function poll() {
      show('<p class="news-loading np-working">자료를 찾고 원문을 확인하는 중이에요… (보통 1~2분)</p>');
      const t0 = Date.now();
      while (m.el.isConnected && m.body.querySelector('.np-working')) {
        await new Promise((ok) => setTimeout(ok, 3000));
        let x; try { x = await api(`/api/news/${encodeURIComponent(a.id)}/redraft`); } catch { continue; }
        if (x.redraft && x.redraft.status !== 'running') { if (m.body.querySelector('.np-working')) compare(x.redraft); return; }
        if (Date.now() - t0 > 4 * 60_000) { show('<p class="news-loading">아직 만드는 중이에요. 잠시 뒤 다시 열어 보세요.</p>'); return; }
      }
    }
    function compare(x) {
      const why = x.status === 'skipped' ? (Object.entries(SKIP).find(([k]) => String(x.meta?.skipReason || '').startsWith(k))?.[1] || '새 기사를 발행하지 않았어요.') : x.status === 'failed' ? 'AI나 검색 연결이 잠깐 원활하지 않았어요. 잠시 뒤 다시 해 보세요.' : '';
      show(`${why ? `<p class="np-warn">${esc(why)}</p>` : ''}${statsHtml(x.meta)}
        <div class="np-compare">${mini(a, '지금 신문')}${mini(x.status === 'ready' ? x.draft : null, '새로 만든 신문')}</div>
        <div class="np-redo-actions">${x.status === 'ready' ? '<button class="btn btn-primary" data-a="apply">새 신문으로 바꾸기</button>' : ''}<button class="btn" data-a="keep">${x.status === 'ready' ? '지금 신문 그대로 두기' : '닫기'}</button></div>`);
      m.body.querySelectorAll('.np-compare img').forEach((img) => { img.onerror = () => img.closest('figure').remove(); });
      const ap = m.body.querySelector('[data-a=apply]');
      if (ap) ap.onclick = async () => {
        ap.disabled = true;
        try { const y = await api(`/api/news/${encodeURIComponent(a.id)}/redraft/apply`, { method: 'POST' }); replaceLocal(y.current); toast('새 신문으로 바꿨어요 (되돌릴 수 있어요)'); reader(month, idx); } catch (e) { ap.disabled = false; toast(e.message); }
      };
      m.body.querySelector('[data-a=keep]').onclick = async () => { await api(`/api/news/${encodeURIComponent(a.id)}/redraft/discard`, { method: 'POST' }).catch(() => {}); reader(month, idx); };
    }
  }
  stand();
}
