// 예시 영상(public/media/samples/*.mp4)은 저장소에 커밋하지 않으므로, 없으면 tools/make_sample_videos.py로 만듦
//  - npm test 전: 없으면 만들고, 만들 수 없으면 안내 후 실패 (영상 관련 테스트가 이 파일을 씀)
//  - npm start/dev 전(--optional): 만들 수 없으면 안내만 하고 서버는 그대로 실행 (예시 일기의 영상만 재생되지 않음)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public', 'media', 'samples');
const FILES = ['sample-sunset.mp4', 'sample-rain.mp4', 'sample-fireworks.mp4'];
const optional = process.argv.includes('--optional');
const missing = () => FILES.filter((f) => !fs.existsSync(path.join(DIR, f)) || fs.statSync(path.join(DIR, f)).size === 0);

if (missing().length) {
  console.log(`[samples] 예시 영상 만드는 중: ${missing().join(', ')}`);
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const r = spawnSync(py, [path.join(ROOT, 'tools', 'make_sample_videos.py'), '--skip-posters'], { stdio: 'inherit' });
  if (r.error || r.status !== 0 || missing().length) {
    const msg = '[samples] 예시 영상을 만들지 못했어요. Python 3, Pillow(pip install Pillow), ffmpeg가 설치되어 있는지 확인한 뒤 `npm run samples`를 실행해 주세요. (SETUP.md 참고)';
    if (optional) { console.warn(`${msg}\n[samples] 서버는 그대로 시작합니다. 예시 일기의 영상만 재생되지 않아요.`); process.exit(0); }
    console.error(msg); process.exit(1);
  }
}
