// 다이어리 사진·영상 표시: 원본 비율 그대로 전체가 보이게 (자르지 않음) + 누르면 크게 보기
// 다이어리 쓰기 미리보기, 저장 후 보기, 책장에서 여는 월별 책 모두 이 함수를 씀
import { esc } from '../api.js';

/** 사진(img) 또는 영상(video) 마크업. 감싸는 .video-box에 has-media 클래스를 붙여 쓰세요 */
export function mediaHtml({ url, type, alt = '오늘의 사진', poster = '' }) {
  const zoom = `<button type="button" class="media-zoom" data-zoom aria-label="${type === 'photo' ? '사진' : '영상'} 크게 보기" title="크게 보기">⤢</button>`;
  return type === 'photo'
    ? `<img src="${esc(url)}" alt="${esc(alt)}" data-zoomable tabindex="0" decoding="async">${zoom}`
    : `<video src="${esc(url)}#t=0.1" ${poster ? `poster="${esc(poster)}"` : ''} controls playsinline preload="metadata"></video>${zoom}`;
}

/** box 안의 사진을 누르거나(⤢ 버튼 포함) Enter를 누르면 화면 가득 원본 비율로 */
export function bindMediaZoom(box) {
  if (box.dataset.zoomBound) return;
  box.dataset.zoomBound = '1';
  const open = () => {
    const img = box.querySelector('img'), video = box.querySelector('video');
    if (img) openLightbox({ type: 'photo', src: img.currentSrc || img.src, alt: img.alt });
    else if (video) { const t = video.currentTime || 0; video.pause(); openLightbox({ type: 'video', src: video.currentSrc || video.src, time: t, poster: video.poster }); }
  };
  box.addEventListener('click', (e) => { if (e.target.closest('[data-zoom], [data-zoomable]')) open(); });
  box.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-zoomable]')) { e.preventDefault(); open(); } });
}

function openLightbox({ type, src, alt = '', time = 0, poster = '' }) {
  const back = document.activeElement;
  const lb = document.createElement('div');
  lb.className = 'media-lightbox';
  lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', type === 'photo' ? '사진 크게 보기' : '영상 크게 보기');
  lb.innerHTML = `<button type="button" class="media-lb-close" aria-label="닫기">×</button>
    ${type === 'photo' ? `<img src="${esc(src)}" alt="${esc(alt)}">`
      : `<video src="${esc(src)}" ${poster ? `poster="${esc(poster)}"` : ''} controls playsinline autoplay></video>`}`;
  const close = () => { window.removeEventListener('keydown', onKey, true); lb.querySelector('video')?.pause(); lb.remove(); back?.focus?.({ preventScroll: true }); };
  // Esc는 아래 창(다이어리·책)까지 닫지 않고 확대 보기만 닫음
  const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); } };
  window.addEventListener('keydown', onKey, true);
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target.closest('.media-lb-close') || (type === 'photo' && e.target.tagName === 'IMG')) close(); });
  if (type === 'video') { const v = lb.querySelector('video'); v.addEventListener('loadedmetadata', () => { if (time) v.currentTime = time; }, { once: true }); }
  document.body.append(lb);
  lb.querySelector('.media-lb-close').focus({ preventScroll: true });
}
