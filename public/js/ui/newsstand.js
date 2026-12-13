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
    }
    m.body.querySelector('[data-a=stand]').onclick = stand;
    m.body.scrollTop = 0; m.el.scrollTop = 0;
  }

  stand();
}
