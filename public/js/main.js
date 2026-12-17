import { api, store, koDate, esc } from './api.js';
import * as net from './net.js';
import { Stage, drawAvatarScaled } from './stage.js';
import { SCALE, ready as backdropsReady, loadShop } from './render/backdrops.js';
import { PLACES, CHAT_PLACES, routeTo, pathDuration } from './shared/places.js';
import { room, setRoomPlaced } from './scenes/room.js';
import { kstTimeLabel, clockRects } from './render/roomitems.js';
import { applySky, applyGrade, setSkyData, setSkyClockOverride } from './render/sky.js';
import { rooftop } from './scenes/rooftop.js';
import { park, noteSlots } from './scenes/park.js';
import { shop } from './scenes/shop.js';
import { toast, closeAllModals, openModal } from './ui/modal.js';
import { openDiary, forgetEntry } from './ui/diary.js';
import { openDeskChat } from './ui/chat.js';
import { openNewsstand } from './ui/newsstand.js';
import { openAvatarMaker, paintMini } from './ui/avatarmaker.js';
import { openBookshelf, preloadBookshelf } from './ui/bookshelf.js';
import { openBook } from './ui/book.js';
import { openPlaces, openRadio, openTree, openStarWish, openWish, openMyWishes } from './ui/outdoor.js';
import { openManual } from './ui/manual.js';
import { shopState, loadShopState, setShopState, onShopState, openDisplay, openCounter, openBought, openGifted, openBag } from './ui/shop.js';
import { openProfile, openFriends } from './ui/friends.js';
import { initWhisper, requestWhisper } from './ui/whisper.js';
import { openForgot, showRecoveryCode, openChangePassword, openRecoveryCodeIssue } from './ui/recovery.js';
import { openNotices, loadNotices, showImportantNotice } from './ui/notices.js';
import { iconSvg } from './render/icons.js';
import { radio } from './audio/radio.js';
import * as amb from './audio/ambience.js';
import * as roomMusic from './audio/roommusic.js';

const SCENES = { room, rooftop, park, shop };
const $ = (s) => document.querySelector(s);

let user = null;
let stage = null;
let place = 'room';
let counts = { rooftop: 0, park: 0 };
let mySid = null;
let roomSeat = null; // 방에서 앉아 있는(또는 앉으러 가는) 자리
let moveToken = 0;
let starBtn = null;
let firstHint = null;

// ───────────── 첫 화면 ─────────────
function drawLanding() {
  const cv = $('#landing-art');
  cv.width = 320 * SCALE; cv.height = 180 * SCALE;
  const c = cv.getContext('2d');
  c.setTransform(SCALE, 0, 0, SCALE, 0, 0); c.imageSmoothingEnabled = false;
  room.background(c, { bookMonths: user ? bookMonths : [], placed: user ? shopState.state?.placed || [] : [], newsAllRead: !!user && newsUnread === 0, redraw: drawLanding });
  applySky(c, 'room', net.now()); // 첫 화면 방 그림도 지금 하늘
  room.animate(c, net.now(), { placed: user ? shopState.state?.placed || [] : [] }); // 탁상시계 바늘도 지금 시각으로
  drawAvatarScaled(c, PLACES.room.seats.chair.x, PLACES.room.seats.chair.y + 2, user?.avatar, { pose: 'sit', back: true });
  room.props[0].draw(c);
  applyGrade(c, 'room', net.now());
}
backdropsReady.then(() => { if (!$('#landing').hidden) drawLanding(); }); // 배경 그림을 다 받으면 첫 화면 그림도 다시
setInterval(() => { if (!$('#landing').hidden) drawLanding(); }, 30000); // 첫 화면 방 그림의 탁상시계·하늘도 시간에 맞춰

// ───────────── 첫 화면 (닉네임 확인·변경) ─────────────
let pendingNick = null; // 아직 계정이 없는 첫 방문자의 닉네임(바로 시작하기를 누를 때 계정 생성)

function showNick(name) {
  $('#nick-text').textContent = name;
  $('#nick-text').title = name;
}
function nickMsg(text, err = false) {
  const el = $('#nick-msg'); el.hidden = !text; el.textContent = text || ''; el.classList.toggle('err', err);
}

// 로그아웃 뒤 뒤로가기로 돌아온 경우(브라우저가 저장해 둔 화면) 다시 불러와 개인 기록이 보이지 않게
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// ───────────── 전체 접속자 수 (홈·방·옥상·공원 공통 상단) ─────────────
function paintOnline(n) { document.querySelectorAll('[data-online]').forEach((el) => { el.innerHTML = `<span class="ol-label">현재 접속 </span>${Number(n)}명`; el.title = `현재 접속 ${Number(n)}명`; }); }

// ───────────── 계정 (게스트 → 정식 계정, 로그인, 로그아웃) ─────────────
/** 홈 아래 링크: 계정(게스트 포함)이 있으면 '친구 · 계정 설정', 처음 온 사람은 '로그인 · 계정 만들기'(기존 창으로) */
function paintAccount() {
  $('#friends-btn').hidden = !user;
  $('#account-btn').hidden = !user;
  $('#login-link').hidden = !!user;
  $('#signup-link').hidden = !!user;
}

