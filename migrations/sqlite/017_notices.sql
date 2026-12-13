-- 공지사항: 관리자 페이지에서 작성. draft(임시 저장)는 관리자만, published만 사용자에게
CREATE TABLE notices (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  important    INTEGER NOT NULL DEFAULT 0, -- 1이면 아직 안 읽은 사람에게 한 번 창으로 띄움
  pinned       INTEGER NOT NULL DEFAULT 0, -- 1이면 목록 맨 위
  status       TEXT NOT NULL DEFAULT 'draft',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX idx_notices_pub ON notices(status, published_at);
-- 읽음 표시 (계정별)
CREATE TABLE notice_reads (
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  read_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, notice_id)
);
