// 책상: 오늘의 다이어리 쓰기/수정 — 내가 고른 사진 또는 영상 하나 + 한 문장 (샘플 영상 없음: 새 페이지의 첨부 칸은 비어 있음)
import { api, uploadVideo, localToday, koDate, store, esc } from '../api.js';
import { mediaHtml, bindMediaZoom } from './media.js';
import { openModal, toast } from './modal.js';

const MAX = 100;
// 모달을 닫았다 열어도 작성 중인 내용이 유지되도록 모듈 범위에 보관
const draft = { date: null, sentence: '', videoId: null, videoUrl: null, mediaType: null, saved: null };

/** 책에서 오늘 페이지를 지웠을 때, 다이어리 창이 지워진 페이지를 '수정'하려 하지 않도록 초기화 */
export function forgetEntry(entryId) {
  if (draft.saved?.id !== entryId) return;
  if (draft.videoId === draft.saved.videoId) { draft.videoId = null; draft.videoUrl = null; draft.mediaType = null; }
  if (draft.sentence === draft.saved.sentence) draft.sentence = '';
  draft.saved = null;
}

export async function openDiary({ onViewInShelf, onSaved, onReward } = {}) {
  const today = localToday();
  if (draft.date !== today) Object.assign(draft, { date: today, sentence: store.get(`draft:${today}`, ''), videoId: null, videoUrl: null, mediaType: null, saved: null });
  const touch = matchMedia('(pointer: coarse)').matches;
  const m = openModal({
    title: '오늘의 한 장', paper: true, label: '다이어리 쓰기', cls: 'diary-modal',
    html: `
      <div class="stack diary-form">
        <div class="diary-date">${koDate(today)}</div>
        <div class="video-box" id="d-video"><span>오늘 가장 기억에 남는 순간의 사진이나 영상을 골라 주세요</span></div>
        <div class="progress" id="d-prog" style="visibility:hidden"><i></i></div>
        <!-- 버튼 글자·개수가 바뀌지 않아 마우스를 올리거나 누르거나 파일을 고른 뒤에도 자리가 그대로 -->
        ${touch ? `
        <!-- 휴대폰: 카메라(사진 촬영·동영상 촬영 중 고르기) · 사진(기본 사진·동영상 선택창, 갤러리의 사진과 영상을 한 화면에서) -->
        <div class="d-attach">
          <button type="button" class="btn btn-small" id="d-cam-btn" data-pick aria-haspopup="menu" aria-expanded="false" aria-controls="d-cam-menu">📷 카메라</button>
          <label class="btn btn-small" for="d-gallery" data-pick>🖼 사진</label>
          <input id="d-gallery" type="file" accept="image/*,video/*" hidden>
          <button class="btn btn-small" id="d-clear" disabled>✕ 지우기</button>
          <div class="cam-menu" id="d-cam-menu" role="menu" hidden>
            <label class="btn btn-small" for="d-cam-photo" role="menuitem" data-pick>📸 사진 촬영</label>
            <input id="d-cam-photo" type="file" accept="image/*" capture="environment" hidden>
            <label class="btn btn-small" for="d-cam-video" role="menuitem" data-pick>🎥 동영상 촬영</label>
            <input id="d-cam-video" type="file" accept="video/*" capture="environment" hidden>
          </div>
        </div>` : `
        <!-- PC: 사진 · 동영상 (버튼 글자·자리가 바뀌지 않아 마우스를 올리거나 누르거나 파일을 고른 뒤에도 그대로) -->
        <div class="d-attach">
          <label class="btn btn-small" for="d-photo" data-pick>🖼 사진</label>
          <input id="d-photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
          <label class="btn btn-small" for="d-file" data-pick>🎬 동영상</label>
          <input id="d-file" type="file" accept="video/*" hidden>
          <button class="btn btn-small" id="d-clear" disabled>✕ 지우기</button>
        </div>`}
        <label for="d-text"><b>오늘의 한 문장</b> <span class="muted" id="d-count"></span></label>
        <textarea id="d-text" rows="2" maxlength="${MAX}" placeholder="예) 퇴근길 버스에서 본 노을이 오늘 제일 예뻤다."></textarea>
        <div id="d-first" class="notice" hidden>
          <b>게스트 기록 안내</b><br>
          이 기록은 <b>지금 이 브라우저</b>의 게스트 세션에 저장돼요. 같은 브라우저에서 쿠키를 지우지 않으면(최대 180일) 다시 열 수 있어요.
          시크릿 창을 닫거나, 쿠키를 지우거나, 다른 기기·브라우저로 접속하면 다시 열 수 없어요.
        </div>
        <div class="row">
          <button class="btn btn-primary" id="d-confirm" hidden>알겠어요, 저장할게요</button>
          <button class="btn btn-primary" id="d-save">저장하기</button>
          <button class="btn" id="d-view" hidden>📚 책장에서 보기</button>
        </div>
        <p class="status" id="d-status" role="status"></p>
      </div>`,
  });
  const $ = m.$;
  const text = $('#d-text'), status = $('#d-status'), count = $('#d-count');
  const setStatus = (msg, kind = '') => { status.textContent = msg; status.className = `status ${kind}`; };
  // 미리보기: 사진은 이미지, 영상은 기존처럼 재생 가능한 영상. 첨부가 있으면 '지우기'와 '바꾸기'
  const showVideo = (url, type = draft.mediaType) => {
    const box = $('#d-video');
    box.innerHTML = !url ? '<span>오늘 가장 기억에 남는 순간의 사진이나 영상을 골라 주세요</span>'
      : mediaHtml({ url, type, alt: '오늘의 사진 미리보기' });
    box.classList.toggle('has-media', !!url); // 사진·영상이 있으면 원본 비율대로 칸 높이가 바뀜
    bindMediaZoom(box);
    $('#d-clear').disabled = !url; // 숨기지 않고 비활성화만 (버튼 줄이 움직이지 않게)
  };
  /** 저장 전 첨부를 바꾸거나 지울 때, 아직 어느 일기에도 쓰이지 않은 이전 파일은 서버에서 지움 */
  const dropUnsaved = (id) => { if (id && id !== draft.saved?.videoId) api(`/api/videos/${id}`, { method: 'DELETE' }).catch(() => {}); };
  const setMedia = (r) => { const prev = draft.videoId; draft.videoId = r.videoId; draft.videoUrl = r.url; draft.mediaType = r.mediaType || 'video'; showVideo(r.url); if (prev !== r.videoId) dropUnsaved(prev); };
  const updateCount = () => { count.textContent = `${[...text.value].length}/${MAX}`; };

  text.value = draft.sentence; updateCount();
  if (draft.videoUrl) showVideo(draft.videoUrl);
  // 오늘 이미 쓴 페이지는 아래(버튼 연결 뒤)에서 불러옵니다. 느린 연결에서도 버튼이 바로 동작하도록.

  text.addEventListener('input', () => { draft.sentence = text.value; store.set(`draft:${today}`, text.value); updateCount(); });
  // 휴대폰에서 키보드가 올라오면 입력란이 가려지지 않게, 저장 버튼까지 보이도록 창 안에서 스크롤
  text.addEventListener('focus', () => setTimeout(() => $('#d-save').scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 350));

  async function handleFile(input) {
    let file = input.files?.[0];
    input.value = '';
    if (!file) return; // 선택·촬영 취소: 작성 중인 문장과 이미 고른 첨부는 그대로
    // 일부 휴대폰 갤러리는 파일 종류를 비워서 줌 → 확장자로 채움
    if (!file.type) {
      const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
      const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp' }[ext];
      if (type) file = new File([file], file.name, { type, lastModified: file.lastModified });
    }
    const isPhoto = file.type.startsWith('image/');
    if (!isPhoto && !file.type.startsWith('video/')) return setStatus('사진이나 영상 파일만 고를 수 있어요.', 'err');
    if (/heic|heif/i.test(file.type)) return setStatus('HEIC 사진은 아직 열 수 없어요. JPG나 PNG로 골라 주세요.', 'err');
    const prog = $('#d-prog');
    prog.style.visibility = 'visible'; prog.firstElementChild.style.width = '0%';
    setStatus(isPhoto ? '사진을 올리는 중이에요…' : '영상을 올리는 중이에요…');
    try {
      const r = await uploadVideo(file, (p) => { prog.firstElementChild.style.width = `${Math.round(p * 100)}%`; });
      setMedia(r);
      setStatus(`${r.mediaType === 'photo' ? '사진' : '영상'}을 골랐어요. 한 문장을 적고 저장해 주세요.`, 'ok');
    } catch (e) {
      setStatus(`${e.message} 작성 중인 문장은 그대로 남아 있어요.`, 'err');
    } finally { prog.style.visibility = 'hidden'; }
  }
  // 파일 선택 창을 열었다 닫아도(고르기·취소) 작성하던 위치 그대로: 누르기 직전 스크롤을 기억했다가 되돌림
  let keep = null;
  const remember = () => { keep = { modal: m.el.scrollTop, page: window.scrollY }; };
  const restore = () => { if (!m.el.isConnected) { window.removeEventListener('focus', restore); return; } if (!keep) return; const k = keep; requestAnimationFrame(() => { m.el.scrollTop = k.modal; window.scrollTo(window.scrollX, k.page); }); };
  m.$$('[data-pick]').forEach((l) => { l.addEventListener('pointerdown', remember); l.addEventListener('keydown', remember); });
  // 카메라: 사진 촬영 / 동영상 촬영 중 고르는 작은 메뉴 (창 위에 떠서 다른 칸을 밀지 않음)
  const camBtn = $('#d-cam-btn'), camMenu = $('#d-cam-menu');
  const camOpen = (on) => { if (!camMenu) return; camMenu.hidden = !on; camBtn.setAttribute('aria-expanded', String(on)); };
  camBtn?.addEventListener('click', (e) => { e.stopPropagation(); camOpen(camMenu.hidden); });
  camMenu?.querySelectorAll('label').forEach((l) => l.addEventListener('click', () => setTimeout(() => camOpen(false), 0)));
  m.el.addEventListener('click', (e) => { if (camMenu && !camMenu.hidden && !camMenu.contains(e.target) && e.target !== camBtn) camOpen(false); });
  for (const id of ['#d-photo', '#d-file', '#d-gallery', '#d-cam-photo', '#d-cam-video']) {
    const input = $(id); if (!input) continue;
    input.addEventListener('change', (e) => { restore(); handleFile(e.target); });
    input.addEventListener('cancel', restore); // 선택 취소
  }
  window.addEventListener('focus', restore); // 창이 닫힌 뒤 처음 불릴 때 스스로 해제

  $('#d-clear').addEventListener('click', () => {
    dropUnsaved(draft.videoId);
    Object.assign(draft, { videoId: null, videoUrl: null, mediaType: null });
    showVideo(null);
    setStatus(draft.saved ? '첨부를 지웠어요. 다른 사진이나 영상을 골라 주세요. (저장된 페이지는 다시 저장할 때 바뀌어요)' : '첨부를 지웠어요. 작성 중인 문장은 그대로예요.');
  });

  // 저장 방식: 서버가 확인한 계정 상태로 정함 (정식 계정 = 바로 저장, 게스트 = 처음 한 번 안내 확인)
  let saveInfo = null;
  const loadSaveInfo = async () => { if (!saveInfo) saveInfo = (await api(`/api/diary/day/${today}`)).save; return saveInfo; };
  const showNotice = (on) => {
    $('#d-first').hidden = !on; $('#d-confirm').hidden = !on; $('#d-save').hidden = on;
    if (on) $('#d-first').scrollIntoView({ block: 'nearest' });
  };
  async function save(ack = false) {
    const sentence = text.value.trim();
    if (!draft.videoId) return setStatus('사진이나 영상을 먼저 골라 주세요.', 'err');
    if (!sentence) { text.focus(); return setStatus('오늘의 한 문장을 적어 주세요.', 'err'); }
    $('#d-save').disabled = true; $('#d-confirm').disabled = true;
    setStatus('저장하는 중…');
    try {
      const r = await api(`/api/diary/day/${today}`, { method: 'PUT', body: { sentence, videoId: draft.videoId, ...(ack ? { acknowledgeGuestNotice: true } : {}) } });
      draft.saved = r.entry; draft.sentence = r.entry.sentence;
      if (r.save) saveInfo = r.save;
      showNotice(false); // 안내를 확인하고 저장했으면 이제부터 일반 저장 버튼만
      store.del(`draft:${today}`);
      setStatus(r.created ? '책장에 오늘의 한 장을 꽂았어요!' : '오늘의 페이지를 고쳐 저장했어요.', 'ok');
      $('#d-view').hidden = false; $('#d-save').textContent = '수정 저장하기';
      toast('저장 완료 — 책장에서 다시 볼 수 있어요 📚');
      if (r.created) onSaved?.(r.entry); // 새 기록이면 방 책장에 책등 하나가 색을 입음
      if (r.coins != null) onReward?.(r.reward, r.coins); // 그날 처음 저장했을 때만 보상 (수정은 reward 없음)
    } catch (e) {
      if (e.data?.error === 'guest_notice') { saveInfo = e.data.save; setStatus(''); showNotice(true); return; }
      setStatus(`${e.message} 작성 중인 문장은 그대로 남아 있어요.`, 'err');
    } finally { $('#d-save').disabled = false; $('#d-confirm').disabled = false; }
  }
  $('#d-save').addEventListener('click', async () => {
    if (!draft.videoId) return setStatus('사진이나 영상을 먼저 골라 주세요.', 'err');
    if (!text.value.trim()) { text.focus(); return setStatus('오늘의 한 문장을 적어 주세요.', 'err'); }
    try { await loadSaveInfo(); } catch { /* 저장 요청에서 다시 확인 */ }
    if (saveInfo?.guestNoticeNeeded) return showNotice(true); // 게스트의 첫 저장: 안내 + '알겠어요, 저장할게요'만
    save();
  });
  $('#d-confirm').addEventListener('click', () => save(true));
  $('#d-view').addEventListener('click', () => { const e = draft.saved; m.close(); onViewInShelf?.(e.date.slice(0, 7), e.id); });

  // 오늘 이미 쓴 페이지가 있으면 불러와 수정할 수 있게 (그 사이 사용자가 고른 영상·문장은 덮어쓰지 않음)
  try {
    const { entry, save: info } = await api(`/api/diary/day/${today}`);
    saveInfo = info || null;
    if (entry) {
      if (!draft.saved || draft.saved.updatedAt <= entry.updatedAt) draft.saved = entry;
      if (!draft.videoId) { draft.videoId = entry.videoId; draft.videoUrl = entry.videoUrl; draft.mediaType = entry.mediaType; showVideo(entry.videoUrl); }
      if (!text.value.trim()) { text.value = entry.sentence; draft.sentence = entry.sentence; updateCount(); }
      $('#d-view').hidden = false;
      if (!status.textContent) setStatus('오늘 이미 남긴 페이지예요. 사진·영상이나 문장을 바꿔 다시 저장할 수 있어요.');
      $('#d-save').textContent = '수정 저장하기';
    }
  } catch (e) { if (!status.textContent) setStatus(e.message, 'err'); }
  return m;
}