/** 계정 설정: 계정 상태 + 비밀번호 변경 · 복구 코드 발급 · 로그아웃 · 계정 만들기 · 다른 계정으로 로그인 */
function openAccountSettings() {
  const reg = !!user?.registered;
  const m = openModal({
    title: '계정 설정', label: '계정 설정', cls: 'settings-modal',
    html: `<p class="set-status">${reg ? `<span class="acct-badge">✔ 정식 계정</span> · ${esc(user.nickname)}<br><span class="muted">다른 브라우저나 기기에서도 닉네임과 비밀번호로 내 방에 들어올 수 있어요.</span>`
      : user ? `<b>임시 게스트</b> · ${esc(user.nickname)}<br><span class="muted">설치나 회원가입 없이 쓰는 중이에요. 다른 브라우저에서도 내 방에 들어오려면 <b>내 계정 만들기</b>로 비밀번호를 정해 두세요. 지금까지의 기록은 그대로 이어져요.</span>`
        : '<span class="muted">아직 계정이 없어요. 바로 시작하면 임시 닉네임으로 체험할 수 있어요.</span>'}</p>
      <div class="set-list">${reg
        ? '<button class="btn" data-password>비밀번호 변경</button><button class="btn" data-recovery>복구 코드 재발급</button><button class="btn" data-logout>로그아웃</button>'
        : '<button class="btn btn-primary" data-create>내 계정 만들기</button><button class="btn" data-login>로그인</button>'}</div>`,
  });
  m.$('[data-create]')?.addEventListener('click', () => { m.close(); openCreateAccount(); });
  m.$('[data-login]')?.addEventListener('click', () => { m.close(); openLogin(); });
  m.$('[data-password]')?.addEventListener('click', () => { m.close(); openChangePassword(); });
  m.$('[data-recovery]')?.addEventListener('click', () => { m.close(); openRecoveryCodeIssue(user?.nickname); });
  m.$('[data-logout]')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; logout(); });
  return m;
}

/** 프로필 편집: 닉네임 변경 + 아바타 꾸미기 */
function openProfileEdit() {
  const m = openModal({
    title: '프로필 편집', label: '프로필 편집', cls: 'profile-edit-modal',
    html: `<div class="pe-av"><canvas data-av width="20" height="36" aria-hidden="true"></canvas><button class="btn" data-avatar>🎨 아바타 꾸미기</button></div>
      <form class="acct-form" autocomplete="off">
        <label>닉네임 (최대 12자)<input name="nickname" maxlength="24" required></label>
        <p class="status" data-status aria-live="polite"></p>
        <button class="btn btn-primary" data-submit>닉네임 저장</button>
      </form>`,
  });
  paintMini(m.$('[data-av]'), user?.avatar || null);
  const f = m.$('form'), st = m.$('[data-status]');
  f.nickname.value = user?.nickname || pendingNick || '';
  m.$('[data-avatar]').addEventListener('click', () => { m.close(); showAvatarMaker(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = m.$('[data-submit]'); b.disabled = true; st.className = 'status';
    const r = await saveNickname(f.nickname.value);
    st.textContent = r.message; st.className = `status ${r.ok ? 'ok' : 'err'}`;
    b.disabled = false;
  });
  f.nickname.focus(); f.nickname.select();
  return m;
}

function accountForm(fields, submitLabel) {
  return `<form class="acct-form" autocomplete="on">${fields}<p class="status" data-status aria-live="polite"></p>
    <button class="btn btn-primary" data-submit>${submitLabel}</button></form>`;
}

function openCreateAccount() {
  const m = openModal({
    title: '내 계정 만들기', label: '내 계정 만들기',
    html: `<p class="muted" style="font-size:14px;margin-top:0">지금 쓰고 있는 방과 다이어리·영상·소원을 그대로 이어받아 정식 계정이 돼요. 다른 브라우저나 컴퓨터에서도 닉네임과 비밀번호로 내 방에 들어올 수 있어요.</p>
      ${accountForm(`<label>닉네임 (다른 사람과 겹치지 않는 이름, 최대 12자)<input name="nickname" maxlength="24" autocomplete="username" required></label>
        <label>비밀번호 (8자 이상)<input name="password" type="password" maxlength="64" autocomplete="new-password" required></label>
        <label>비밀번호 확인<input name="passwordConfirm" type="password" maxlength="64" autocomplete="new-password" required></label>
        <p class="muted rc-hint">계정을 만들면 비밀번호를 잊었을 때 쓸 <b>복구 코드</b>를 바로 드려요.</p>`, '계정 만들기')}`,
  });
  const f = m.$('form'), st = m.$('[data-status]');
  f.nickname.value = user?.nickname || pendingNick || '';
  f.nickname.focus(); f.nickname.select();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nickname = f.nickname.value.trim(), password = f.password.value, passwordConfirm = f.passwordConfirm.value;
    if (password !== passwordConfirm) { st.textContent = '비밀번호 확인이 일치하지 않아요.'; st.className = 'status err'; return; }
    m.$('[data-submit]').disabled = true; st.textContent = ''; st.className = 'status';
    try {
      if (!user) { user = (await api('/api/guest', { method: 'POST', body: {} })).user; await net.reconnect(); }
      const r = await api('/api/account/register', { method: 'POST', body: { nickname, password, passwordConfirm } });
      user = { ...user, ...r.user };
      showNick(user.nickname); paintAccount();
      $('#start-btn').textContent = '내 방으로 들어가기';
      m.close();
      nickMsg('정식 계정이 되었어요. 지금까지의 기록은 그대로예요.');
      // 복구 코드: 원문은 지금 한 번만 → 복사·파일 저장 후 '보관했어요'를 눌러야 다음(아바타 만들기)으로
      const next = () => showAvatarMaker({ first: true }); // 처음 방에 들어가기 전에 내 아바타 만들기
      if (r.recoveryCode) showRecoveryCode(r.recoveryCode, { nickname: user.nickname, title: '복구 코드 발급', lead: `<b>${esc(user.nickname)}</b> 님, 정식 계정이 되었어요.`, doneLabel: '보관했어요, 계속하기', onDone: next });
      else next();
    } catch (err) {
      st.textContent = err.message; st.className = 'status err';
      if (err.data?.error === 'taken') f.nickname.focus();
    } finally { if (m.$('[data-submit]')) m.$('[data-submit]').disabled = false; }
  });
}

