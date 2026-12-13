-- 관리자 페이지: 이용 정지, 최근 접속 시각 색인, 운영 이벤트(오류·발행 결과) 하루 단위 집계
-- ops_events에는 종류·코드·횟수만 저장 (사용자·내용 없음)
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TEXT;
CREATE INDEX IF NOT EXISTS idx_users_last_seen ON users(last_seen_at);
CREATE TABLE IF NOT EXISTS ops_events (
  day     TEXT NOT NULL,
  kind    TEXT NOT NULL,
  code    TEXT NOT NULL,
  n       INTEGER NOT NULL DEFAULT 0,
  last_at TEXT,
  PRIMARY KEY (day, kind, code)
);
ALTER TABLE ops_events ENABLE ROW LEVEL SECURITY;
