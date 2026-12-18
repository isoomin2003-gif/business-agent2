# 하루 한 장 — 단일 Node 프로세스(웹 + Socket.IO + SQLite). DB와 영상은 /data 영구 볼륨에 저장합니다.

# 1단계: 예시 일기 영상 3개 만들기 (영상은 저장소에 커밋하지 않음 → 빌드 때 tools/make_sample_videos.py로 생성)
#        Python·ffmpeg는 이 단계에서만 쓰고, 최종 이미지에는 만든 mp4만 복사합니다.
FROM ubuntu:24.04 AS sample-videos
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-pil ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY tools/make_sample_videos.py ./tools/
RUN python3 tools/make_sample_videos.py --skip-posters && ls -l public/media/samples

# 2단계: 서버
FROM node:22-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY migrations ./migrations
COPY server ./server
COPY public ./public
COPY --from=sample-videos /build/public/media/samples/ ./public/media/samples/
RUN mkdir -p /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings=ExperimentalWarning", "server/index.js"]