function openLogin({ nickname = '', notice = '' } = {}) {
  const guestWarn = user && !user.registered
    ? '<p class="notice" style="font-size:14px">지금 이 브라우저의 임시 게스트 기록은 정식 계정으로 만들어 두지 않으면, 다른 계정으로 로그인한 뒤에는 다시 열 수 없어요.</p>' : '';
  const m = openModal({
    title: '로그인', label: '로그인',
    html: `${guestWarn}${accountForm(`<label>닉네임<input name="nickname" maxlength="24" autocomplete="username" required></label>
      <label>비밀번호<input name="password" type="password" maxlength="64" autocomplete="current-password" required></label>`, '로그인')}
      <p class="forgot-row"><button type="button" class="link-btn" data-forgot>비밀번호를 잊으셨나요?</button></p>`,
  });
  const f = m.$('form'), st = m.$('[data-status]');
  if (notice) { st.textContent = notice; st.className = 'status ok'; }
  if (nickname) { f.nickname.value = nickname; f.password.focus(); } else f.nickname.focus();
  m.$('[data-forgot]').addEventListener('click', () => { const n = f.nickname.value.trim(); m.close(); openForgot({ nickname: n, onBack: () => openLogin({ nickname: n }), onDone: (nickname) => openLogin({ nickname, notice: '새 비밀번호로 로그인해 주세요.' }) }); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    m.$('[data-submit]').disabled = true; st.textContent = ''; st.className = 'status';
    try {
      await api('/api/account/login', { method: 'POST', body: { nickname: f.nickname.value.trim(), password: f.password.value } });
      try { sessionStorage.setItem('haruEnter', '1'); } catch { /* */ }
      location.replace('/'); // 새 계정으로 처음부터 다시 불러와 원래 방으로
    } catch (err) {
      st.textContent = err.message; st.className = 'status err';
      m.$('[data-submit]').disabled = false;
    }
  });
}

async function logout() {
  try { await api('/api/account/logout', { method: 'POST' }); } catch { /* 이미 끝난 세션 */ }
  store.clearPrefix('draft:'); // 이 브라우저에 임시 저장된 다이어리 문장
  location.replace('/');
}

// ───────────── 아바타 꾸미기 (홈) ─────────────
let maker = null;
function showAvatarMaker({ first = false } = {}) {
  maker?.close();
  $('#landing-main').hidden = true;
  const done = () => { maker?.close(); maker = null; $('#landing-main').hidden = false; };
  maker = openAvatarMaker($('#avatar-maker'), {
    avatar: user?.avatar, first,
    onSave: async (avatar) => {
      if (!user) { // 첫 방문: 이 모습으로 바로 시작 (게스트 계정을 만들고 저장)
        user = (await api('/api/guest', { method: 'POST', body: pendingNick ? { nickname: pendingNick } : {} })).user;
        await net.reconnect(); paintAccount();
      }
      const r = await api('/api/me/avatar', { method: 'PUT', body: avatar });
      user = { ...user, avatar: r.user.avatar };
      paintMini($('#av-mini'), user.avatar);
      drawLanding();
      done();
      enterGame(); // 저장하고 내 방으로
    },
    onCancel: done,
  });
  window.scrollTo(0, 0);
}

// 서울의 일출·일몰 (서버가 날짜별로 정함). 한국 시간 날짜가 바뀌거나 한 시간마다 다시 받음
let skyDate = '';
async function refreshSky() {
  try {
    const d = await api('/api/sky');
    setSkyData(d); skyDate = d.today.date;
    if (!$('#landing').hidden) drawLanding();
  } catch { /* 다음에 다시 */ }
}
setInterval(() => {
  const today = new Date(net.now() + 9 * 3600e3).toISOString().slice(0, 10);
  if (today !== skyDate) refreshSky();
}, 60000);
setInterval(refreshSky, 3600000);

