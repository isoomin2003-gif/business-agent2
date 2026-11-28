-- 연도별 책장: 계정 + 연도 + 월마다 책 색을 한 번 정해 저장 (그해 그달의 첫 일기를 저장할 때). 같은 달에 더 써도 그대로
-- color: 책 색 이름. 지금은 그 달 자리의 기본 색(m1~m12, 방 책장 그림에 칠해 둔 색)이고, 한 번 정해지면 바뀌지 않음
CREATE TABLE IF NOT EXISTS book_colors (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year        INTEGER NOT NULL,
  month       INTEGER NOT NULL,
  color       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, year, month)
);
ALTER TABLE book_colors ENABLE ROW LEVEL SECURITY;
