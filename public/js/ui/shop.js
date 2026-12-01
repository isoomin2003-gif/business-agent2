// 상점 창: 진열대(상품 보기·담기) · 계산대(잔액 → 합계 → 결제 후 잔액) · 가방(착용·배치·반려동물)
// 장바구니는 상점 안에서만 (나가면 비움). 결제는 주문 번호로 한 번만 → 연속 클릭·재시도에도 두 번 빠지지 않음
import { api } from '../api.js';
import { openModal, toast } from './modal.js';
import { ITEM, PERMANENT, monthlyItems, iconUrl, SPOT_LABEL } from '../shared/shop.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KIND = { wear: '착용품', room: '방 소품', pet: '반려동물' };

export const shopState = { state: null, cart: [] };
const listeners = new Set();
export const onShopState = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function setShopState(st) { shopState.state = st; shopState.cart = shopState.cart.filter((id) => !st.owned.includes(id)); listeners.forEach((fn) => fn(st)); }
export async function loadShopState() { setShopState(await api('/api/shop')); return shopState.state; }

const owned = (id) => !!shopState.state?.owned.includes(id);
const inCart = (id) => shopState.cart.includes(id);
const total = () => shopState.cart.reduce((s, id) => s + ITEM[id].price, 0);

function card(it) {
  const own = owned(it.id), cart = inCart(it.id);
  return `<article class="item-card${own ? ' owned' : ''}${cart ? ' in-cart' : ''}" data-item="${it.id}">
    <div class="item-pic"><img src="${iconUrl(it.id)}" alt="" loading="lazy" decoding="async"></div>
    <h3>${esc(it.name)}</h3>
    <p class="item-use">${esc(it.use)}</p>
    <p class="item-price"><span class="coin-ico" aria-hidden="true"></span>${it.price}코인</p>
    ${own ? '<span class="item-own">보유 중</span>' : `<button class="btn btn-small${cart ? '' : ' btn-primary'}" data-toggle>${cart ? '장바구니에서 빼기' : '장바구니에 담기'}</button>`}
  </article>`;
}

/** 진열대: which = 'permanent'(왼쪽 긴 진열대) | 'monthly'(오른쪽 한정 테이블) */
export function openDisplay(which, { onCounter } = {}) {
  const st = shopState.state;
  const items = which === 'monthly' ? monthlyItems(st.month) : PERMANENT;
  const title = which === 'monthly' ? `${st.month}월 한정 테이블` : '상시 진열대';
  const lead = which === 'monthly'
    ? `${st.month}월에만 살 수 있어요. 산 물건은 다음 달에도 계속 쓸 수 있어요.`
    : '언제든 살 수 있는 착용품 · 방 소품 · 반려동물이에요.';
  const m = openModal({
    title, label: title, wide: true, cls: 'shop-modal',
    html: `<p class="shop-lead">${lead}</p><div class="item-grid">${items.map(card).join('')}</div>
      <div class="cart-bar"><span data-cart></span><button class="btn btn-primary btn-small" data-go>계산대로 가기</button></div>`,
  });
  const paint = () => {
    for (const el of m.$$('[data-item]')) { const it = ITEM[el.dataset.item]; el.outerHTML = card(it); }
    m.$('[data-cart]').innerHTML = `장바구니 ${shopState.cart.length}개 · <b>${total()}코인</b> <span class="muted">(가진 코인 ${shopState.state.coins})</span>`;
    m.$('[data-go]').disabled = !shopState.cart.length;
  };
  m.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-toggle]');
    if (!b) return;
    const id = b.closest('[data-item]').dataset.item;
    shopState.cart = inCart(id) ? shopState.cart.filter((x) => x !== id) : [...shopState.cart, id];
    paint();
  });
  m.$('[data-go]').addEventListener('click', () => { m.close(); onCounter?.(); });
  paint();
  return m;
}

