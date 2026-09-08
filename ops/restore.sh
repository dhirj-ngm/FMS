#!/bin/sh
# Restore the factory database from a backup produced by ops/backup.sh.
#
#   ops/restore.sh backups/fms_2026-09-08_2030.sql.gz
#
# Destructive: it drops and recreates the public schema. Intended for a machine
# that has already lost its data, or for the periodic restore drill — a backup
# nobody has ever restored is a guess, not a backup.
set -eu

ARCHIVE="${1:-}"
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "usage: ops/restore.sh <backups/fms_YYYY-MM-DD_HHMM.sql.gz>" >&2
  exit 1
fi

DB_SERVICE="${DB_SERVICE:-db}"
: "${POSTGRES_USER:=fms}"
: "${POSTGRES_DB:=fms}"

echo "About to overwrite database '$POSTGRES_DB'. Everything currently in it will be lost."
printf "Type the database name to confirm: "
read -r reply
[ "$reply" = "$POSTGRES_DB" ] || { echo "Aborted."; exit 1; }

echo "Dropping and recreating the public schema..."
docker compose exec -T "$DB_SERVICE" \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
  -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'

echo "Restoring $ARCHIVE..."
gunzip -c "$ARCHIVE" | docker compose exec -T "$DB_SERVICE" \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 --quiet

echo "Restored. Restart the API so it reconnects: docker compose restart api"
