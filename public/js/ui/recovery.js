// 비밀번호를 잊었을 때 · 복구 이메일
// - '비밀번호를 잊으셨나요?' → '비밀번호 재설정' 창: 복구 이메일 입력 → 메일의 링크 → 새 비밀번호 두 번 → 새 비밀번호로 로그인
// - 복구 이메일 등록·변경(정식 계정, 지금 비밀번호 확인) → 인증 메일의 링크를 눌러야 등록 완료
// - 닉네임만으로 비밀번호를 바꾸는 길은 없음
import { api, esc } from '../api.js';
import { openModal, toast } from './modal.js';

const GENERIC = '입력한 주소로 가입한 계정이 있으면 재설정 메일을 보내드려요.';

/** 로그인 창의 '비밀번호를 잊으셨나요?' */
export function openForgot({ onBack } = {}) {
  const m = openModal({
    title: '비밀번호 재설정', label: '비밀번호 재설정', cls: 'recovery-modal',
    html: `<p class="muted rc-lead">계정에 등록하고 인증한 <b>복구 이메일</b>을 입력하면, 새 비밀번호를 정할 수 있는 링크를 보내드려요. 링크는 30분 동안 한 번만 쓸 수 있어요.</p>
      <form class="acct-form" autocomplete="on">
        <label>복구 이메일<input name="email" type="email" maxlength="254" autocomplete="email" required></label>
        <p class="status" data-status aria-live="polite"></p>
        <button class="btn btn-primary" data-submit>재설정 메일 받기</button>
      </form>
      <details class="rc-help"><summary>복구 이메일을 등록하지 않았어요</summary>
        <p>복구 이메일이 없는 계정은 닉네임만으로 비밀번호를 바꿀 수 없어요(다른 사람이 내 계정을 가져가지 못하게). 다른 기기나 브라우저에 아직 로그인되어 있다면, 거기서 홈 → <b>복구 이메일</b>로 주소를 등록한 뒤 이 화면에서 다시 요청해 주세요. 로그인된 곳이 없다면 지금은 복구가 어려워요.</p>
      </details>
      ${onBack ? '<p class="forgot-row"><button type="button" class="link-btn" data-back>← 로그인으로 돌아가기</button></p>' : ''}`,
  });
  const f = m.$('form'), st = m.$('[data-status]');
  f.email.focus();
  m.$('[data-back]')?.addEventListener('click', () => { m.close(); onBack(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = m.$('[data-submit]'); b.disabled = true; st.textContent = ''; st.className = 'status';
    try {
      const r = await api('/api/account/password/forgot', { method: 'POST', body: { email: f.email.value.trim() } });
      st.textContent = r.message || GENERIC; st.className = 'status ok';
      b.textContent = '메일 다시 받기';
      setTimeout(() => { b.disabled = false; }, 60000); // 1분 뒤 다시 요청 가능 (서버도 같은 제한)
    } catch (err) { st.textContent = err.message; st.className = 'status err'; b.disabled = false; }
  });
  return m;
}

/** 메일의 재설정 링크(/?reset=…)로 들어왔을 때: 새 비밀번호 두 번 */
export async function openReset(token, { onDone } = {}) {
  const m = openModal({ title: '비밀번호 재설정', label: '비밀번호 재설정', cls: 'recovery-modal', html: '<p class="muted">링크를 확인하는 중…</p>' });
  let info;
  try { info = await api(`/api/account/password/reset?token=${encodeURIComponent(token)}`); } catch (e) {
    m.body.innerHTML = `<p class="status err">${esc(e.message)}</p><div class="row"><button class="btn" data-again>재설정 메일 다시 받기</button></div>`;
    m.$('[data-again]').addEventListener('click', () => { m.close(); openForgot(); });
    return m;
  }
  m.body.innerHTML = `<p class="muted rc-lead"><b>${esc(info.nickname)}</b> 계정의 새 비밀번호를 정해 주세요. 바꾸면 모든 기기에서 로그아웃되고, 새 비밀번호로 다시 로그인해요. 다이어리·코인·친구·보관함은 그대로예요.</p>
    <form class="acct-form" autocomplete="on">
      <input type="text" name="username" autocomplete="username" value="${esc(info.nickname)}" hidden>
      <label>새 비밀번호 (8자 이상)<input name="password" type="password" maxlength="64" autocomplete="new-password" required></label>
      <label>새 비밀번호 확인<input name="passwordConfirm" type="password" maxlength="64" autocomplete="new-password" required></label>
      <p class="status" data-status aria-live="polite"></p>
      <button class="btn btn-primary" data-submit>새 비밀번호 저장</button>
    </form>`;
  const f = m.$('form'), st = m.$('[data-status]');
  f.password.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (f.password.value !== f.passwordConfirm.value) { st.textContent = '비밀번호 확인이 일치하지 않아요.'; st.className = 'status err'; return; }
    const b = m.$('[data-submit]'); b.disabled = true;
    try {
      const r = await api('/api/account/password/reset', { method: 'POST', body: { token, password: f.password.value, passwordConfirm: f.passwordConfirm.value } });
      m.close();
      onDone?.(r.nickname);
    } catch (err) { st.textContent = err.message; st.className = 'status err'; b.disabled = false; }
  });
  return m;
}

