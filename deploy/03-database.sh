#!/usr/bin/env bash
# Step 3. Create the Federatsiya tables and security rules, the audit key and the nightly jobs.
# Run as the admin user after 02-supabase.sh. Safe to re-run: it stops if the schema already exists.
set -euo pipefail

APP=/opt/fn/app
psql_db() { docker exec -i supabase-db psql -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

if [ "$(psql_db -tAc "select to_regclass('public.organizations') is not null")" = "t" ]; then
  echo "Schema already installed. To change it, write a new migration file; do not re-run schema.sql."
  # sign-in functions are idempotent: bring an existing install up to date, then republish with real sign-in
  { echo 'begin;'; cat "$APP/supabase/auth.sql"; echo 'commit;'; } | psql_db
  bash "$APP/deploy/04-deploy-app.sh"
  exit 0
fi

# one transaction: either everything is created or nothing
{ echo 'begin;'; cat "$APP/supabase/schema.sql" "$APP/supabase/hardening.sql" "$APP/supabase/auth.sql"; echo 'commit;'; } | psql_db
echo "Tables, policies and triggers created."

# audit HMAC key: random, stored encrypted in Vault, never shown to the app
psql_db <<'SQL'
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'audit_hmac_key')
where not exists (select 1 from vault.decrypted_secrets where name = 'audit_hmac_key');
SQL
echo "Audit key created."

# nightly jobs: mark overdue obligations, clean old rate-limit counters
if psql_db -c 'create extension if not exists pg_cron' 2>/dev/null; then
  psql_db <<'SQL'
select cron.schedule('mark-overdue', '5 0 * * *', 'select public.mark_overdue()');
select cron.schedule('rate-limit-gc', '15 * * * *', $$delete from public.rate_limits where window_start < now() - interval '1 hour'$$);
SQL
  echo "Nightly jobs scheduled."
else
  echo "WARNING: pg_cron is not available. Run 'select public.mark_overdue()' daily another way (host cron)." >&2
fi

echo
echo "Keep a copy of the audit key OFF the server (needed to verify the audit log after a restore):"
echo "  docker exec supabase-db psql -h localhost -U postgres -tAc \"select decrypted_secret from vault.decrypted_secrets where name='audit_hmac_key'\""
echo "Next: bash $APP/deploy/05-backup.sh --install"

# tables and sign-in functions are in place: publish the app again with real sign-in switched on
bash "$APP/deploy/04-deploy-app.sh"
