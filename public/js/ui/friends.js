// 친구: 아바타를 눌렀을 때의 작은 창(닉네임 + 친구 신청), 홈의 '친구' 창(친구 목록 · 받은 신청 수락/거절 · 보낸 신청)
import { api, esc } from '../api.js';
import { openModal, toast } from './modal.js';

const LABEL = { none: '친구 신청', sent: '신청 중', received: '친구 신청 수락', friends: '친구', self: '나' };

/** 옥상·공원·상점에서 다른 사람의 아바타를 눌렀을 때 */
export async function openProfile({ userId, nickname, onWhisper = null }) {
  const m = openModal({
    title: esc(nickname), label: `${esc(nickname)} 님`, cls: 'profile-modal',
    html: `<p class="muted" data-note style="margin:0 0 12px">친구가 되면 홈의 ‘친구’에서 다시 만날 수 있고, 다른 곳에 있어도 상점에서 선물할 수 있어요.</p><div class="row"><button class="btn btn-primary" data-act disabled>…</button>${onWhisper ? '<button class="btn" data-whisper>💬 귓속말</button>' : ''}</div>`,
  });
  const b = m.$('[data-act]');
  m.$('[data-whisper]')?.addEventListener('click', () => { m.close(); onWhisper(); });
  let state = 'none';
  const paint = () => {
    b.textContent = LABEL[state] || '친구 신청';
    b.disabled = state === 'sent' || state === 'friends' || state === 'self';
    b.classList.toggle('btn-primary', !b.disabled);
  };
  try { state = (await api(`/api/friends/relation/${encodeURIComponent(userId)}`)).state; } catch (e) { m.$('[data-note]').textContent = e.message; }
  paint();
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      state = state === 'received'
        ? (await api('/api/friends/respond', { method: 'POST', body: { userId, accept: true } })).state
        : (await api('/api/friends/request', { method: 'POST', body: { userId } })).state;
      if (state === 'sent') toast(`${nickname} 님에게 친구 신청을 보냈어요.`);
      if (state === 'friends') toast(`${nickname} 님과 친구가 되었어요.`);
    } catch (e) { toast(e.message); }
    paint();
  });
  return m;
}

/** 홈의 '친구' 창 */
/** onWhisper(friend): 있으면 접속 중인 친구 옆에 '귓속말' (방·옥상·상점에서) */
export function openFriends({ onWhisper = null } = {}) {
  const m = openModal({ title: '친구', label: '친구', cls: 'friends-modal', html: '<div data-body><p class="muted">불러오는 중…</p></div>' });
  const body = m.$('[data-body]');
  async function load() {
    let d;
    try { d = await api('/api/friends'); } catch (e) { body.innerHTML = `<p class="status err">${esc(e.message)}</p>`; return; }
    friendList = d.friends;
    const row = (f, actions = '') => `<li data-id="${esc(f.userId)}"><span class="fr-name">${esc(f.nickname)}${f.online === undefined ? '' : `<small class="${f.online ? 'on' : ''}">${f.online ? '접속 중' : '오프라인'}</small>`}</span>${actions}</li>`;
    body.innerHTML = `
      <section class="fr-sec"><h3>받은 신청 <b>${d.incoming.length}</b></h3>${d.incoming.length ? `<ul class="fr-list">${d.incoming.map((f) => row(f, '<span class="fr-acts"><button class="btn btn-small btn-primary" data-accept>수락</button><button class="btn btn-small" data-reject>거절</button></span>')).join('')}</ul>` : '<p class="muted">받은 신청이 없어요.</p>'}</section>
      <section class="fr-sec"><h3>친구 <b>${d.friends.length}</b></h3>${d.friends.length ? `<ul class="fr-list">${d.friends.map((f) => row(f, onWhisper && f.online ? '<span class="fr-acts"><button class="btn btn-small" data-whisper>💬 귓속말</button></span>' : '')).join('')}</ul>` : '<p class="muted">아직 친구가 없어요. 옥상·공원·상점에서 다른 사람의 아바타를 눌러 친구 신청을 해 보세요.</p>'}</section>
      ${d.outgoing.length ? `<section class="fr-sec"><h3>보낸 신청</h3><ul class="fr-list">${d.outgoing.map((f) => row(f, '<span class="fr-acts"><span class="chip">신청 중</span></span>')).join('')}</ul></section>` : ''}`;
  }
  let friendList = [];
  body.addEventListener('click', async (e) => {
    const w = e.target.closest('[data-whisper]');
    if (w) { const f = friendList.find((x) => x.userId === w.closest('[data-id]').dataset.id); if (f) { m.close(); onWhisper(f); } return; }
    const b = e.target.closest('[data-accept],[data-reject]');
    if (!b) return;
    const li = b.closest('[data-id]');
    li.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    try {
      await api('/api/friends/respond', { method: 'POST', body: { userId: li.dataset.id, accept: b.hasAttribute('data-accept') } });
    } catch (err) { toast(err.message); }
    load();
  });
  load();
  return m;
}
