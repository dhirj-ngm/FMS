#!/bin/sh
set -e

# Migrations run on every boot rather than as a manual step. On an air-gapped
# site nobody is going to SSH in after a power cut to run them, and
# `migrate deploy` is a no-op when the schema is already current.
echo "Applying database migrations..."
npx prisma migrate deploy

exec "$@"
