-- Counts wrong passwords, so they can't be guessed without limit.
ALTER TABLE account.identity
    ADD COLUMN IF NOT EXISTS sign_in_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sign_in_attempts_since timestamp with time zone;
