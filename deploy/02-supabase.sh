#!/usr/bin/env bash
# Step 2. Install self-hosted Supabase + the app behind Caddy (HTTPS). Run as the admin user (not root):
#   bash 02-supabase.sh <domain> <git-url-of-this-repo>
# The domain's DNS A record must already point to this server (Caddy needs it for the certificate).
set -euo pipefail

DOMAIN=${1:?usage: 02-supabase.sh <domain> <repo-url>}
REPO=${2:?usage: 02-supabase.sh <domain> <repo-url>}
ROOT=/opt/fn
cd "$ROOT"

# --- the app ---
[ -d app/.git ] || git clone "$REPO" app
bash app/deploy/04-deploy-app.sh

# --- official Supabase docker setup (latest self-hosted release, generates all secrets and API keys) ---
if [ ! -f supabase/.env ]; then
  curl -fsSL https://raw.githubusercontent.com/supabase/supabase/master/docker/setup.sh -o /tmp/supabase-setup.sh
  sh /tmp/supabase-setup.sh --skip-deps -y --project-dir supabase
fi
cd supabase
chmod 600 .env

set_env() {  # set_env KEY VALUE: replace the line or append it
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*$|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}
set_env SUPABASE_PUBLIC_URL "https://$DOMAIN"
set_env API_EXTERNAL_URL    "https://$DOMAIN/auth/v1"
set_env SITE_URL            "https://$DOMAIN"
set_env PROXY_DOMAIN        "$DOMAIN"
set_env DISABLE_SIGNUP      true     # staff accounts are created by the administrator only
set_env ENABLE_PHONE_SIGNUP false
set_env ENABLE_PHONE_AUTOCONFIRM false
set_env JWT_EXPIRY          900      # 15 min tokens: a switched-off employee is out quickly
set_env PGRST_DB_SCHEMAS    public   # no GraphQL schema exposed
set_env PGRST_DB_MAX_ROWS   1000     # no unbounded reads through the API

cp "$ROOT/app/deploy/docker-compose.federatsiya.yml" .
sh run.sh config add caddy
sh run.sh config add federatsiya
sh run.sh pull
sh run.sh start

echo
echo "Supabase is up: https://$DOMAIN"
echo "Secrets are in $ROOT/supabase/.env (chmod 600). Copy it to your password manager NOW; without it backups cannot be restored."
echo "Studio (admin):  ssh -L 3000:127.0.0.1:3000 $(whoami)@<server>  then open http://localhost:3000"
echo "Next: bash $ROOT/app/deploy/03-database.sh"