async function boot() {
  refreshSky();
  drawLanding();
  // 상단: 코인(다이어리 보상으로 모은 코인), 가방(산 물건 착용·배치·반려동물), 사용 설명서(청록 표지 책). 상점은 방 문으로 감
  document.querySelectorAll('[data-open-manual]').forEach((b) => { b.innerHTML = iconSvg('book', 24); b.addEventListener('click', () => openManual(0)); });
  $('#bag-btn').innerHTML = iconSvg('bag', 24);
  $('#bag-btn').addEventListener('click', openMyBag);
  $('#coin-ico').innerHTML = iconSvg('coin', 18);
  onShopState(paintShopState);
  net.on('online', ({ count }) => paintOnline(count));
  net.on('gift', ({ gifts }) => showGifts(gifts)); // 접속 중에 받은 선물
  net.on('friend:request', ({ nickname }) => toast(`${nickname} 님이 친구 신청을 보냈어요 · 홈의 ‘친구’에서 확인해요`, 5000));
  net.on('friend:accepted', ({ nickname }) => toast(`${nickname} 님이 친구 신청을 수락했어요`, 4500));
  $('#friends-btn').addEventListener('click', () => openFriends());
  // 방·옥상·상점 위쪽의 '친구': 접속 중인 친구에게 귓속말
  $('#friends-hud-btn').addEventListener('click', () => openFriends({ onWhisper: place === 'park' ? null : (f) => requestWhisper(f.userId, f.nickname) }));
  initWhisper({ getMe: () => user?.id });
  $('#account-btn').addEventListener('click', openAccountSettings);
  $('#notice-btn').addEventListener('click', openNotices);
  $('#login-link').addEventListener('click', () => openLogin());
  $('#signup-link').addEventListener('click', openCreateAccount);
  $('#profile-edit').addEventListener('click', openProfileEdit);
  // 예전 메일 링크(?reset= · ?verify=)로 들어와도 주소에 토큰이 남지 않게 (이메일 복구는 없어짐)
  if (/[?&](reset|verify)=/.test(location.search)) history.replaceState(null, '', '/');
  net.onConnect(() => { if (gameReady) onReconnect(); });
  net.connect();
  paintMini($('#av-mini'), null);
  // 느린 연결에서도 바로 누를 수 있도록 이전 세션 확인보다 먼저 연결
  $('#start-btn').addEventListener('click', start);
  try {
    const { user: u, suspended } = await api('/api/me');
    if (suspended) nickMsg('이용이 정지된 계정이에요. 운영자에게 문의해 주세요.');
    if (u) {
      user = user || u; showNick(u.nickname); paintAccount(); paintMini($('#av-mini'), user.avatar); drawLanding();
      refreshRoomBooks(); // 이미 쓴 기록을 첫 화면 그림의 책장에도 바로
      refreshShop(); // 방에 놓은 소품도
      refreshNewsUnread(); // 신문 포스트잇 색
      $('#start-btn').textContent = '내 방으로 들어가기';
      let enter = false;
      try { enter = sessionStorage.getItem('haruEnter') === '1'; sessionStorage.removeItem('haruEnter'); } catch { /* */ }
      checkGifts(); // 접속하지 않은 동안 받은 선물
      if (!enter) showImportantNotice().catch(() => {}); // 아직 안 읽은 중요 공지 하나
      if (enter) enterGame(); // 로그인 직후: 바로 원래 방으로
      return;
    }
  } catch { /* 첫 방문 */ }
  paintAccount();
  loadNotices(); // 처음 온 사람도 공지 목록은 볼 수 있음 (읽음 표시는 계정이 생긴 뒤부터)
  try { pendingNick = (await api('/api/nickname/suggest')).nickname; } catch { pendingNick = null; }
  showNick(pendingNick || '새 손님');
}

/** 닉네임 저장 → { ok, message } (계정이 있으면 그 계정의 이름만 바꿈: 일기·영상·친구는 그대로) */
async function saveNickname(raw) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, message: '닉네임을 입력해 주세요.' };
  if ([...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(name)].length > 12) return { ok: false, message: '닉네임은 12자까지 쓸 수 있어요.' };
  try {
    if (user) {
      const r = await api('/api/me', { method: 'PATCH', body: { nickname: name } });
      user = { ...user, nickname: r.user.nickname };
      showNick(user.nickname);
      return { ok: true, message: '닉네임을 바꿨어요.' };
    }
    pendingNick = name; showNick(name);
    return { ok: true, message: '입장할 때 이 닉네임을 써요.' };
  } catch (err) { return { ok: false, message: err.message }; }
}

async function start() {
  $('#start-btn').disabled = true;
  try {
    if (!user) {
      const r = await api('/api/guest', { method: 'POST', body: pendingNick ? { nickname: pendingNick } : {} });
      user = r.user;
      await net.reconnect(); // 새 게스트 쿠키로 실시간 연결을 다시 맺음
      paintAccount();
    }
    enterGame();
  } catch (e) {
    $('#start-error').hidden = false; $('#start-error').textContent = e.message;
  } finally { $('#start-btn').disabled = false; }
}

/** 방에서 '← 홈으로': 게스트 세션은 그대로 두고 첫 화면으로 */
function goLanding() {
  closeAllModals();
  roomMusic.stop();
  moveToken++; // 방에서 걷던 동작 취소
  $('#game').hidden = true;
  $('#landing').hidden = false;
  showNick(user.nickname); nickMsg(''); paintAccount();
  $('#start-btn').textContent = '내 방으로 들어가기';
  drawLanding();
}

let gameReady = false;
function enterGame() {
  $('#landing').hidden = true;
  $('#game').hidden = false;
  if (gameReady) { stage.resize(); enterRoom('center'); refreshShop(); return; }
  gameReady = true;
  stage = new Stage();
  bindStage();
  bindSocket();
  bindHud();
  setInterval(tickSounds, 110);
  enterRoom('center');
  refreshShop(); // 코인·산 소품·착용품
  preloadBookshelf(); // 책장 화면 그림을 미리 (누르면 바로 보이게)
  // 처음 온 사람에게는 사용 설명서를 한 번 펼쳐 줌 (이후엔 상단 책 버튼으로)
  if (!store.get('manualSeen')) { store.set('manualSeen', true); openManual(0); }
}

// ───────────── 공통 ─────────────
async function fade(fn) {
  $('#fade').classList.add('on');
  await new Promise((r) => setTimeout(r, 330));
  await fn();
  $('#fade').classList.remove('on');
}

function setHud() {
  $('#hud-place').textContent = PLACES[place].name;
  $('#home-link').hidden = place !== 'room'; // '← 홈으로'는 개인 방에서만
  $('#my-wishes-btn').hidden = place === 'room' || place === 'shop';
  $('#friends-hud-btn').hidden = place === 'park'; // 공원에서는 귓속말을 하지 않음
  const chat = CHAT_PLACES.includes(place); // 말풍선 대화: 옥상·상점
  $('#chat-form').hidden = !chat;
  $('#chat-input').placeholder = place === 'shop' ? '상점에 있는 사람들에게 한마디 (최대 50자)' : '옥상에 있는 사람들에게 한마디 (최대 50자)';
  // 화면 아래 띠는 대화 입력창이 필요할 때만 (상시 조작 설명은 두지 않음)
  $('#bottom').hidden = !chat;
  stage.resize();
}

