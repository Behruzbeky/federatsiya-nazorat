#!/usr/bin/env bash
# Encrypted nightly backup of the database and the server secrets, copied off the server.
#   bash 05-backup.sh --install   one-time: writes /opt/fn/backup.env and the 02:30 cron job
#   bash 05-backup.sh             run a backup now (cron calls this)
# Files are encrypted with age to a PUBLIC key; the private key stays off the server (password manager / USB),
# so someone who breaks into the server cannot read old backups.
set -euo pipefail

ROOT=/opt/fn
CONF=$ROOT/backup.env
DIR=$ROOT/backups
KEEP_DAYS=14

if [ "${1:-}" = "--install" ]; then
  if [ ! -f "$CONF" ]; then
    cat > "$CONF" <<'EOF'
# Public key from:  age-keygen -o federatsiya-backup.key   (run on YOUR computer, keep the .key file safe)
AGE_RECIPIENT=age1replace_me
# Off-site copy over SSH (a second server or NAS). Empty = local only (NOT enough).
REMOTE=
EOF
    chmod 600 "$CONF"
  fi
  ( crontab -l 2>/dev/null | grep -v '05-backup.sh'; echo "30 2 * * * bash $ROOT/app/deploy/05-backup.sh >> $DIR/backup.log 2>&1" ) | crontab -
  echo "Edit $CONF (AGE_RECIPIENT, REMOTE), then test:  bash $0"
  exit 0
fi

. "$CONF"
case "$AGE_RECIPIENT" in age1replace_me|"") echo "Set AGE_RECIPIENT in $CONF first" >&2; exit 1 ;; esac

ts=$(date +%F_%H%M)
out="$DIR/fn-$ts.tar.age"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# database (custom format: compressed, restorable table by table)
docker exec supabase-db pg_dump -h localhost -U postgres -d postgres -Fc -n public -n auth -n vault > "$tmp/db.dump"
[ -s "$tmp/db.dump" ] || { echo "Empty dump" >&2; exit 1; }
# secrets needed to restore: .env (passwords, JWT and Vault keys) and the pgsodium key volume
cp "$ROOT/supabase/.env" "$tmp/supabase.env"
vol=$(docker inspect supabase-db --format '{{range .Mounts}}{{if eq .Destination "/etc/postgresql-custom"}}{{.Name}}{{end}}{{end}}')
if [ -n "$vol" ]; then
  docker run --rm -v "$vol":/src:ro -v "$tmp":/out alpine tar -C /src -czf /out/db-config.tgz .
else
  echo "note: no /etc/postgresql-custom volume on supabase-db (key material is in .env)"
fi

tar -C "$tmp" -cf - . | age -r "$AGE_RECIPIENT" > "$out"
chmod 600 "$out"
find "$DIR" -name 'fn-*.tar.age' -mtime +"$KEEP_DAYS" -delete

if [ -n "${REMOTE:-}" ]; then
  rsync -a --delete "$DIR"/fn-*.tar.age "$REMOTE"/
fi
echo "$(date '+%F %T') backup ok: $out ($(du -h "$out" | cut -f1))${REMOTE:+, copied to $REMOTE}"
