#!/bin/sh
# Nightly Postgres backup for the factory server.
#
# Runs as a sidecar on the same compose stack rather than a host cron job: the
# site has no ops staff, so `docker compose up -d` has to be the whole story. If
# backups depended on someone configuring cron, they would not exist.
#
# Writes plain SQL (gzipped) rather than a custom-format dump — it can be read,
# grepped and restored with psql alone, which matters when the person recovering
# the data may be doing it over a phone call.
set -eu

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"

DB_HOST="${DB_HOST:-db}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_AT_HOUR="${BACKUP_AT_HOUR:-20}"
BACKUP_AT_MIN="${BACKUP_AT_MIN:-30}"

log() { echo "[backup $(date '+%Y-%m-%d %H:%M:%S %Z')] $*"; }

strip_zero() { printf '%s' "${1#0}"; }

run_backup() {
  stamp=$(date '+%Y-%m-%d_%H%M')
  target="$BACKUP_DIR/fms_$stamp.sql.gz"
  work="$BACKUP_DIR/.fms_$stamp.sql"

  # After a power cut the whole stack restarts at once, and Docker's restart
  # policy does not honour depends_on — this container can come up before
  # Postgres accepts connections. That is exactly how every boot-time backup
  # failed in development. Wait for the database instead of failing.
  tries=0
  until pg_isready -h "$DB_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q; do
    tries=$((tries + 1))
    if [ "$tries" -ge 60 ]; then
      log "FAILED: database at $DB_HOST not ready after 5 minutes"
      return 1
    fi
    sleep 5
  done

  log "dumping $POSTGRES_DB from $DB_HOST"
  if ! pg_dump -h "$DB_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
      --no-owner --no-privileges > "$work"; then
    log "FAILED: pg_dump returned an error; leaving previous backups untouched"
    rm -f "$work"
    return 1
  fi

  gzip -9 -c "$work" > "$target"
  rm -f "$work"

  size=$(wc -c < "$target")
  # A dump of the schema alone is a few KB; anything smaller means the pipe
  # produced nothing useful and the file must not be mistaken for a backup.
  if [ "$size" -lt 1024 ]; then
    log "FAILED: $target is only ${size}B — discarding"
    rm -f "$target"
    return 1
  fi

  log "wrote $target (${size}B)"
  find "$BACKUP_DIR" -name 'fms_*.sql.gz' -type f -mtime "+$RETENTION_DAYS" -print -delete \
    | while read -r old; do log "pruned $old"; done
}

seconds_until_run() {
  h=$(strip_zero "$(date +%H)"); m=$(strip_zero "$(date +%M)"); s=$(strip_zero "$(date +%S)")
  now=$(( ${h:-0} * 3600 + ${m:-0} * 60 + ${s:-0} ))
  want=$(( BACKUP_AT_HOUR * 3600 + BACKUP_AT_MIN * 60 ))
  delay=$(( want - now ))
  [ "$delay" -le 0 ] && delay=$(( delay + 86400 ))
  echo "$delay"
}

# A failed run retries on a short interval instead of waiting for tomorrow's
# slot — otherwise one bad moment costs a whole day of protection.
run_with_retry() {
  attempt=1
  while ! run_backup; do
    if [ "$attempt" -ge "${BACKUP_RETRIES:-4}" ]; then
      log "giving up after $attempt attempts — next try at the scheduled time"
      return 1
    fi
    log "retrying in 15m (attempt $attempt of ${BACKUP_RETRIES:-4})"
    sleep 900
    attempt=$((attempt + 1))
  done
}

mkdir -p "$BACKUP_DIR"

# `BACKUP_ONCE=1` takes a single backup and exits — for taking one deliberately
# before an update, rather than hoping last night's is good enough.
if [ -n "${BACKUP_ONCE:-}" ]; then
  run_backup
  exit $?
fi

# One immediately on boot: a backup system that has never run is not a backup
# system, and this way a fresh install is protected before anyone goes home.
run_with_retry || true

while true; do
  delay=$(seconds_until_run)
  log "next backup in $(( delay / 3600 ))h $(( (delay % 3600) / 60 ))m"
  sleep "$delay"
  run_with_retry || true
done