// ───────────── 내 방 (혼자만의 공간, 서버 접속자 수에 포함되지 않음) ─────────────
async function enterRoom(from = 'door') {
  place = 'room';
  roomSeat = null;
  roomMusic.stop(); // 방에 들어올 때는 늘 조용하게 (직접 켜야 재생)
  stage.setScene(room, PLACES.room, 'room', roomCtx());
  const n = PLACES.room.targets[from] || PLACES.room.spawn;
  stage.upsert('me', { nickname: user.nickname, avatar: user.avatar, me: true, points: [{ x: n.x, y: n.y }], startAt: net.now(), seat: null });
  setHud();
  refreshRoomBooks();
  refreshNewsUnread();
  if (!store.get('firstHintShown')) {
    store.set('firstHintShown', true);
    firstHint = stage.banner(196, 92, '책상을 눌러 오늘의 한 장을 기록해 보세요', 20000, 'first-hint');
  }
}

const roomCtx = () => ({ bookMonths, placed: shopState.state?.placed || [], newsAllRead: newsUnread === 0, redraw: () => { if (place === 'room' && stage) stage.renderBackground(roomCtx()); } }); // 방 배경: 색칠된 책 + 산 소품

// 주간신문 포스트잇: 안 읽은 호 수 (null = 아직 모름 → 그림의 빨강 그대로)
let newsUnread = null;
function setNewsUnread(n) {
  if (n === newsUnread) return;
  newsUnread = n;
  if (place === 'room' && stage) stage.renderBackground(roomCtx());
  if (!$('#landing').hidden) drawLanding();
}
async function refreshNewsUnread() { try { setNewsUnread((await api('/api/news/unread')).unread); } catch { /* */ } }

/** 방 책장: 책 12권 = 1~12월. 방에는 늘 올해(한국 시간) 책장 — 기록이 있는 달의 책만 저장된 색으로, 나머지는 회갈색 */
let bookMonths = [];
async function loadBookMonths() {
  try { const { books } = await api('/api/books'); bookMonths = books.map((b) => ({ month: b.month, color: b.color })); } catch { /* */ }
  return bookMonths;
}
async function refreshRoomBooks() {
  await loadBookMonths();
  if (place === 'room' && stage) stage.renderBackground(roomCtx());
  if (!$('#landing').hidden) drawLanding();
}

/**
 * 방 안에서 목표 위치(또는 자리)까지 걷기. 가구는 돌아가고, 걷는 도중 다시 누르면 지금 위치에서 방향을 바꿉니다.
 * 도착하면 true, 다른 이동으로 취소되면 false
 */
function walkLocal(target, seat = null) {
  const token = ++moveToken;
  const e = stage.entities.get('me');
  const cur = stage.pos(e);
  if (seat && roomSeat === seat && !cur.moving) return Promise.resolve(true); // 이미 앉아 있음
  const seatedNow = roomSeat && !cur.moving ? roomSeat : null;
  const pts = routeTo(place, cur, target, { seatNow: seatedNow, seatTo: seat });
  if (!pts) return Promise.resolve(false);
  stage.upsert('me', { points: pts.length > 1 ? pts : [pts[0], pts[0]], startAt: net.now(), seat });
  roomSeat = seat;
  return new Promise((r) => setTimeout(() => r(token === moveToken), pathDuration(pts) + 60));
}
const sitAtDesk = () => walkLocal(PLACES.room.seats.chair.approach, 'chair');

async function openMonth(month, entryId, { year = null } = {}) {
  if (place === 'room' && !(await sitAtDesk())) return;
  try {
    const { entries } = await api(`/api/diary/month/${month}`);
    if (!entries.length) return toast('이 달에는 기록이 없어요.');
    const idx = Math.max(0, entries.findIndex((e) => e.id === entryId));
    const [y, m] = month.split('-');
    // 책장에서 연 책이면, 닫을 때 방금 보던 해의 책장으로 돌아감
    const back = year ? () => setTimeout(() => { if (place === 'room' && !$('#game').hidden) openBookshelf({ onOpenMonth: openMonth, onOpenExample: openExample, year }); }, 0) : undefined;
    openBook({ title: `📖 ${y}년 ${Number(m)}월의 책`, entries, index: entryId ? idx : 0, onDeleted: (e) => { forgetEntry(e.id); refreshRoomBooks(); }, onClose: back });
  } catch (e) { toast(e.message); }
}

const REWARD_LABEL = { first: '첫 다이어리', daily: '오늘의 다이어리', month_first: '이달의 첫 다이어리', streak7: '7일 연속 기록' };
function showReward(reward, coins) {
  if (shopState.state) setShopState({ ...shopState.state, coins });
  else refreshShop();
  if (reward) toast(`🪙 ${REWARD_LABEL[reward.kind] || '다이어리'} 보상 +${reward.amount}코인 · 가진 코인 ${coins}`, 4500);
}

function openExample(examples, id) {
  const idx = Math.max(0, examples.findIndex((e) => e.id === id));
  openBook({ title: '📘 예시 기록 (체험용)', entries: examples, index: idx, example: true });
}

