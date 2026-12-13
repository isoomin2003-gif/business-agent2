// 관리자 페이지 화면 (숫자 집계와 회원 기본 정보만 표시)
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('ko-KR'));
const usd = (n) => (n == null ? '—' : `$${Number(n).toFixed(Number(n) < 1 ? 4 : 2)}`);
const kst = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso); if (Number.isNaN(+d)) return '—';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
};
const ago = (iso) => {
  if (!iso) return ''; const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`;
};
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3000); }

async function api(path, opts = {}) {
  const r = await fetch(`/api/manage${path}`, { method: opts.method || 'GET', headers: { 'X-Haru-Admin': '1', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (r.status === 404 && !j.message) { location.href = '/'; throw new Error('권한이 없어요'); } // 로그아웃·권한 해제
  if (!r.ok) throw new Error(j.message || `오류 ${r.status}`);
  return j;
}

const PLACE = { home: '처음 방문(입장 전)', room: '내 방·첫 화면', rooftop: '옥상', park: '공원', shop: '상점' };
async function loadOverview() {
  const o = await api('/overview');
  const c = (v, label, sub = '') => `<div class="card"><b>${fmt(v)}</b><span>${label}${sub ? ` · ${sub}` : ''}</span></div>`;
  $('#usage-cards').innerHTML = [
    c(o.users.members, '정식 회원'), c(o.users.guests, '게스트'), c(o.users.visitedToday, '오늘 방문한 사용자', `정식 ${fmt(o.users.membersToday)}`),
    c(o.online.total, '현재 접속자'), c(o.diaries, '누적 다이어리'), c(o.newspapers.published, '누적 주간 신문 발행'),
    c(o.users.newToday, '오늘 새로 온 사용자'), c(o.users.suspended, '이용 정지 계정'),
  ].join('');
  $('#places').innerHTML = `<thead><tr>${Object.keys(o.online.places).map((k) => `<th class="n">${PLACE[k] || esc(k)}</th>`).join('')}</tr></thead>
    <tbody><tr>${Object.values(o.online.places).map((n) => `<td class="n${n ? '' : ' zero'}">${fmt(n)}</td>`).join('')}</tr></tbody>`;
  $('#updated').textContent = `${kst(o.at)} 기준 · 한국 시간`;
}

const bar = (used, limit) => { if (!limit) return ''; const p = Math.min(100, (used / limit) * 100); return `<div class="bar${p >= 90 ? ' bad' : p >= 70 ? ' warn' : ''}"><i style="width:${p.toFixed(1)}%"></i></div>`; };
async function loadServices() {
  const s = await api('/services');
  const t = s.tavily, a = t.account || {};
  $('#tavily').innerHTML = `<h3>Tavily 웹 검색</h3>
    ${t.configured ? '' : '<p class="muted">키가 없거나 검색을 껐어요 (위키백과로만 찾음).</p>'}
    <dl><dt>${esc(t.month)} 서버가 보낸 검색</dt><dd>${fmt(t.used)} / ${fmt(t.limit)}</dd><dt>남은 한도</dt><dd>${fmt(t.remaining)}${t.exhausted ? ' <span class="tag off">소진 — 위키백과로 대체 중</span>' : ''}</dd></dl>
    ${bar(t.used, t.limit)}
    ${a.ok ? `<dl><dt>Tavily 계정 플랜</dt><dd>${esc(a.plan || '—')}</dd><dt>이 키 사용량</dt><dd>${fmt(a.keyUsage)}${a.keyLimit ? ` / ${fmt(a.keyLimit)}` : ''} 크레딧</dd><dt>계정 플랜 사용량</dt><dd>${fmt(a.planUsage)}${a.planLimit ? ` / ${fmt(a.planLimit)}` : ''} 크레딧</dd></dl>${a.planLimit ? bar(a.planUsage, a.planLimit) : ''}`
      : `<p class="note">Tavily 계정 사용량을 불러오지 못했어요 (${esc(a.reason || '키 없음')}).</p>`}
    ${t.history.length ? `<table class="grid" style="margin-top:10px"><thead><tr><th>달</th><th class="n">검색 수</th><th>상태</th></tr></thead><tbody>${t.history.map((h) => `<tr><td>${esc(h.month)}</td><td class="n">${fmt(h.calls)}</td><td>${h.exhausted ? '<span class="tag off">소진</span>' : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="note">한 달 한도는 무료 1,000 크레딧보다 조금 적게(WEB_SEARCH_MONTHLY_LIMIT) 잡아 자동 결제가 생기지 않아요.</p>`;
  const o = s.openrouter, k = o.key || {};
  $('#openrouter').innerHTML = `<h3>OpenRouter (AI)</h3>
    ${o.configured ? '' : '<p class="muted">키가 없어 AI 기능이 꺼져 있어요.</p>'}
    <dl><dt>모델</dt><dd>${esc(o.model)}</dd><dt>최근 30일 호출</dt><dd>${fmt(o.calls30d)}번</dd><dt>최근 30일 오류</dt><dd>${fmt(o.errors30d)}번</dd></dl>
    ${k.ok ? `<dl style="margin-top:8px"><dt>이번 달 비용</dt><dd>${usd(k.usageMonthly)}</dd><dt>이번 주 · 오늘</dt><dd>${usd(k.usageWeekly)} · ${usd(k.usageDaily)}</dd><dt>누적 비용</dt><dd>${usd(k.usage)}</dd>
      <dt>키 한도</dt><dd>${k.limit == null ? '없음' : `${usd(k.limit)} (남은 ${usd(k.limitRemaining)})`}</dd>${k.freeTier != null ? `<dt>무료 등급</dt><dd>${k.freeTier ? '예' : '아니오'}</dd>` : ''}</dl>${k.limit ? bar(k.usage, k.limit) : ''}
      <p class="note">비용은 OpenRouter가 알려 주는 이 키의 사용 금액(USD 크레딧)이에요.</p>`
      : `<p class="note">OpenRouter 사용량을 불러오지 못했어요 (${esc(k.reason || '키 없음')}).</p>`}`;
  const n = s.news;
  $('#news').innerHTML = `<h3>주간 신문</h3>
    <dl><dt>발행 (누적)</dt><dd>${fmt(n.published)}</dd><dt>보류 (누적)</dt><dd>${fmt(n.skipped)}</dd>
    <dt>최근 30일 발행 · 보류</dt><dd>${fmt(n.published30d)} · ${fmt(n.skipped30d)}</dd>
    <dt>최근 30일 실패(다시 시도)</dt><dd>${fmt(n.failed30d)}</dd>
    <dt>대표 이미지 있음</dt><dd>${fmt(n.withImage)}</dd><dt>대표 이미지 누락</dt><dd>${n.missingImage ? `<span class="tag off">${fmt(n.missingImage)}</span>` : '0'}</dd></dl>
    <p class="note">보류 = 근거가 부족하거나 관심사가 모호해 그 주를 건너뜀. 실패 = AI·검색 연결 문제로 만들지 못해 10분 뒤 다시 시도한 횟수. 이미지가 없는 호는 서버가 하루 간격으로 다시 찾아요(최대 3번).</p>`;
  const cell = (v) => `<td class="n${v ? '' : ' zero'}">${fmt(v)}</td>`;
  $('#daily').innerHTML = `<thead><tr><th>날짜</th><th class="n">AI 호출</th><th class="n">AI 오류</th><th class="n">웹 검색 오류</th><th class="n">이미지 검색 오류</th><th class="n">신문 실패</th></tr></thead>
    <tbody>${s.daily.slice().reverse().map((d) => `<tr><td>${esc(d.day)}</td>${cell(d.aiCalls)}${cell(d.ai)}${cell(d.web)}${cell(d.image)}${cell(d.news)}</tr>`).join('')}</tbody>`;
  const KIND = { openrouter: 'OpenRouter', websearch: '웹 검색', image: '이미지 검색', news: '신문 만들기' };
  $('#errors').innerHTML = s.errors.length ? `<thead><tr><th>서비스</th><th>코드</th><th class="n">횟수</th><th>마지막</th></tr></thead>
    <tbody>${s.errors.map((e) => `<tr><td>${KIND[e.kind] || esc(e.kind)}</td><td><code>${esc(e.code)}</code></td><td class="n">${fmt(e.n)}</td><td>${kst(e.last)} <span class="muted">${ago(e.last)}</span></td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td class="muted">최근 30일 동안 기록된 오류가 없어요.</td></tr></tbody>';
}

async function loadUsers(q = '') {
  const r = await api(`/users?q=${encodeURIComponent(q)}`);
  $('#result-info').textContent = q ? `“${r.q}” 검색 결과 ${fmt(r.total)}명${r.total > 50 ? ' (최근 접속순 50명까지 표시)' : ''}` : `전체 ${fmt(r.total)}명 중 최근 접속순 50명`;
  $('#users').innerHTML = r.users.length ? `<thead><tr><th>닉네임</th><th>종류</th><th>가입일</th><th>최근 접속</th><th>상태</th><th></th></tr></thead><tbody>${r.users.map((u) => `<tr>
      <td>${esc(u.nickname)}</td>
      <td>${u.registered ? '<span class="tag member">정식</span>' : '<span class="tag">게스트</span>'}${u.admin ? ' <span class="tag admin">관리자</span>' : ''}</td>
      <td>${kst(u.registeredAt || u.createdAt)}${u.registeredAt ? `<br><span class="muted">처음 방문 ${kst(u.createdAt)}</span>` : ''}</td>
      <td>${kst(u.lastSeenAt)}<br><span class="muted">${ago(u.lastSeenAt)}</span></td>
      <td>${u.suspendedAt ? `<span class="tag off">정지됨</span><br><span class="muted">${kst(u.suspendedAt)}</span>` : '이용 중'}</td>
      <td>${u.admin ? '' : u.suspendedAt ? `<button type="button" data-un="${esc(u.id)}" data-nick="${esc(u.nickname)}">정지 해제</button>` : `<button type="button" class="danger" data-sus="${esc(u.id)}" data-nick="${esc(u.nickname)}">이용 정지</button>`}</td>
    </tr>`).join('')}</tbody>` : '<tbody><tr><td class="muted">찾는 회원이 없어요.</td></tr></tbody>';
}

$('#users').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-sus], button[data-un]'); if (!b) return;
  const on = !!b.dataset.sus, id = b.dataset.sus || b.dataset.un;
  if (!confirm(on ? `‘${b.dataset.nick}’ 님의 이용을 정지할까요?\n바로 접속이 끊기고, 해제할 때까지 로그인할 수 없어요. 기록은 지워지지 않아요.` : `‘${b.dataset.nick}’ 님의 이용 정지를 해제할까요?`)) return;
  b.disabled = true;
  try { await api(`/users/${encodeURIComponent(id)}/${on ? 'suspend' : 'unsuspend'}`, { method: 'POST', body: {} }); toast(on ? '이용을 정지했어요' : '정지를 해제했어요'); await loadUsers($('#q').value.trim()); loadOverview().catch(() => {}); }
  catch (err) { b.disabled = false; toast(err.message); }
});
$('#search').addEventListener('submit', (e) => { e.preventDefault(); loadUsers($('#q').value.trim()).catch((err) => toast(err.message)); });

async function all() {
  const b = $('#refresh'); b.disabled = true;
  await Promise.all([loadOverview(), loadServices(), loadUsers($('#q').value.trim()), loadNoticesAdmin()]).catch((err) => toast(err.message));
  b.disabled = false;
}
$('#refresh').addEventListener('click', all);
all();
setInterval(() => { if (!document.hidden) loadOverview().catch(() => {}); }, 30_000); // 접속자 수는 30초마다

// ── 공지사항 ──
let notices = [], editing = null;
const nt = { title: $('#nt-title'), body: $('#nt-body'), imp: $('#nt-important'), pin: $('#nt-pinned') };
const counts = () => { $('#nt-title-n').textContent = `${nt.title.value.length}/60`; $('#nt-body-n').textContent = `${nt.body.value.length}/2000`; };
nt.title.addEventListener('input', counts); nt.body.addEventListener('input', counts);
function resetForm() {
  editing = null; $('#nt-form').reset(); $('#nt-form').classList.remove('editing');
  $('#nt-form-title').textContent = '새 공지 쓰기'; $('#nt-cancel').hidden = true; counts();
}
async function loadNoticesAdmin() {
  notices = (await api('/notices')).notices;
  $('#nt-list').innerHTML = notices.length ? `<thead><tr><th>제목·내용</th><th>상태</th><th>게시일</th><th class="n">읽은 계정</th><th></th></tr></thead><tbody>${notices.map((n) => `<tr>
      <td class="t">${n.pinned ? '<span class="tag">고정</span> ' : ''}${n.important ? '<span class="tag off">중요</span> ' : ''}<b>${esc(n.title)}</b><small>${esc(n.body)}</small></td>
      <td>${n.published ? '<span class="tag member">게시 중</span>' : '<span class="tag">임시 저장</span>'}</td>
      <td>${n.publishedAt ? kst(n.publishedAt) : '—'}${n.updatedAt !== n.createdAt ? `<br><span class="muted">고침 ${kst(n.updatedAt)}</span>` : ''}</td>
      <td class="n">${fmt(n.reads)}</td>
      <td><div class="acts"><button type="button" data-edit="${esc(n.id)}">고치기</button>${n.published ? `<button type="button" data-hide="${esc(n.id)}">내리기</button>` : `<button type="button" data-show="${esc(n.id)}">게시</button>`}<button type="button" class="danger" data-del="${esc(n.id)}">삭제</button></div></td>
    </tr>`).join('')}</tbody>` : '<tbody><tr><td class="muted">아직 쓴 공지가 없어요.</td></tr></tbody>';
}
const payload = (n, published) => ({ title: n.title, body: n.body, important: n.important, pinned: n.pinned, published });
$('#nt-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const publish = e.submitter?.dataset.publish === '1';
  const body = { title: nt.title.value, body: nt.body.value, important: nt.imp.checked, pinned: nt.pin.checked, published: publish };
  if (!body.title.trim() || !body.body.trim()) return toast('제목과 내용을 적어 주세요.');
  if (publish && !confirm(editing ? '고친 내용으로 게시할까요? 모든 사용자에게 보여요.' : '이 공지를 게시할까요? 모든 사용자에게 바로 보여요.')) return;
  const btns = $('#nt-form').querySelectorAll('button'); btns.forEach((b) => { b.disabled = true; });
  try {
    await api(editing ? `/notices/${encodeURIComponent(editing)}` : '/notices', { method: editing ? 'PUT' : 'POST', body });
    toast(publish ? '공지를 게시했어요' : '임시 저장했어요 (사용자에게는 안 보여요)');
    resetForm(); await loadNoticesAdmin();
  } catch (err) { toast(err.message); } finally { btns.forEach((b) => { b.disabled = false; }); }
});
$('#nt-cancel').addEventListener('click', resetForm);
$('#nt-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.edit || b.dataset.hide || b.dataset.show || b.dataset.del;
  const n = notices.find((x) => x.id === id); if (!n) return;
  if (b.dataset.edit) {
    editing = id; nt.title.value = n.title; nt.body.value = n.body; nt.imp.checked = n.important; nt.pin.checked = n.pinned; counts();
    $('#nt-form').classList.add('editing'); $('#nt-form-title').textContent = '공지 고치기'; $('#nt-cancel').hidden = false;
    $('#nt-form').scrollIntoView({ behavior: 'smooth', block: 'start' }); nt.title.focus({ preventScroll: true });
    return;
  }
  try {
    if (b.dataset.del) {
      if (!confirm(`‘${n.title}’ 공지를 삭제할까요? 되돌릴 수 없어요.`)) return;
      await api(`/notices/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('삭제했어요');
      if (editing === id) resetForm();
    } else {
      const show = !!b.dataset.show;
      if (!confirm(show ? `‘${n.title}’ 공지를 게시할까요?` : `‘${n.title}’ 공지를 내릴까요? 사용자에게 더 이상 보이지 않아요(지우지는 않아요).`)) return;
      await api(`/notices/${encodeURIComponent(id)}`, { method: 'PUT', body: payload(n, show) }); toast(show ? '게시했어요' : '내렸어요');
    }
    await loadNoticesAdmin();
  } catch (err) { toast(err.message); }
});
counts();
