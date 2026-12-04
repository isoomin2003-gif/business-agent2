-- 서울의 날짜별(한국 시간) 시민박명 시작·일출·일몰·시민박명 끝 (UTC ISO). 모든 접속자가 같은 풍경을 보도록 서버가 정해 저장
-- source: kasi(한국천문연구원 출몰시각 정보) | calc(서울 좌표로 계산한 값 — 외부 조회가 안 될 때)
CREATE TABLE IF NOT EXISTS sun_times (
  date        TEXT PRIMARY KEY,
  civil_dawn  TEXT NOT NULL,
  sunrise     TEXT NOT NULL,
  sunset      TEXT NOT NULL,
  civil_dusk  TEXT NOT NULL,
  source      TEXT NOT NULL,
  fetched_at  TEXT NOT NULL
);
ALTER TABLE sun_times ENABLE ROW LEVEL SECURITY;