async function onRoomHotspot(id) {
  if (id === 'clock') { // 탁상시계: 바로 위에 지금 시각 (서버 시각 기준 한국 시간)
    const r = clockRects(shopState.state?.placed)[0];
    if (r) { document.querySelectorAll('.clock-tip').forEach((el) => el.remove()); stage.tooltip.hidden = true; stage.banner(r.x + r.w / 2, r.y - 1, kstTimeLabel(net.now()), 3200, 'clock-tip'); }
    return;
  }
  if (id === 'desk') {
    firstHint?.remove(); firstHint = null;
    if (await sitAtDesk()) openDeskChat({ onWrite: () => openDiary({ onViewInShelf: openMonth, onSaved: () => refreshRoomBooks(), onReward: showReward }) });
  } else if (id === 'news') {
    if (await walkLocal(PLACES.room.targets.news)) openNewsstand({ onUnread: setNewsUnread });
  } else if (id === 'shelf') {
    if (await walkLocal(PLACES.room.targets.shelf)) openBookshelf({ onOpenMonth: openMonth, onOpenExample: openExample });
  } else if (id === 'door') {
    if (await walkLocal(PLACES.room.targets.door)) openPlaces({ counts, onChoose: goOutside, shopMonth: shopMonth() });
  } else if (id === 'cd') {
    // 재생 중이면 바로 정지. 꺼져 있으면 CD 플레이어 앞까지 걸어가 도착하자마자 재생 (한 번만 누르면 됨)
    if (roomMusic.isPlaying()) { moveToken++; roomMusic.stop(); return; }
    roomMusic.prime(); // 클릭 순간에 재생 권한을 얻어 둠 (모바일 자동재생 정책)
    if (await walkLocal(PLACES.room.targets.cd)) { if (place === 'room') roomMusic.play(); } else roomMusic.cancelPrime();
  }
}

// ───────────── 상점 (혼자 둘러보는 곳) ─────────────
/** 그달(한국 시간). 서버가 알려 준 달이 있으면 그것(테스트 시계와도 맞음) */
const shopMonth = () => shopState.state?.month || Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', month: 'numeric' }).format(new Date()));

function paintShopState(st) {
  setRoomPlaced(st.placed); // 탁상시계를 누르는 자리
  $('#coin-count').textContent = st.coins;
  $('#coin-chip').hidden = false;
  if (user && st.avatar) {
    user = { ...user, avatar: st.avatar };
    const me = stage?.entities.get(place === 'room' ? 'me' : mySid);
    if (me) me.avatar = st.avatar;
  }
  if (place === 'room' && stage) stage.renderBackground(roomCtx());
  if (!$('#landing').hidden) drawLanding();
}
async function refreshShop() { try { await loadShopState(); } catch { /* */ } }

async function wearItem(id, on) {
  const r = await api('/api/me/wear', { method: 'POST', body: { item: id, on } });
  setShopState(r.state);
}
async function choosePet(id) {
  const r = await api('/api/me/pet', { method: 'POST', body: { item: id } });
  setShopState(r.state);
}
async function placeItem(id, on) {
  const r = await api('/api/room/place', { method: 'POST', body: { item: id, on } });
  setShopState(r.state);
}
async function openMyBag() {
  try { await loadShopState(); } catch (e) { return toast(e.message); }
  openBag({ onWear: wearItem, onPet: choosePet, onPlace: placeItem });
}
// 상점(함께 쓰는 곳): 진열대·계산대를 누르면 그 앞으로 걸어가며 내 화면에만 창이 열림 (여러 사람이 같은 진열대·계산대를 동시에 써도 됨)
const shopPeople = () => (stage ? [...stage.entities.values()].filter((e) => !e.me && e.userId).map((e) => ({ userId: e.userId, nickname: e.nickname })) : []);
const showCounter = () => openCounter({
  getShopPeople: shopPeople,
  onBought: (items) => openBought(items, { onWear: wearItem, onPet: choosePet }),
  onGifted: (items, to) => openGifted(items, to),
});
const goCounter = () => { if (place !== 'shop') return; newIntent(); net.emit('move', PLACES.shop.targets.counter); showCounter(); };
function onShopHotspot(id) {
  if (id === 'door') return walkHome();
  newIntent();
  if (id === 'shelf') { net.emit('move', PLACES.shop.targets.shelf); openDisplay('permanent', { onCounter: goCounter }); }
  else if (id === 'table') { net.emit('move', PLACES.shop.targets.table); openDisplay('monthly', { onCounter: goCounter }); }
  else if (id === 'counter') goCounter();
}

// ───────────── 받은 선물 알림 ─────────────
/** 받침에 맞춰 '을/를' (예: 체크 목도리를, 머리핀을). 한글로 끝나지 않으면 '을(를)' */
const eulReul = (w) => { const c = w.charCodeAt(w.length - 1); return c < 0xac00 || c > 0xd7a3 ? `${w}을(를)` : (c - 0xac00) % 28 ? `${w}을` : `${w}를`; };
/** 선물 알림을 작게 띄우고(여러 개면 차례로) 본 것으로 표시 */
function showGifts(gifts) {
  if (!gifts?.length) return;
  gifts.forEach((g, i) => setTimeout(() => toast(`🎁 ${g.from}님이 ${eulReul(g.itemName)} 선물했어요 · 가방에서 착용하거나 방에 놓을 수 있어요`, 5500), i * 1200));
  api('/api/gifts/seen', { method: 'POST', body: { ids: gifts.map((g) => g.id) } }).catch(() => {});
  refreshShop();
}
/** 접속하지 않은 동안 받은 선물 (로그인·입장 때 한 번) */
async function checkGifts() { try { showGifts((await api('/api/gifts/unseen')).gifts); } catch { /* */ } }

// ───────────── 야외 (옥상 / 공원) ─────────────
const toEntity = (p) => ({
  userId: p.userId, nickname: p.nickname, avatar: p.avatar, me: p.sid === mySid, points: p.points, startAt: p.startAt, seat: p.seat,
  wish: p.wish ? { wishId: p.wish.wishId, until: localTime(p.wish.until) } : null,
});
const localTime = (serverTs) => serverTs - (net.now() - Date.now());

