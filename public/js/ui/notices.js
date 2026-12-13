// 공지사항 (홈의 '공지사항' 링크 + 중요 공지는 아직 안 읽은 사람에게 한 번 창으로)
import { api, esc } from '../api.js';
import { openModal } from './modal.js';

let cache = null; // { notices, unread }
const date = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' }).format(d); };
// 본문은 글자 그대로 → 이스케이프하고 줄바꿈만 살림, http(s) 주소는 새 창 링크로
const bodyHtml = (s) => esc(s).replace(/https?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s<>"'])+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>`).replace(/\n/g, '<br>');
const tags = (n) => `${n.pinned ? '<span class="nt-tag pin">고정</span>' : ''}${n.important ? '<span class="nt-tag imp">중요</span>' : ''}${n.read === false ? '<span class="nt-tag new">NEW</span>' : ''}`;

export async function loadNotices() {
  try { cache = await api('/api/notices'); } catch { cache = cache || { notices: [], unread: 0 }; }
  paintBadge();
  return cache;
}
function paintBadge() {
  const b = document.getElementById('notice-btn'); if (!b) return;
  const n = cache?.unread || 0;
  b.querySelector('.nt-badge')?.remove();
  if (n) b.insertAdjacentHTML('beforeend', `<span class="nt-badge" aria-label="안 읽은 공지 ${n}개">${n > 9 ? '9+' : n}</span>`);
}
async function markRead(ids) {
  const todo = ids.filter((id) => cache?.notices.find((n) => n.id === id && n.read === false));
  if (!todo.length) return;
  try { await api('/api/notices/read', { method: 'POST', body: { ids: todo } }); } catch { return; }
  for (const n of cache.notices) if (todo.includes(n.id)) n.read = true;
  cache.unread = cache.notices.filter((n) => n.read === false).length;
  paintBadge();
}

/** 공지 목록 (제목을 누르면 펼쳐 읽음) */
export async function openNotices() {
  const m = openModal({ title: '공지사항', label: '공지사항', cls: 'notice-modal', html: '<p class="muted">불러오는 중…</p>' });
  const { notices } = await loadNotices();
  if (!notices.length) { m.body.innerHTML = '<p class="muted nt-empty">아직 올라온 공지가 없어요.</p>'; return; }
  m.body.innerHTML = `<ul class="nt-list">${notices.map((n, i) => `<li class="nt-item${n.read === false ? ' unread' : ''}" data-id="${esc(n.id)}">
      <button type="button" class="nt-head" aria-expanded="${i === 0}" aria-controls="nt-${i}"><span class="nt-title">${tags(n)}${esc(n.title)}</span><span class="nt-date">${date(n.publishedAt)}</span></button>
      <div class="nt-body" id="nt-${i}"${i === 0 ? '' : ' hidden'}>${bodyHtml(n.body)}</div></li>`).join('')}</ul>`;
  markRead(notices.map((n) => n.id)); // 목록을 열면 모두 읽음 (이번에 보는 동안은 NEW 표시를 남겨 둠)
  m.body.addEventListener('click', (e) => {
    const h = e.target.closest('.nt-head'); if (!h) return;
    const body = h.parentElement.querySelector('.nt-body'), on = body.hidden;
    body.hidden = !on; h.setAttribute('aria-expanded', String(on));
  });
}

/** 계정이 있는 사람에게: 아직 안 읽은 중요 공지 중 가장 최근 것 하나를 창으로 (닫으면 읽음) */
export async function showImportantNotice() {
  const { notices } = await loadNotices();
  const n = notices.filter((x) => x.important && x.read === false).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))[0];
  if (!n) return;
  const m = openModal({ title: '공지사항', label: '중요 공지', cls: 'notice-modal notice-pop', onClose: () => markRead([n.id]),
    html: `<article class="nt-one"><h3>${tags({ ...n, read: true })}${esc(n.title)}</h3><p class="nt-date">${date(n.publishedAt)}</p><div class="nt-body">${bodyHtml(n.body)}</div></article>
      <div class="nt-actions">${cache.notices.length > 1 ? '<button class="btn" data-all>공지 모두 보기</button>' : ''}<button class="btn btn-primary" data-ok>확인했어요</button></div>` });
  m.$('[data-ok]').addEventListener('click', m.close);
  m.$('[data-all]')?.addEventListener('click', () => { m.close(); openNotices(); });
}
