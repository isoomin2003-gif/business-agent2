-- 비밀번호 복구 코드 (이메일 복구 대신): 원문은 저장하지 않고 scrypt 해시만. 쓰면 바로 새 코드로 바뀜
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_at TEXT;
-- 게스트 기록 안내를 확인하고 저장한 시각 (게스트만. 정식 계정은 안내 없이 저장)
ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_notice_at TEXT;
