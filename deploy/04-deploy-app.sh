#!/usr/bin/env bash
# Publish the app: pull the latest code and copy ONLY the public files to /opt/fn/site (served by Caddy).
# SQL, scripts and this deploy folder are never served. Run after every update: bash /opt/fn/app/deploy/04-deploy-app.sh
set -euo pipefail

APP=/opt/fn/app
SITE=/opt/fn/site
git -C "$APP" pull --ff-only -q
rsync -a --delete --delete-excluded \
  --include='/index.html' --include='/presentation-guide.html' --include='/presentation-statement.csv' \
  --exclude='/assets/logo-source.jpg' \
  --include='/css/***' --include='/js/***' --include='/assets/***' --exclude='*' \
  "$APP/" "$SITE/"
echo "Published $(git -C "$APP" log -1 --format='%h %s') to $SITE"
