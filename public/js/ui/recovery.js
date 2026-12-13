// 복구 코드 · 비밀번호를 잊었을 때 · 비밀번호 변경
// - 가입할 때 받은 복구 코드(원문은 그때 한 번만 보여 줌)를 복사하거나 파일로 저장
// - '비밀번호를 잊으셨나요?' → ① 닉네임 ② 복구 코드 ③ 본인 확인 ④ 새 비밀번호 두 번 ⑤ 완료 → 다시 로그인
// - 닉네임만으로 비밀번호를 바꾸는 길은 없음
import { api, esc } from '../api.js';
import { openModal, toast } from './modal.js';

export const CODE_NOTICE = '비밀번호를 잊었을 때 사용할 수 있는 나만의 복구 코드예요. 안전한 곳에 보관해 주세요. 비밀번호와 복구 코드를 모두 잃어버리면 계정 복구가 어려워요.';

/** 복구 코드 상자 (복사 · 파일로 저장) — 같은 모양을 가입·재발급·재설정 완료에서 씀 */
function codeBox(code) {
  return `<div class="rc-code-box">
      <p class="rc-notice">${esc(CODE_NOTICE)}</p>
      <output class="rc-code" data-code aria-label="복구 코드">${esc(code)}</output>
      <div class="rc-code-actions"><button type="button" class="btn btn-small" data-copy>📋 복사하기</button><button type="button" class="btn btn-small" data-download>💾 파일로 저장</button></div>
    </div>`;
}
function wireCodeBox(root, code, nickname) {
  root.querySelector('[data-copy]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code); toast('복구 코드를 복사했어요'); } catch {
      const r = document.createRange(); r.selectNodeContents(root.querySelector('[data-code]'));
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('코드를 선택해 두었어요. 길게 눌러 복사해 주세요');
    }
  });
  root.querySelector('[data-download]').addEventListener('click', () => {
    const text = `하루 한 장 복구 코드\n\n닉네임: ${nickname || ''}\n복구 코드: ${code}\n발급: ${new Date().toLocaleString('ko-KR')}\n\n${CODE_NOTICE}\n로그인 화면의 '비밀번호를 잊으셨나요?'에서 닉네임과 이 코드로 새 비밀번호를 정할 수 있어요. 한 번 쓰면 새 코드로 바뀌어요.\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = 'haru-hanjang-recovery-code.txt'; // 한글 파일 이름은 일부 브라우저에서 'download'로 바뀌어 영문으로
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/** 새 복구 코드 보여 주기 (가입 직후·재발급·재설정 완료). 보관했다고 확인해야 닫힘 버튼이 켜짐 */
export function showRecoveryCode(code, { nickname = '', title = '나의 복구 코드', lead = '', doneLabel = '보관했어요', onDone } = {}) {
  const m = openModal({
    title, label: title, cls: 'recovery-modal rc-code-modal',
    html: `${lead ? `<p class="rc-lead">${lead}</p>` : ''}${codeBox(code)}
      <label class="rc-check"><input type="checkbox" data-kept> 복구 코드를 복사하거나 파일로 저장했어요</label>
      <div class="row"><button class="btn btn-primary" data-done disabled>${esc(doneLabel)}</button></div>`,
  });
  wireCodeBox(m.body, code, nickname);
  const done = m.$('[data-done]');
  m.$('[data-kept]').addEventListener('change', (e) => { done.disabled = !e.target.checked; });
  done.addEventListener('click', () => { m.close(); onDone?.(); });
  return m;
}

/** 로그인 창의 '비밀번호를 잊으셨나요?': 닉네임 → 복구 코드 → 본인 확인 → 새 비밀번호 → 완료 */
export function openForgot({ onBack, onDone, nickname = '' } = {}) {
  const m = openModal({ title: '비밀번호 재설정', label: '비밀번호 재설정', cls: 'recovery-modal', html: '' });
  const steps = ['닉네임', '복구 코드', '본인 확인', '새 비밀번호', '완료'];
  const stepper = (n) => `<ol class="rc-steps" aria-label="진행 단계">${steps.map((s, i) => `<li class="${i < n ? 'done' : i === n ? 'on' : ''}"${i === n ? ' aria-current="step"' : ''}><span>${i + 1}</span>${s}</li>`).join('')}</ol>`;
  const st = () => m.$('[data-status]');
  const err = (msg) => { st().textContent = msg; st().className = 'status err'; };
  const state = { nickname, ticket: null };

  function stepNick() {
    m.body.innerHTML = `${stepper(0)}<p class="muted rc-lead">계정을 만들 때 받은 <b>복구 코드</b>로 새 비밀번호를 정할 수 있어요. 먼저 닉네임을 입력해 주세요.</p>
      <form class="acct-form" autocomplete="on"><label>닉네임<input name="nickname" maxlength="24" autocomplete="username" required></label>
        <p class="status" data-status aria-live="polite"></p><button class="btn btn-primary" data-submit>다음</button></form>
      ${onBack ? '<p class="forgot-row"><button type="button" class="link-btn" data-back>← 로그인으로 돌아가기</button></p>' : ''}`;
    const f = m.$('form'); f.nickname.value = state.nickname; f.nickname.focus();
    m.$('[data-back]')?.addEventListener('click', () => { m.close(); onBack(); });
    f.addEventListener('submit', (e) => { e.preventDefault(); const v = f.nickname.value.trim(); if (!v) return err('닉네임을 입력해 주세요.'); state.nickname = v; stepCode(); });
  }
  function stepCode() {
    m.body.innerHTML = `${stepper(1)}<p class="muted rc-lead"><b>${esc(state.nickname)}</b> 계정의 복구 코드를 입력해 주세요. 하이픈(-)과 대소문자는 신경 쓰지 않아도 돼요.</p>
      <form class="acct-form" autocomplete="off"><label>복구 코드<input name="code" maxlength="40" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" required></label>
        <p class="status" data-status aria-live="polite"></p><button class="btn btn-primary" data-submit>본인 확인</button></form>
      <details class="rc-help"><summary>복구 코드를 잃어버렸어요</summary><p>다른 기기나 브라우저에 아직 로그인되어 있다면 거기서 홈 → 계정 설정 → <b>복구 코드 재발급</b>으로 새 코드를 받을 수 있어요. 닉네임만으로는 비밀번호를 바꿀 수 없어요(다른 사람이 내 계정을 가져가지 못하게).</p></details>
      <p class="forgot-row"><button type="button" class="link-btn" data-prev>← 닉네임 다시 입력</button></p>`;
    const f = m.$('form'); f.code.focus();
    f.code.addEventListener('input', () => { st().textContent = ''; st().className = 'status'; }); // 다시 입력하면 오류 문구 지움
    m.$('[data-prev]').addEventListener('click', stepNick);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = m.$('[data-submit]'); b.disabled = true; b.textContent = '확인하는 중…';
      try {
        const r = await api('/api/account/recover/verify', { method: 'POST', body: { nickname: state.nickname, code: f.code.value } });
        state.ticket = r.ticket; state.nickname = r.nickname; stepVerified();
      } catch (x) { err(x.message); b.disabled = false; b.textContent = '본인 확인'; }
    });
  }
  function stepVerified() {
    m.body.innerHTML = `${stepper(2)}<p class="rc-ok">✔ 본인 확인이 끝났어요</p><p class="muted rc-lead"><b>${esc(state.nickname)}</b> 계정이 맞아요. 10분 안에 새 비밀번호를 정해 주세요.</p>
      <div class="row"><button class="btn btn-primary" data-next>새 비밀번호 정하기</button></div>`;
    m.$('[data-next]').addEventListener('click', stepPassword); m.$('[data-next]').focus();
  }
  function stepPassword() {
    m.body.innerHTML = `${stepper(3)}<p class="muted rc-lead">바꾸면 모든 기기에서 로그아웃되고, 새 비밀번호로 다시 로그인해요. 다이어리·코인·친구·보관함은 그대로예요.</p>
      <form class="acct-form" autocomplete="on"><input type="text" name="username" autocomplete="username" value="${esc(state.nickname)}" hidden>
        <label>새 비밀번호 (8자 이상)<input name="password" type="password" maxlength="64" autocomplete="new-password" required></label>
        <label>새 비밀번호 확인<input name="passwordConfirm" type="password" maxlength="64" autocomplete="new-password" required></label>
        <p class="status" data-status aria-live="polite"></p><button class="btn btn-primary" data-submit>비밀번호 바꾸기</button></form>`;
    const f = m.$('form'); f.password.focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (f.password.value !== f.passwordConfirm.value) return err('비밀번호 확인이 일치하지 않아요.');
      const b = m.$('[data-submit]'); b.disabled = true;
      try {
        const r = await api('/api/account/recover/reset', { method: 'POST', body: { ticket: state.ticket, password: f.password.value, passwordConfirm: f.passwordConfirm.value } });
        stepDone(r);
      } catch (x) { err(x.message); b.disabled = false; if (x.data?.error === 'expired') setTimeout(stepCode, 1800); }
    });
  }
  function stepDone(r) {
    m.body.innerHTML = `${stepper(4)}<p class="rc-ok">✔ 비밀번호를 바꿨어요</p><p class="muted rc-lead">방금 쓴 복구 코드는 더 이상 쓸 수 없어서 <b>새 복구 코드</b>를 발급했어요. 이 코드는 지금 한 번만 보여요.</p>
      ${codeBox(r.recoveryCode)}
      <label class="rc-check"><input type="checkbox" data-kept> 새 복구 코드를 복사하거나 파일로 저장했어요</label>
      <div class="row"><button class="btn btn-primary" data-login disabled>새 비밀번호로 로그인</button></div>`;
    wireCodeBox(m.body, r.recoveryCode, r.nickname);
    m.$('[data-kept]').addEventListener('change', (e) => { m.$('[data-login]').disabled = !e.target.checked; });
    m.$('[data-login]').addEventListener('click', () => { m.close(); onDone?.(r.nickname); });
  }
  stepNick();
  return m;
}

/** 계정 설정의 '비밀번호 변경' */
export function openChangePassword() {
  const m = openModal({
    title: '비밀번호 변경', label: '비밀번호 변경', cls: 'recovery-modal',
    html: `<p class="muted rc-lead">지금 비밀번호를 확인한 뒤 새 비밀번호로 바꿔요. 이 브라우저는 로그인된 채로 두고, 다른 기기·브라우저의 로그인은 끝내요.</p>
      <form class="acct-form" autocomplete="on">
        <label>지금 비밀번호<input name="currentPassword" type="password" maxlength="64" autocomplete="current-password" required></label>
        <label>새 비밀번호 (8자 이상)<input name="password" type="password" maxlength="64" autocomplete="new-password" required></label>
        <label>새 비밀번호 확인<input name="passwordConfirm" type="password" maxlength="64" autocomplete="new-password" required></label>
        <p class="status" data-status aria-live="polite"></p><button class="btn btn-primary" data-submit>비밀번호 바꾸기</button></form>`,
  });
  const f = m.$('form'), s = m.$('[data-status]'); f.currentPassword.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (f.password.value !== f.passwordConfirm.value) { s.textContent = '비밀번호 확인이 일치하지 않아요.'; s.className = 'status err'; return; }
    const b = m.$('[data-submit]'); b.disabled = true;
    try {
      const r = await api('/api/account/password', { method: 'POST', body: { currentPassword: f.currentPassword.value, password: f.password.value, passwordConfirm: f.passwordConfirm.value } });
      m.close(); toast(r.endedSessions ? `비밀번호를 바꿨어요. 다른 곳의 로그인 ${r.endedSessions}개를 끝냈어요.` : '비밀번호를 바꿨어요.', 5000);
    } catch (x) { s.textContent = x.message; s.className = 'status err'; b.disabled = false; }
  });
  return m;
}

/** 계정 설정의 '복구 코드 발급·재발급': 지금 비밀번호 확인 → 새 코드 (이전 코드는 바로 무효) */
export async function openRecoveryCodeIssue(nickname) {
  let sec = null;
  try { sec = await api('/api/account/security'); } catch { /* */ }
  const has = !!sec?.hasRecoveryCode;
  const m = openModal({
    title: has ? '복구 코드 재발급' : '복구 코드 발급', label: '복구 코드', cls: 'recovery-modal',
    html: `<p class="muted rc-lead">${has ? `지금 복구 코드는 ${esc(new Date(sec.recoveryCodeAt).toLocaleDateString('ko-KR'))}에 발급됐어요. 새로 받으면 <b>이전 코드는 바로 쓸 수 없어요.</b>` : '아직 복구 코드가 없어요. 받아 두면 비밀번호를 잊었을 때 직접 새 비밀번호를 정할 수 있어요.'}</p>
      <form class="acct-form" autocomplete="on"><input type="text" name="username" autocomplete="username" value="${esc(nickname || '')}" hidden>
        <label>지금 비밀번호 (본인 확인)<input name="password" type="password" maxlength="64" autocomplete="current-password" required></label>
        <p class="status" data-status aria-live="polite"></p><button class="btn btn-primary" data-submit>${has ? '새 복구 코드 받기' : '복구 코드 받기'}</button></form>`,
  });
  const f = m.$('form'), s = m.$('[data-status]'); f.password.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = m.$('[data-submit]'); b.disabled = true;
    try {
      const r = await api('/api/account/recovery-code', { method: 'POST', body: { password: f.password.value } });
      m.close(); showRecoveryCode(r.recoveryCode, { nickname, title: '새 복구 코드', lead: has ? '이전 복구 코드는 이제 쓸 수 없어요.' : '' });
    } catch (x) { s.textContent = x.message; s.className = 'status err'; b.disabled = false; }
  });
  return m;
}
