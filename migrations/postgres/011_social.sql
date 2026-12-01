-- 친구: 신청(보낸 사람 → 받는 사람, 대기 중만 보관)과 친구 관계(두 계정 id를 작은 쪽이 user_a). 닉네임이 바뀌어도 계정 id로 이어짐
CREATE TABLE IF NOT EXISTS friend_requests (
  from_user   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (from_user, to_user)
);
CREATE TABLE IF NOT EXISTS friendships (
  user_a      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (user_a, user_b)
);
-- 선물: 상품 하나마다 한 줄. seen_at = 받은 사람이 알림을 본 시각 (없으면 다음 접속 때 알림)
CREATE TABLE IF NOT EXISTS gifts (
  id          TEXT PRIMARY KEY,
  from_user   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL,
  order_id    TEXT NOT NULL,
  price       INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  seen_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_gifts_to ON gifts(to_user, seen_at);
-- 보관함 출처: 직접 구매(buy) 또는 선물(gift)
ALTER TABLE owned_items ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'buy';
-- 비밀번호 복구: 인증을 마친 복구 이메일(소문자, 계정마다 하나·다른 계정과 겹치지 않음)
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_recovery_email ON users(recovery_email);
-- 이메일 인증·비밀번호 재설정 링크: 원문 토큰은 저장하지 않고 해시만. 유효 시간이 있고 한 번 쓰면 끝
CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL,             -- verify | reset
  email       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id, purpose, created_at);
ALTER TABLE friend_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_tokens ENABLE ROW LEVEL SECURITY;
