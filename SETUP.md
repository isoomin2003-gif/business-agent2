# 하루 한 장 - 개발 환경 설정 및 배포 방법
### 환경변수 (`.env.example` 기준)
| 이름 | 용도 | 설정 위치 |
|---|---|---|
| `PORT` | 서버 포트 (기본 3000) | 로컬 `.env` / 배포 플랫폼이 자동 지정 |
| `DATA_DIR` | SQLite DB와 업로드 영상 폴더. 배포 시 **영구 볼륨 경로**(`/data`) | `.env` / fly.toml·render.yaml에 지정됨 |
| `PUBLIC_URL` | 배포 주소. OpenRouter `HTTP-Referer` 헤더와 **메일 속 링크 주소**에 씀(예: `https://haru-hanjang.onrender.com`) | 배포 플랫폼 환경변수 |
| `MAX_VIDEO_MB` | 업로드 영상 최대 크기 (기본 80, Supabase 무료 플랜은 50) | `.env` / render.yaml에 50으로 지정 |
| `DATABASE_URL` | Supabase **Session pooler** 연결 주소(비밀번호 포함). 있으면 PostgreSQL에 저장 | Render Environment (**비밀**) |
| `SUPABASE_URL` | Supabase Project URL. 있으면 영상을 Storage에 저장 | Render Environment |
| `SUPABASE_SECRET_KEY` | Supabase Secret key(또는 service_role). **서버에서만** 사용 | Render Environment (**비밀**) |
| `SUPABASE_BUCKET` | 영상 버킷 이름 (기본 `diary-videos`, 없으면 비공개로 자동 생성) | 보통 그대로 둠 |
| `OPENROUTER_API_KEY` | 기억 찾기·쓰기 전 대화·주간신문·작곡용 키. **서버에서만 사용** (없으면 대화 없이 바로 다이어리, 신문은 발행 보류) | `.env` / 플랫폼의 **비밀(secret)** 값 |
| `OPENROUTER_MODEL` | 사용할 모델 ID | `.env` / 플랫폼 |
| `DISCOVER_LICENSES` | ‘새 노래 추천받기’에 쓰는 라이선스. 기본 `cc0,pdm`(저작권 조건 없는 곡만), `cc0,pdm,by,by-sa` 로 넓히면 저작자 표시가 필요한 곡까지 | `.env` / 플랫폼 (선택) |
| `OPENROUTER_BASE_URL`, `OPENROUTER_TIMEOUT_MS` | 보통 그대로 둠(테스트용 모의 서버 연결 시에만 변경) | `.env` |
| `WIKI_API_KO`, `WIKI_API_EN` | 주간신문 자료 검색 주소. 기본값은 한국어·영어 위키백과 API(키·비용 없음). 보통 비워 둠 | `.env` / 플랫폼 (선택) |
| `TAVILY_API_KEY` | 주간신문 웹 검색용 [Tavily](https://app.tavily.com) API 키(`tvly-`로 시작). **서버에서만 사용**. 없으면 위키백과 검색으로 동작 | 플랫폼의 **비밀** 값 |
| `WEB_SEARCH_PROVIDER` | 웹 검색 서비스 (`tavily` 기본, `none`이면 위키백과만) | 플랫폼 (선택) |
| `WEB_SEARCH_MONTHLY_LIMIT` | 한 달에 보낼 웹 검색 최대 수 (기본 900 — Tavily 무료 1,000 크레딧보다 조금 적게). 넘으면 그달은 위키백과로 대체 | 플랫폼 (선택) |
| `NEWS_MAX_WEB_SEARCHES` | 신문 한 호당 웹 검색 최대 수 (기본·최대 5, 재검색 포함) | 보통 그대로 둠 |
| `ALLOW_TEST_CLOCK` | `1`이면 테스트용 시계 조작 API를 켬. **배포에서는 넣지 말 것** | 테스트 전용 |
| `ADMIN_USER_IDS` | 관리자 페이지(`/admin`)를 쓸 수 있는 **정식 계정의 고유 ID**(쉼표로 여러 개). 비우면 관리자 페이지 없음 | 플랫폼 |
| `ADMIN_KEY` | 발표 시연 도구(`/demo`) 비밀 키. 비우면 시연 기능 꺼짐 | 플랫폼의 **비밀** 값 |
| `STAR_MIN_SEC`, `STAR_MAX_SEC` | 별똥별 자동 발생 간격(초, 장소별 무작위) | `.env` / 플랫폼 |
| `KASI_SERVICE_KEY` | 낮과 밤에 쓰는 한국천문연구원 ‘출몰시각 정보’ 키([공공데이터포털](https://www.data.go.kr)에서 활용 신청 → 일반 인증키, 인코딩·디코딩 어느 쪽이든 됨). 없으면 서울 좌표 계산값으로 동작 | 플랫폼의 **비밀** 값 |

`.env` 파일, API 키, 시연 키, DB·업로드 영상(`data/`)은 `.gitignore` 로 커밋되지 않습니다.

### 예시 영상 (저장소에 포함하지 않음)
책장의 ‘예시 일기로 체험’에서 재생하는 예시 영상 3개(`public/media/samples/sample-sunset.mp4`, `sample-rain.mp4`, `sample-fireworks.mp4`)는 **저장소에 커밋하지 않고**, 프로젝트에서 직접 만든 생성 스크립트 `tools/make_sample_videos.py` 로 만듭니다. 표지 그림(`*.jpg`)은 저장소에 그대로 있습니다. `.gitignore` 에 영상 확장자(`*.mp4`, `*.mov`, `*.webm` 등)를 넣어 영상 파일이 커밋되지 않게 했습니다.

- **배포(Render·Fly.io)**: `Dockerfile` 의 첫 단계(`ubuntu:24.04` + python3 + Pillow(`python3-pil`) + ffmpeg)에서 영상을 만들고, 최종 이미지에는 만든 mp4만 복사합니다. 따로 할 일은 없습니다.
- **로컬 실행·테스트**에 필요한 프로그램: **Python 3**, **Pillow**, **ffmpeg** (Node.js 22.13 이상은 기존과 같음)
  - macOS: `brew install python ffmpeg` → `pip3 install Pillow`
  - Ubuntu/Debian: `sudo apt install python3 python3-pip ffmpeg` → `pip3 install Pillow`
  - Windows: Python(python.org)과 ffmpeg(`winget install Gyan.FFmpeg`) 설치 → `pip install Pillow`
- **로컬 실행 순서**

```bash
npm install
```
```bash
npm run samples
```
```bash
npm start
```

  - `npm run samples` 는 예시 영상 3개만 만듭니다(몇 초). 생략해도 `npm start`·`npm run dev` 전에 영상이 없으면 자동으로 만들고, 만들 수 없으면 안내만 띄운 채 서버는 그대로 켜집니다(예시 일기의 영상만 재생되지 않음).
  - `npm test` 전에도 영상이 없으면 자동으로 만들고, 만들 수 없으면 설치 안내를 보여 주고 멈춥니다(영상 관련 테스트가 이 파일을 씀).
  - 표지 그림까지 다시 만들려면 `python3 tools/make_sample_videos.py` (옵션 없이) 를 실행합니다.

### 데이터베이스·영상 저장소 초기 설정
- **로컬**: 별도 설치가 필요 없습니다. 서버가 시작될 때 `DATA_DIR` 아래에 `haru.sqlite`, `videos/`, `tmp/` 를 만들고 마이그레이션을 적용합니다.
- **배포(Supabase)**: Supabase 프로젝트만 만들고 위 세 값(`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`)을 Render Environment에 넣으면 됩니다. 서버가 시작할 때 `haru` 스키마의 표(RLS 켜짐)와 비공개 버킷 `diary-videos` 를 직접 만듭니다. SQL을 따로 실행할 필요가 없습니다.
  - `DATABASE_URL` 은 Supabase → **Connect → Connection String → Session pooler** 주소를 쓰세요(Direct connection은 Render 무료 서버에서 연결되지 않음). 비밀번호에 특수문자가 있으면 주소가 깨질 수 있어 영문·숫자 비밀번호를 권장합니다.
  - 사용 중인 저장 방식은 `/healthz` 에서 확인할 수 있습니다: `{"ok":true,"db":"postgres","storage":"supabase"}`
  - `TEST_DATABASE_URL=postgres://... npm test` 로 PostgreSQL + Storage(모의 서버) 모드 테스트와, 로컬 디스크를 비운 채 재시작해도 기록이 남는지 확인하는 테스트를 실행할 수 있습니다.

### 배포 방법
실시간 상태(접속자, 좌석, 라디오 대기열)는 서버 메모리에 있으므로 **서버 1대**로 운영합니다(WebSocket 지원 필요 — 정적 호스팅·서버리스는 맞지 않음). 기록은 **Supabase(무료)** 에 두거나, Fly.io처럼 영구 볼륨을 붙여 SQLite를 쓸 수 있습니다.

**A. Fly.io (`fly.toml` 포함)**
```bash
fly launch --no-deploy --copy-config
```
```bash
fly volumes create haru_data --size 3
```
```bash
fly secrets set OPENROUTER_API_KEY=<내 키> ADMIN_KEY=<길고 임의의 값> PUBLIC_URL=https://<앱이름>.fly.dev
```
```bash
fly deploy
```

#### 배포 사이트의 현재 보존 범위
현재 배포(<https://haru-hanjang.onrender.com>)는 **Render 무료 웹 서비스 + Supabase 무료 프로젝트**입니다. Render 컨테이너의 디스크는 절전·재시작·재배포 때 비워지지만, 기록은 그 밖의 Supabase에 있습니다.

| 데이터 | 저장 위치 | Render 서버가 다시 시작되면 |
|---|---|---|
| 게스트 식별 정보 | 브라우저 쿠키 `haru_guest`(180일) + Supabase Postgres `haru.users`(닉네임, 토큰 해시) | **남음** — 같은 브라우저로 오면 같은 방·같은 기록 |
| 다이어리 문장 | Supabase Postgres `haru.diary_entries` | **남음** |
| 영상 파일 | Supabase Storage **비공개** 버킷 `diary-videos/<사용자ID>/` + `haru.videos` 표 | **남음** (본인만 서명 주소로 재생) |
| 공개 소원·공감/응원, 별똥별 비공개 소원 | Supabase Postgres `haru.wishes`, `haru.wish_reactions` | **남음** |
| 업로드 중 임시 파일 | Render 컨테이너 `/data/tmp` | 사라짐(저장이 끝나면 바로 지워지는 파일) |
| 정식 계정(닉네임·비밀번호 해시)·브라우저별 로그인 세션 | Supabase Postgres `haru.users`, `haru.sessions` | **남음** |
| 접속자·좌석·말풍선·라디오 대기열·별똥별 | 서버 메모리(원래 저장하지 않는 실시간 상태) | 초기화(의도된 동작) |
**B. Render (`render.yaml` 포함, 무료 플랜)** — Render 대시보드 → New → **Blueprint** → 이 저장소 선택. `OPENROUTER_API_KEY`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` 는 생성 화면이나 Environment 탭에서 입력하고, `PUBLIC_URL` 은 배포 후 나온 주소로 Environment 탭에서 채웁니다. `ADMIN_KEY` 는 자동 생성된 값을 Environment 탭에서 확인합니다.

> ⚠️ 현재 `render.yaml` 은 **Free 플랜**입니다. 무료 플랜에는 영구 디스크가 없어 **서버가 잠들었다 깨거나(15분 무접속 시) 재배포되면 다이어리·영상·소원이 모두 초기화**되고, 잠든 뒤 첫 접속은 깨어나는 데 1분가량 걸립니다. 기록을 유지하려면 `plan: starter` 로 바꾸고 `disk:` 블록의 주석을 해제하세요(유료).

두 방식 모두 같은 `Dockerfile`(node:22-slim, `npm ci --omit=dev`)을 사용하고 `/healthz` 로 상태를 확인합니다.
