-- Dibutuhkan oleh fitur logout (revoke JWT). Jalankan sebelum deploy backend versi ini,
-- karena TypeORM berjalan dengan synchronize: false.
CREATE TABLE IF NOT EXISTS master.revoked_tokens (
  jti        VARCHAR(36) PRIMARY KEY,
  user_id    BIGINT      NOT NULL,
  expired_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expired_at
  ON master.revoked_tokens (expired_at);
