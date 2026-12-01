-- 상점: 코인 장부(보상 +, 결제 -; 같은 ref는 한 번만), 보유 물건, 방에 놓은 소품
CREATE TABLE IF NOT EXISTS coin_ledger (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  amount      INTEGER NOT NULL,
  ref         TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (user_id, ref)
);
CREATE TABLE IF NOT EXISTS owned_items (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL,
  price       INTEGER NOT NULL,
  bought_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE TABLE IF NOT EXISTS room_items (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL,
  spot_index  INTEGER NOT NULL,
  placed_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
ALTER TABLE coin_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE owned_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_items ENABLE ROW LEVEL SECURITY;