async function goOutside(placeId, { silent = false } = {}) {
  const run = async () => {
    if (placeId === 'shop') {
      try { await loadShopState(); } catch (e) { toast(e.message); return; }
      await loadShop(shopState.state.month);
      if (place !== 'shop') shopState.cart = [];
    }
    const r = await net.emit('join', { place: placeId });
    if (!r?.ok) { toast(r?.message || '입장하지 못했어요.'); return; }
    roomMusic.stop();
    if (place === 'rooftop' && placeId !== 'rooftop') radio.leave();
    if (placeId !== 'park') amb.stopNight(); else amb.startNight(); // 공원: 들어서자마자 밤 풀벌레·바람 소리
    place = placeId; mySid = r.you;
    stage.setScene(SCENES[placeId], PLACES[placeId], placeId, {});
    r.players.forEach((p) => stage.upsert(p.sid, toEntity(p)));
    setHud();
    if (placeId === 'rooftop') radio.enter(r.radio); else radio.leave();
    if (placeId === 'park') refreshTree();
    if (!silent) toast(placeId === 'shop' ? `${shopState.state.month}월의 상점이에요 · 지금 ${counts[placeId] || r.players.length}명 · 진열대를 눌러 구경해 보세요` : `${PLACES[placeId].name}에 왔어요 · 지금 ${counts[placeId] || r.players.length}명`);
  };
  if (silent) await run(); else await fade(run);
}

async function refreshTree() {
  try {
    const { wishes } = await api('/api/wishes/tree');
    if (place === 'park') stage.renderBackground({ treeNotes: noteSlots(wishes) });
  } catch { /* */ }
}

async function goHome() {
  closeAllModals();
  hideStarButton();
  await fade(async () => {
    await net.emit('leave');
    radio.leave();
    amb.stopNight();
    mySid = null;
    await enterRoom('door');
  });
}

/** 야외에서 새 행동(바닥·자리·라디오·나무·출입구 클릭)이 생길 때마다 증가 → 걷던 귀가 동작은 취소됨 */
let outdoorIntent = 0;
const newIntent = () => ++outdoorIntent;

/** 계단실 문 / 산책로 입구: 그곳까지 걸어간 뒤 내 방으로. 도착 전에 다른 곳을 누르면 취소 */
async function walkHome() {
  const token = newIntent();
  const from = place;
  const target = PLACES[from].targets.exit;
  const r = await net.emit('move', target);
  if (!r?.ok) { if (r?.message) toast(r.message); return; }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    await new Promise((res) => setTimeout(res, 100));
    if (token !== outdoorIntent || place !== from) return; // 다른 곳을 눌러 귀가 취소
    const e = stage.entities.get(mySid);
    if (!e) return;
    const p = stage.pos(e);
    const end = e.points[e.points.length - 1];
    if (!p.moving && Math.hypot(end.x - target.x, end.y - target.y) <= 3) return goHome();
  }
}

function onOutdoorHotspot(id) {
  if (id === 'exit') return walkHome();
  newIntent();
  if (id === 'radio') { net.emit('move', PLACES.rooftop.targets.radio); openRadio({ getState: radio.getState, myUserId: user.id }); }
  if (id === 'tree') { net.emit('move', PLACES.park.targets.tree); openTree({ onPosted: () => refreshTree() }); }
}

// ───────────── 별똥별 ─────────────
function hideStarButton() { starBtn?.remove(); starBtn = null; }

function onStar(ev) {
  if (ev.place !== place) return;
  stage.showStar({ ...ev, at: ev.at });
  const showAt = localTime(ev.at) + 1500;
  setTimeout(() => {
    if (place !== ev.place) return;
    hideStarButton();
    starBtn = document.createElement('button');
    starBtn.className = 'btn btn-glow wish-btn';
    starBtn.textContent = '🌠 별똥별이 지나갔어요 · 소원 빌기';
    starBtn.addEventListener('click', () => { hideStarButton(); openStarWish({ starId: ev.id, place: ev.place }); });
    stage.fixed.appendChild(starBtn); // 화면에 고정 (장면을 좌우로 옮겨도 보이게)
    const b = starBtn;
    setTimeout(() => { if (starBtn === b) hideStarButton(); }, 20000);
  }, Math.max(0, showAt - Date.now()));
}

// ───────────── 연결 ─────────────
function bindStage() {
  stage.on('hotspot', (id) => (place === 'room' ? onRoomHotspot(id) : place === 'shop' ? onShopHotspot(id) : onOutdoorHotspot(id)));
  // 다른 사람의 아바타: 닉네임 + 친구 신청
  stage.on('player', (sid) => {
    const e = stage.entities.get(sid);
    if (!e?.userId) return;
    // 옥상·상점에서는 귓속말 요청도 (공원에서는 받지도 보내지도 않음)
    openProfile({ userId: e.userId, nickname: e.nickname, onWhisper: CHAT_PLACES.includes(place) ? () => requestWhisper(e.userId, e.nickname) : null });
  });
  // 빈 바닥: 방에서는 혼자 걷고, 옥상·공원에서는 서버가 경로를 정해 모든 화면에 같은 움직임을 보냄
  stage.on('floor', async (_id, hit) => {
    if (place === 'room') return walkLocal({ x: hit.x, y: hit.y });
    newIntent();
    const r = await net.emit('move', { x: hit.x, y: hit.y });
    if (r && !r.ok && r.message) toast(r.message);
  });
  stage.on('seat', async (id) => {
    if (place === 'room') return;
    newIntent();
    const r = await net.emit('sit', { seat: id });
    if (!r?.ok && r?.message) toast(r.message);
  });
  stage.on('wish', (id) => { const e = stage.entities.get(id); if (e?.wish) openWish(e.wish.wishId); });
  stage.on('step', onStep);
  stage.on('note', (wishId) => openWish(wishId, { title: '🌳 소원 쪽지' })); // 나무에 걸린 쪽지를 하나씩 눌러 읽기
}

