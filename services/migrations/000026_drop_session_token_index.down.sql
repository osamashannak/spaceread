CREATE INDEX CONCURRENTLY IF NOT EXISTS account_session_token_index
    ON account.session (token);
