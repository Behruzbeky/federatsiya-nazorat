#!/usr/bin/env bash
# Publish the app: pull the latest code and copy ONLY the public files to /opt/fn/site (served by Caddy).
# SQL, scripts and this deploy folder are never served. Run after every update: bash /opt/fn/app/deploy/04-deploy-app.sh
# Sign-in: once the database has the sign-in functions (03-database.sh), the published js/config.js switches the
# app to real sign-in with the public anon key. Before that the site is the demo.
set -euo pipefail

APP=/opt/fn/app
SITE=/opt/fn/site
STAGE=/opt/fn/site.new
ENV=/opt/fn/supabase/.env
git -C "$APP" pull --ff-only -q

MODE=demo
if [ -f "$ENV" ] && [ "$(docker exec supabase-db psql -h localhost -U postgres -d postgres -tAc "select to_regprocedure('public.password_changed()') is not null" 2>/dev/null)" = "t" ]; then
  # the anon key is public by design (row-level security decides what it can read); service_role never leaves the server
  ANON=$( { grep -E '^ANON_KEY=' "$ENV" || true; } | cut -d= -f2- | tr -d "\"' ")
  [[ "$ANON" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "ANON_KEY missing or malformed in $ENV: nothing published" >&2; exit 1; }
  MODE=server
fi

# build the whole site aside, then swap it in: visitors never see a half-copied site or the demo config
rsync -a --delete --delete-excluded \
  --include='/index.html' --include='/presentation-guide.html' --include='/presentation-guide-uz.html' --include='/presentation-statement.csv' \
  --exclude='/assets/logo-source.jpg' \
  --include='/css/***' --include='/js/***' --include='/assets/***' --exclude='*' \
  "$APP/" "$STAGE/"
[ "$MODE" = server ] && echo "export const AUTH = { server: true, anonKey: '$ANON' };" > "$STAGE/js/config.js"   # ANON checked above
rsync -a --delete "$STAGE/" "$SITE/"
echo "Published $(git -C "$APP" log -1 --format='%h %s') to $SITE (sign-in: $MODE)"
