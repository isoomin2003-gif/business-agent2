-- 신문 다시 만들기(미리보기): 주인이 자기 호를 새 검색 방식으로 다시 만들어 보고, 확인한 뒤에만 교체
-- 원래 호(newspapers)는 '교체'를 누르기 전까지 그대로. 교체하면 이전 내용을 previous에 남겨 되돌릴 수 있음
-- status: running | ready(발행 가능한 새 기사) | skipped(근거 부족 등으로 보류) | failed | applied | discarded | reverted
CREATE TABLE IF NOT EXISTS news_redrafts (
  id            TEXT PRIMARY KEY,
  newspaper_id  TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  status        TEXT NOT NULL,
  draft         TEXT,
  meta          TEXT,
  previous      TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS news_redrafts_issue ON news_redrafts (newspaper_id, created_at);
ALTER TABLE news_redrafts ENABLE ROW LEVEL SECURITY;