/** 메일의 인증 링크(/?verify=…) */
export async function handleVerifyLink(token) {
  try {
    const r = await api('/api/account/email/verify', { method: 'POST', body: { token } });
    toast(`복구 이메일(${r.email})을 등록했어요. 비밀번호를 잊으면 이 주소로 재설정할 수 있어요.`, 6500);
  } catch (e) { toast(e.message, 6500); }
}

/** 홈의 '복구 이메일': 지금 상태 + 등록·변경 (지금 비밀번호 확인) */
export async function openRecoveryEmail() {
  const m = openModal({ title: '복구 이메일', label: '복구 이메일', cls: 'recovery-modal', html: '<p class="muted">불러오는 중…</p>' });
  let st;
  try { st = await api('/api/account/email'); } catch (e) { m.body.innerHTML = `<p class="status err">${esc(e.message)}</p>`; return m; }
  const now = st.email ? `지금 등록된 주소: <b>${esc(st.email)}</b> (인증 완료)` : '아직 등록된 복구 이메일이 없어요. 등록해 두면 비밀번호를 잊었을 때 재설정 메일을 받을 수 있어요.';
  m.body.innerHTML = `<p class="rc-lead">${now}${st.pending ? `<br><span class="muted">인증을 기다리는 주소: ${esc(st.pending)} — 메일의 링크를 눌러 주세요.</span>` : ''}</p>
    <form class="acct-form" autocomplete="on">
      <label>${st.email ? '새 복구 이메일' : '복구 이메일'}<input name="email" type="email" maxlength="254" autocomplete="email" required></label>
      <label>지금 비밀번호 (본인 확인)<input name="password" type="password" maxlength="64" autocomplete="current-password" required></label>
      <p class="status" data-status aria-live="polite"></p>
      <button class="btn btn-primary" data-submit>인증 메일 보내기</button>
    </form>`;
  const f = m.$('form'), s = m.$('[data-status]');
  f.email.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = m.$('[data-submit]'); b.disabled = true; s.textContent = ''; s.className = 'status';
    try {
      const r = await api('/api/account/email', { method: 'POST', body: { email: f.email.value.trim(), password: f.password.value } });
      if (r.sent === false) { s.textContent = '인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.'; s.className = 'status err'; }
      else { s.textContent = `${r.pending}로 인증 메일을 보냈어요. 메일의 링크(24시간 동안 유효)를 누르면 등록돼요. 메일이 안 보이면 스팸함도 확인해 주세요.`; s.className = 'status ok'; }
      f.password.value = '';
      setTimeout(() => { b.disabled = false; }, 60000);
    } catch (err) { s.textContent = err.message; s.className = 'status err'; b.disabled = false; }
  });
  return m;
}
