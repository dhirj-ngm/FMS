# Restore drill

A backup nobody has restored is a guess. Run this **before go-live, and every few
months after** — it takes five minutes and touches nothing real.

The drill restores the latest backup into a throwaway database called
`fms_restore_drill`. Your live `fms` database is never opened, never written to,
and never at risk. The only destructive step is dropping the throwaway at the end.

Run every command from the project root, with the stack up (`docker compose ps`
should show `fms-db` healthy).

---

## 1. Take a fresh backup

```
npm run backup:now
npm run backup:list
```

You should see a new `fms_YYYY-MM-DD_HHMM.sql.gz` of a few KB or more. A file
under 1KB is not a backup — the script discards those, so if nothing appears,
stop here and read `docker compose logs backup`.

## 2. Create the throwaway database

```
docker compose exec db psql -U fms -d postgres -c "CREATE DATABASE fms_restore_drill"
```

## 3. Restore into it

```
gunzip -c backups/fms_2026-09-08_1111.sql.gz \
  | docker compose exec -T db psql -U fms -d fms_restore_drill -v ON_ERROR_STOP=1 --quiet
```

Substitute your actual filename. `ON_ERROR_STOP=1` matters: without it psql
prints errors and carries on, and you end up with a half-restored database that
looks like it worked.

Expected output is almost nothing — a single `set_config` line. Any `ERROR:` means
the restore failed.

## 4. Check the data came back

```
docker compose exec db psql -U fms -d fms_restore_drill -Atc \
  "select 'belts='||(select count(*) from belts)||' users='||(select count(*) from users)||' models='||(select count(*) from machine_models)||' items='||(select count(*) from items)||' builds='||(select count(*) from build_records)"
```

Compare against the live database:

```
docker compose exec db psql -U fms -d fms -Atc \
  "select 'belts='||(select count(*) from belts)||' users='||(select count(*) from users)||' models='||(select count(*) from machine_models)||' items='||(select count(*) from items)||' builds='||(select count(*) from build_records)"
```

Build counts will differ if work has been recorded since the backup was taken.
Belts, users, models and items should match.

## 5. Check the *rules* came back — the part people skip

Row counts only prove the data survived. The belt lifecycle is enforced by two
constraints in the database, not by application code. If those did not survive,
you would restore into a database that accepts corrupt data and nobody would
notice until two builds appeared on one belt.

```
docker compose exec db psql -U fms -d fms_restore_drill -Atc \
  "select indexname from pg_indexes where indexname='build_records_one_in_progress_per_belt'"

docker compose exec db psql -U fms -d fms_restore_drill -Atc \
  "select conname from pg_constraint where conname='build_records_completed_at_matches_status'"
```

Both must print their own name back. Then prove they actually bite — try to start
a second build on a belt that already has one running:

```
docker compose exec db psql -U fms -d fms_restore_drill -Atc \
  "INSERT INTO build_records (id,\"beltId\",\"machineModelId\",status,\"startedAt\",\"createdById\",\"updatedAt\")
   SELECT gen_random_uuid(), b.\"beltId\", b.\"machineModelId\", 'IN_PROGRESS', now(), b.\"createdById\", now()
   FROM build_records b WHERE b.status='IN_PROGRESS' LIMIT 1;"
```

**This must fail** with:

```
ERROR:  duplicate key value violates unique constraint "build_records_one_in_progress_per_belt"
```

An error here is the pass condition. If the insert *succeeds*, the restore is not
trustworthy — stop and investigate before relying on these backups.

## 6. Clean up

```
docker compose exec db psql -U fms -d postgres -c "DROP DATABASE fms_restore_drill"
```

---

## Recovering for real

When the live database is actually lost, don't use the drill. Use:

```
ops/restore.sh backups/fms_YYYY-MM-DD_HHMM.sql.gz
docker compose restart api
```

It asks you to type the database name before it overwrites anything.

---

## Result of the last drill

**2026-09-08** — passed. Restored `fms_2026-09-08_1111.sql.gz` into a scratch
database: all 9 tables, matching row counts (10 belts, 2 users, 3 models, 14
items, 22 BOM entries, 14 builds, 22 status events, 16 item usages), migration
history intact, and both constraints confirmed to *enforce* — the duplicate
in-progress insert and a `COMPLETED` row with a null `completedAt` were each
rejected. Scratch database dropped.
