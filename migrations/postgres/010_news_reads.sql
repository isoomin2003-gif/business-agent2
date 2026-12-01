-- 주간신문 읽음 표시: 계정 + 신문 호마다 한 줄 (본문을 처음 정상적으로 연 시각). 다른 기기·다시 로그인해도 유지
CREATE TABLE IF NOT EXISTS news_reads (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  newspaper_id  TEXT NOT NULL REFERENCES newspapers(id) ON DELETE CASCADE,
  read_at       TEXT NOT NULL,
  PRIMARY KEY (user_id, newspaper_id)
);
ALTER TABLE news_reads ENABLE ROW LEVEL SECURITY;
