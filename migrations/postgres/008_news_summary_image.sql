-- 주간신문 기사: 한 줄 요약과 대표 이미지(JSON {url, page, caption, credit, license, kind}). 예전 호는 NULL(요약·이미지 없이 본문만)
ALTER TABLE newspapers ADD COLUMN IF NOT EXISTS summary TEXT;
ALTER TABLE newspapers ADD COLUMN IF NOT EXISTS image TEXT;
