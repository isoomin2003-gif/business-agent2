// 귓속말 (두 사람만 보는 작은 대화창)
// - 요청이 오면 작은 알림(수락/거절) — 다이어리를 쓰는 중이어도 입력을 방해하지 않게 포커스를 가져가지 않음
// - 대화창: 위에 '○○님과 귓속말 중', 전용 입력창(50자), 끝내기. 메시지는 서버가 두 사람에게만 보냄
import * as net from '../net.js';
import { esc } from '../api.js';
import { toast } from './modal.js';

const MAX = 50;
const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const len = (s) => [...seg.segment(s)].length;
let session = null; // { id, peer: { userId, nickname }, friend }
let panel = null;
let me = () => null;

const REASON = {
  ended: '귓속말이 끝났어요.', park: '공원에 들어가서 귓속말이 끝났어요.', left: '한 사람이 그 장소를 떠나 귓속말이 끝났어요.',
  logout: '상대가 로그아웃해서 귓속말이 끝났어요.', offline: '상대가 접속을 끝내서 귓속말이 끝났어요.',
};

/** 앱을 시작할 때 한 번: 서버의 귓속말 알림 연결. getMe(): 지금 내 계정 id */
export function initWhisper({ getMe }) {
  me = getMe;
  net.on('whisper:incoming', showRequest);
  net.on('whisper:request-gone', ({ reqId }) => document.querySelector(`.wh-req[data-req="${reqId}"]`)?.remove());
  net.on('whisper:declined', ({ nickname, reason }) => toast(reason === 'timeout' ? '귓속말 요청에 답이 없어 취소했어요.' : reason === 'gone' ? '상대가 자리를 떠나 귓속말을 시작하지 못했어요.' : `${nickname || '상대'} 님이 귓속말을 거절했어요.`));
  net.on('whisper:open', open);
  net.on('whisper:msg', addMsg);
  net.on('whisper:closed', ({ id, reason }) => { if (session?.id === id) { closePanel(); toast(REASON[reason] || REASON.ended); } });
}

/** 귓속말 요청 보내기 */
export async function requestWhisper(userId, nickname) {
  const r = await net.emit('whisper:request', { userId });
  if (!r?.ok) { toast(r?.message || '귓속말을 요청하지 못했어요.'); return false; }
  if (!r.already) toast(`${nickname} 님에게 귓속말을 요청했어요. 수락하면 대화창이 열려요.`);
  return true;
}
export const whisperingWith = () => session?.peer || null;

function showRequest({ reqId, from, friend }) {
  let box = document.getElementById('wh-requests');
  if (!box) { box = document.createElement('div'); box.id = 'wh-requests'; box.className = 'wh-requests'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'wh-req'; el.dataset.req = reqId; el.setAttribute('role', 'status');
  el.innerHTML = `<span>💬 <b>${esc(from.nickname)}</b> 님${friend ? '(친구)' : ''}이 귓속말을 요청했어요</span>
    <span class="wh-req-acts"><button class="btn btn-small btn-primary" data-yes tabindex="0">수락</button><button class="btn btn-small" data-no>거절</button></span>`;
  // 포커스를 옮기지 않음 → 입력 중인 다이어리 문장은 그대로
  const answer = async (accept) => {
    el.remove();
    const r = await net.emit('whisper:respond', { reqId, accept });
    if (!r?.ok && r?.message) toast(r.message);
  };
  el.querySelector('[data-yes]').addEventListener('click', () => answer(true));
  el.querySelector('[data-no]').addEventListener('click', () => answer(false));
  box.appendChild(el);
  setTimeout(() => el.remove(), 60000);
}

function open({ id, peer, friend }) {
  session = { id, peer, friend };
  panel?.remove();
  panel = document.createElement('section');
  panel.className = 'wh-panel'; panel.setAttribute('aria-label', `${peer.nickname}님과 귓속말`);
  panel.innerHTML = `<header class="wh-head"><b>${esc(peer.nickname)}님과 귓속말 중</b><button class="btn btn-small" data-end>대화 끝내기</button></header>
    <ol class="wh-log" aria-live="polite"></ol>
    <form class="wh-form" autocomplete="off"><input maxlength="80" placeholder="${esc(peer.nickname)}님에게만 보여요 (최대 50자)" aria-label="귓속말 입력"><span class="counter">0/50</span><button class="btn btn-primary btn-small">보내기</button></form>`;
  document.body.appendChild(panel);
  const input = panel.querySelector('input'), counter = panel.querySelector('.counter');
  input.addEventListener('input', () => { const n = len(input.value.trim()); counter.textContent = `${n}/${MAX}`; counter.classList.toggle('over', n > MAX); });
  panel.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (len(text) > MAX) return toast(`한 번에 ${MAX}자까지 말할 수 있어요.`);
    const r = await net.emit('whisper:say', { id, text });
    if (r?.ok) { input.value = ''; counter.textContent = `0/${MAX}`; counter.classList.remove('over'); } else if (r?.message) toast(r.message);
  });
  panel.querySelector('[data-end]').addEventListener('click', () => net.emit('whisper:end', { id }));
}

function addMsg({ id, from, nickname, text }) {
  if (session?.id !== id || !panel) return;
  const li = document.createElement('li');
  const mine = from === me();
  li.className = mine ? 'me' : 'them';
  li.innerHTML = `<span class="who">${mine ? '나' : esc(nickname)}</span><span class="txt">${esc(text)}</span>`;
  const log = panel.querySelector('.wh-log');
  log.appendChild(li);
  while (log.children.length > 100) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}

function closePanel() { panel?.remove(); panel = null; session = null; }
