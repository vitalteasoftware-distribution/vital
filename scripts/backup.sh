#!/usr/bin/env bash
# Daily database backup for Vital Tea.
# Usage: DATABASE_URL=postgres://... BACKUP_DIR=/var/backups/vital-tea ./backup.sh
# Keeps the last KEEP_DAYS days (default 30). Run from cron, e.g. 02:30 every night:
#   30 2 * * * DATABASE_URL=... /opt/vital-tea/scripts/backup.sh >> /var/log/vital-backup.log 2>&1
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/vital-tea}"
KEEP_DAYS="${KEEP_DAYS:-30}"

mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/vital-tea-$(date +%Y-%m-%d_%H%M).dump"

# Custom format: compressed, and restorable table by table with pg_restore.
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" --file="$file.partial"
mv "$file.partial" "$file"

# Prove the file is readable before deleting older ones.
pg_restore --list "$file" > /dev/null

find "$BACKUP_DIR" -name 'vital-tea-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: $file ($(du -h "$file" | cut -f1))"
