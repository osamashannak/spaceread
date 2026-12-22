-- The index grew to 115 MB, a fifth of the database, to serve about one lookup
-- a day: only cookies from before sessions became JWTs are looked up by token.
-- Keep this as the only statement so it does not run inside a transaction.
DROP INDEX CONCURRENTLY IF EXISTS account.account_session_token_index;