function bindSocket() {
  net.on('counts', (c) => { counts = c; });
  net.on('session', (s) => { if (user && !s.user) toast('로그인 정보가 바뀌었어요. 새로고침해 주세요.', 6000); });
  net.on('player:join', (p) => { if (place !== 'room') stage.upsert(p.sid, toEntity(p)); });
  net.on('player:leave', ({ sid }) => { if (place !== 'room') stage.remove(sid); });
  net.on('player:rename', ({ sid, nickname }) => {
    const e = stage.entities.get(sid);
    if (!e) return;
    e.nickname = nickname;
    e.tag.textContent = e.me ? `${nickname} (나)` : nickname;
  });
  net.on('player:avatar', ({ sid, avatar }) => { const e = stage.entities.get(sid); if (e) e.avatar = avatar; }); // 다른 사람이 아바타를 바꿈
  net.on('player:move', (m) => { if (place !== 'room' && stage.entities.has(m.sid)) stage.upsert(m.sid, { points: m.points, startAt: m.startAt, seat: m.seat }); });
  net.on('chat', ({ sid, text }) => { if (CHAT_PLACES.includes(place)) stage.say(sid, text); });
  net.on('wish:float', ({ sid, wishId, until }) => { const e = stage.entities.get(sid); if (e && place !== 'room') e.wish = { wishId, until: localTime(until) }; });
  net.on('star', onStar);
  net.on('radio', (snap) => radio.apply(snap, snap.kind));
  net.on('wish:reaction', ({ kind, text }) => toast(`누군가 내 소원 “${text.slice(0, 20)}${text.length > 20 ? '…' : ''}”에 ${kind === 'cheer' ? '📣 응원' : '🤝 공감'}을 보냈어요`, 4500));
  radio.onStarted((cur) => { if (place === 'rooftop') stage.banner(250, 90, `${cur.requestedBy} 님의 신청곡 ♪`, 7000); });

}

function onReconnect() {
  // 연결이 끊겼다 다시 붙으면 있던 야외 장소에 다시 들어감
  if (place !== 'room') goOutside(place, { silent: true });
}

function bindHud() {
  $('#home-link').addEventListener('click', goLanding);
  $('#my-wishes-btn').addEventListener('click', openMyWishes);
  const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
  const len = (s) => [...seg.segment(s)].length;
  const input = $('#chat-input'), counter = $('#chat-count');
  input.addEventListener('input', () => {
    const n = len(input.value.trim());
    counter.textContent = `${n}/50`; counter.classList.toggle('over', n > 50);
  });
  $('#chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (len(text) > 50) return toast('한 번에 50자까지 말할 수 있어요.');
    const r = await net.emit('chat', { text });
    if (r?.ok) { input.value = ''; counter.textContent = '0/50'; counter.classList.remove('over'); } else if (r?.message) toast(r.message);
  });
}

// 공원: 들어가면 풀벌레·바람 소리가 계속(서 있을 때·앉았을 때 모두), 다른 곳에선 멈춤
function tickSounds() {
  if (!stage) return;
  if (place === 'rooftop') stage.sceneState.radioPlaying = radio.isAudible();
  if (place !== 'park') amb.stopNight();
}
/** 내 아바타가 실제로 한 발 내딛을 때(걷기 그림이 바뀔 때)마다 바닥에 맞는 발소리. 멈추거나 앉으면 걸음이 없으니 소리도 없음 */
let lastStepAt = 0;
function onStep(p) {
  if (place !== 'park') return;
  if (performance.now() - lastStepAt < 160) return; // 걷다가 방향을 바꾼 순간 두 발이 겹쳐 들리지 않게
  lastStepAt = performance.now();
  amb.footstep(park.surfaceAt(p.x, p.y));
}

// 디버그/자동 테스트용 읽기 전용 상태
window.__haru = {
  get place() { return place; }, get mySid() { return mySid; }, get user() { return user; },
  books: () => bookMonths.map((b) => b.month), // 색칠된 책(1~12월)
  newsUnread: () => newsUnread, // 포스트잇: 0이면 회색
  bookColors: () => bookMonths.map((b) => `${b.month}:${b.color}`),
  entities: () => stage ? [...stage.entities.values()].map((e) => ({ id: e.id, nickname: e.nickname, avatar: e.avatar || null, seat: e.seat, me: e.me, bubble: e.bubble?.el.textContent || null, wish: !!e.wish, pos: stage.pos(e), points: e.points, startAt: e.startAt })) : [],
  radio: () => { const a = document.getElementById('radio-audio'); return { src: a.src, paused: a.paused, muted: a.muted, time: a.currentTime, state: radio.getState() }; },
  ambience: () => amb.isNightOn(),
  steps: () => amb.stepLog(),
  roomMusic: () => roomMusic.state(),
  skyAt: (ms) => setSkyClockOverride(ms), // 점검용: 하늘 시각 고정 (null이면 원래대로)
  skyNow: () => import('./render/sky.js').then((m) => m.lightAt(net.now())),
  shop: () => ({ ...shopState.state, cart: [...shopState.cart] }),
  roomMusicSkip: () => roomMusic._skipToEnd(),
  get star() { return stage?.star; },
  koDate,
};

boot();
