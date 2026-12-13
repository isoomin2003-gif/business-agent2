let stack = [];

// 창이 떠 있는 동안 뒤 화면은 움직이지 않게: 페이지 스크롤을 막고, 사라진 스크롤바 폭만큼 채워 화면이 옆으로 밀리지 않게
function lockPage(on) {
  const html = document.documentElement;
  if (on) {
    if (html.classList.contains('modal-open')) return;
    const bar = window.innerWidth - html.clientWidth;
    if (bar > 0) html.style.paddingRight = `${bar}px`;
    html.classList.add('modal-open');
  } else {
    html.classList.remove('modal-open');
    html.style.paddingRight = '';
  }
}

export function openModal({ title, html = '', wide = false, paper = false, onClose, label, cls = '' } = {}) {
  const root = document.getElementById('modal-root');
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal${wide ? ' wide' : ''}${paper ? ' paper' : ''}${cls ? ` ${cls}` : ''}" role="dialog" aria-modal="true" aria-label="${label || title || ''}">
    <button class="btn btn-small close" aria-label="닫기">✕</button>
    ${title ? `<h2>${title}</h2>` : ''}<div class="modal-body">${html}</div></div>`;
  root.appendChild(back);
  const modal = back.querySelector('.modal');
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    back.remove(); stack = stack.filter((m) => m !== api);
    if (!stack.length) lockPage(false);
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape' && stack[stack.length - 1] === api) close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) back.dataset.down = '1'; });
  back.addEventListener('click', (e) => { if (e.target === back && back.dataset.down) close(); back.dataset.down = ''; });
  modal.querySelector('.close').addEventListener('click', close);
  const api = { el: modal, body: modal.querySelector('.modal-body'), close, $: (s) => modal.querySelector(s), $$: (s) => modal.querySelectorAll(s) };
  stack.push(api);
  lockPage(true);
  return api;
}

export const closeAllModals = () => [...stack].forEach((m) => m.close());
export const anyModalOpen = () => stack.length > 0;

export function toast(msg, ms = 3200) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}