/** 계산대: 담은 상품 · 가진 코인 · 합계 · 결제 후 남는 코인 → 결제하기 */
export function openCounter({ onBought } = {}) {
  let orderId = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  let paying = false;
  const m = openModal({ title: '계산대', label: '계산대', cls: 'shop-modal counter-modal', html: '<div data-body></div>' });
  const paint = () => {
    const st = shopState.state, sum = total(), after = st.coins - sum;
    const rows = shopState.cart.map((id) => `<li data-item="${id}"><img src="${iconUrl(id)}" alt=""><span class="nm">${esc(ITEM[id].name)}<small>${KIND[ITEM[id].kind]}</small></span><b>${ITEM[id].price}</b><button class="btn btn-small" data-remove aria-label="${esc(ITEM[id].name)} 빼기">빼기</button></li>`).join('');
    m.$('[data-body]').innerHTML = shopState.cart.length
      ? `<ul class="receipt">${rows}</ul>
        <dl class="sum"><dt>가진 코인</dt><dd>${st.coins}</dd><dt>합계</dt><dd>− ${sum}</dd><dt>결제 후 남는 코인</dt><dd class="${after < 0 ? 'neg' : ''}">${after}</dd></dl>
        ${after < 0 ? `<p class="status err">코인이 ${-after}개 모자라요. 다이어리를 쓰면 코인을 받을 수 있어요.</p>` : ''}
        <p class="status" data-status aria-live="polite"></p>
        <div class="row"><button class="btn btn-primary" data-pay ${after < 0 ? 'disabled' : ''}>${sum}코인 결제하기</button></div>`
      : `<p class="shop-lead">장바구니가 비어 있어요. 진열대에서 마음에 드는 물건을 담아 오세요.</p><dl class="sum"><dt>가진 코인</dt><dd>${st.coins}</dd></dl>`;
  };
  m.body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-remove]')) {
      const id = e.target.closest('[data-item]').dataset.item;
      shopState.cart = shopState.cart.filter((x) => x !== id);
      orderId = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`; // 담은 것이 바뀌면 새 주문
      return paint();
    }
    const pay = e.target.closest('[data-pay]');
    if (!pay || paying) return;
    paying = true; pay.disabled = true; pay.textContent = '결제 중…';
    const items = [...shopState.cart];
    try {
      const r = await api('/api/shop/checkout', { method: 'POST', body: { orderId, items } });
      shopState.cart = [];
      setShopState(r.state);
      m.close();
      onBought?.(items, r);
    } catch (err) {
      if (err.data?.state) setShopState(err.data.state);
      paying = false; paint();
      const s = m.$('[data-status]'); if (s) { s.textContent = err.message; s.className = 'status err'; }
      orderId = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    }
  });
  paint();
  return m;
}

/** 결제 직후 안내: 산 물건을 바로 입기·데려가기 */
export function openBought(items, { onWear, onPet } = {}) {
  const wear = items.filter((id) => ITEM[id].kind === 'wear'), pets = items.filter((id) => ITEM[id].kind === 'pet'), rooms = items.filter((id) => ITEM[id].kind === 'room');
  const m = openModal({
    title: '구매 완료', label: '구매 완료', cls: 'shop-modal',
    html: `<div class="bought">${items.map((id) => `<figure><img src="${iconUrl(id)}" alt=""><figcaption>${esc(ITEM[id].name)}</figcaption></figure>`).join('')}</div>
      <p class="shop-lead">남은 코인 <b>${shopState.state.coins}</b>개${rooms.length ? ' · 방 소품은 내 방의 빈자리에 놓아 두었어요' : ''}.</p>
      <div class="row">${wear.length ? '<button class="btn btn-primary" data-wear>지금 착용하기</button>' : ''}${pets.length ? '<button class="btn btn-primary" data-pet>데리고 다니기</button>' : ''}<button class="btn" data-ok>계속 둘러보기</button></div>`,
  });
  m.$('[data-wear]')?.addEventListener('click', async () => { for (const id of wear) await onWear?.(id, true); m.close(); });
  m.$('[data-pet]')?.addEventListener('click', async () => { await onPet?.(pets[0]); m.close(); });
  m.$('[data-ok]').addEventListener('click', () => m.close());
  return m;
}

/** 가방: 산 물건 모아 보기 — 착용품 입기/벗기, 방 소품 놓기/치우기, 반려동물 데리고 다니기/집에 두기 */
export function openBag({ onWear, onPet, onPlace } = {}) {
  let tab = 'wear', busy = false;
  const m = openModal({ title: '가방', label: '가방', wide: true, cls: 'shop-modal bag-modal', html: '<div class="tabs" role="tablist"></div><div data-list></div>' });
  const paint = () => {
    const st = shopState.state;
    m.$('.tabs').innerHTML = Object.entries(KIND).map(([k, v]) => `<button class="tab${tab === k ? ' on' : ''}" role="tab" aria-selected="${tab === k}" data-tab="${k}">${v}</button>`).join('');
    const mine = st.owned.filter((id) => ITEM[id].kind === tab);
    const placed = new Set(st.placed.map((p) => p.id));
    m.$('[data-list]').innerHTML = mine.length ? `<div class="item-grid">${mine.map((id) => {
      const it = ITEM[id];
      const on = tab === 'wear' ? st.wear.includes(id) : tab === 'pet' ? st.pet === id : placed.has(id);
      const label = tab === 'wear' ? (on ? '벗기' : '착용하기') : tab === 'pet' ? (on ? '집에 두기' : '데리고 다니기') : (on ? '치우기' : '방에 놓기');
      return `<article class="item-card${on ? ' in-cart' : ''}" data-item="${id}"><div class="item-pic"><img src="${iconUrl(id)}" alt=""></div><h3>${esc(it.name)}</h3>
        <p class="item-use">${tab === 'room' ? `${SPOT_LABEL[it.spot]}에 놓여요` : esc(it.use)}${on ? ' · <b>사용 중</b>' : ''}</p>
        <button class="btn btn-small${on ? '' : ' btn-primary'}" data-act data-on="${on ? 0 : 1}">${label}</button></article>`;
    }).join('')}</div>` : `<p class="shop-lead">아직 가진 ${KIND[tab]}이 없어요. 내 방 문 → 상점에서 살 수 있어요.</p>`;
  };
  m.body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; return paint(); }
    const b = e.target.closest('[data-act]');
    if (!b || busy) return;
    busy = true; b.disabled = true;
    const id = b.closest('[data-item]').dataset.item, on = b.dataset.on === '1';
    try {
      if (tab === 'wear') await onWear?.(id, on);
      else if (tab === 'pet') await onPet?.(on ? id : null);
      else await onPlace?.(id, on);
    } catch (err) { toast(err.message); }
    busy = false; paint();
  });
  paint();
  return m;
}
