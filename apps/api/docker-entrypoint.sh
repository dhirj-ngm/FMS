#!/bin/sh
set -e

# Migrations run on every boot rather than as a manual step. Nobody is going to
# SSH into the factory server after a power cut to run them, and `migrate deploy`
# is a no-op when the schema is already current.
echo "Applying database migrations..."
npx prisma migrate deploy

# A cloud deployment starts with an empty database, so there would be no belts
# and no account to sign in with. Both seeds are idempotent — belts and catalog
# entries are upserted, existing accounts are left alone — so this is safe on
# every boot, not just the first.
#
# Set SEED_OWNER_PASSWORD / SEED_OPERATOR_PASSWORD alongside it. Without them the
# accounts are created with the placeholder passwords that are published in this
# repository, and the server will refuse to start under COOKIE_SECURE.
if [ "${SEED_ON_BOOT:-false}" = "true" ]; then
  echo "Seeding belts and accounts..."
  node apps/api/dist/seed.js
fi

# The stand-in machine models and items for demonstrations. Never enable this on
# the client's own server — the real catalog is theirs to enter.
if [ "${SEED_DEMO_CATALOG:-false}" = "true" ]; then
  echo "Seeding the placeholder demo catalog..."
  node apps/api/dist/seed-demo.js
fi

# Note for anyone extending this: seed-scenario.js is deliberately NOT wired in.
# It TRUNCATES every build record to stage a demo floor, and must only ever be
# run by hand, never from a boot path.

exec "$@"
