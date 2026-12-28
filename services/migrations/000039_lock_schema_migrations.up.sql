-- Supabase puts every table in the public schema on its public API. golang-migrate made this one, without row
-- level security, so anyone with the project's public key could change which migration the database is at.
-- The services and the migrations connect as the table's owner, which row level security doesn't hold back.
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
