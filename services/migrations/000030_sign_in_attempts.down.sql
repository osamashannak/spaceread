ALTER TABLE account.identity
    DROP COLUMN IF EXISTS sign_in_attempts,
    DROP COLUMN IF EXISTS sign_in_attempts_since;
