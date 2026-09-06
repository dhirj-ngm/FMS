# Debian rather than Alpine: Prisma's engines are built against glibc/openssl-3,
# and the musl variants are a needless source of runtime surprises on a machine
# nobody can easily debug once it's on the factory floor.
FROM node:26-bookworm-slim AS base
WORKDIR /app
ENV NODE_ENV=production

# --- dependencies -----------------------------------------------------------
# Installed with the lockfile so the image is reproducible. Prisma's postinstall
# downloads its engine binaries here, which is why images must be built on a
# machine WITH internet and shipped to the air-gapped site as an image.
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json ./apps/api/
RUN npm ci --include=dev

# --- build ------------------------------------------------------------------
FROM deps AS build
COPY prisma.config.ts ./
COPY apps/api ./apps/api
# prisma.config.ts resolves DATABASE_URL eagerly, but `generate` only reads the
# schema and never opens a connection. A placeholder satisfies the config loader;
# the real URL is supplied at runtime by the environment.
RUN DATABASE_URL="postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder" \
    npx prisma generate \
    && npx tsc -p apps/api/tsconfig.json

# --- production dependencies ------------------------------------------------
FROM base AS prod-deps
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json ./apps/api/
RUN npm ci --omit=dev

# --- runtime ----------------------------------------------------------------
FROM base AS runtime

# openssl is required for Prisma to pick the right engine; without it Prisma
# warns and silently falls back to an openssl-1.1.x build. tini reaps zombies
# and forwards signals so SIGTERM reaches Node.
RUN apt-get update \
    && apt-get install -y --no-install-recommends tini openssl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json package-lock.json prisma.config.ts ./
COPY apps/api/package.json ./apps/api/
COPY apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/generated ./apps/api/generated
COPY apps/api/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh && chown -R node:node /app

USER node

EXPOSE 3000

# The site loses power; the UPS buys time but not certainty. Restarting into a
# healthy state matters more than a fast boot, so the container reports honestly.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "apps/api/dist/index.js"]
