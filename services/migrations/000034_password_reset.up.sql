-- The links that were emailed to set a new password. Only their hashes are kept, and expired ones go away
-- when the same person asks again.
CREATE TABLE IF NOT EXISTS account.password_reset
(
    token_hash text PRIMARY KEY,
    user_id    bigint                   NOT NULL REFERENCES account."user" (id) ON DELETE CASCADE,
    expires_at timestamp with time zone NOT NULL
);

CREATE INDEX IF NOT EXISTS account_password_reset_user_id_index ON account.password_reset (user_id);
