-- 외부 웹 검색(예: Tavily) 월별 사용량. 무료 사용량을 넘지 않도록 서버가 세고, 다 쓰면 그달은 위키백과 검색으로 대체
-- month: 한국 시간 'YYYY-MM', provider: 검색 서비스 이름, calls: 그달 보낸 검색 수, exhausted: 서비스가 한도 초과라고 답했으면 1
CREATE TABLE IF NOT EXISTS search_usage (
  month      TEXT NOT NULL,
  provider   TEXT NOT NULL,
  calls      INTEGER NOT NULL DEFAULT 0,
  exhausted  INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (month, provider)
);
ALTER TABLE search_usage ENABLE ROW LEVEL SECURITY;
