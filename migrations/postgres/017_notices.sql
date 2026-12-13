-- 공지사항: 관리자 페이지에서 작성. draft(임시 저장)는 관리자만, published만 사용자에게
CREATE TABLE IF NOT EXISTS notices (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  important    INTEGER NOT NULL DEFAULT 0,
  pinned       INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'draft',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notices_pub ON notices(status, published_at);
CREATE TABLE IF NOT EXISTS notice_reads (
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  read_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, notice_id)
);
ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE notice_reads ENABLE ROW LEVEL SECURITY;
