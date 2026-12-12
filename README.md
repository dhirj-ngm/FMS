# FMS — Factory Floor Live Visibility & Data Logging

FMS replaces a paper hand sheet on a weighing-machine assembly floor. Operators record each machine as it
moves through an assembly belt — started, shelved, resumed, completed — and a TV in the owner's office
shows every belt live, with no refresh and no one standing next to it.

It is built for a small factory with around ten belts: one server on the local network, a browser on the
floor, a wall display in the office, and nightly backups. It keeps working when the internet connection
drops.

---

## Choose a display

| Setup | How to run it |
|---|---|
| Office TV with build details | Open `/dashboard.html` on the FMS server. |
| Hall TV using the same live builds | Open `/dashboard.html?view=board` or select **Belt Board** in the dashboard. Sign in with the existing dashboard account. |
| One PC with an HDMI display, no server | Run `npm run board:install` then `npm run board:start` from this directory. See the [desktop guide](desktop/beltboard/README.md). |

The live board shows machine names, model codes, running or shelved work and daily build counts.
FMS has no belt-size field. The standalone app keeps its own belt sizes and entries locally.
There is no automatic transfer between the two. Existing desktop installations can keep running.

## Contents

- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Accounts and passwords](#accounts-and-passwords)
- [Configuration](#configuration)
- [Testing](#testing)
- [API](#api)
- [Backups and restore](#backups-and-restore)
- [Deployment](#deployment)
- [Security](#security)
- [Design decisions and known limits](#design-decisions-and-known-limits)
- [Things that will bite you](#things-that-will-bite-you)
- [Repository layout](#repository-layout)
- [Further reading](#further-reading)

---

## What it does

FMS has three screens, all served by one server.

### Operator terminal — `/`

Used on the shop floor.

- A card for every belt showing what is running, for how long, and what is shelved on it.
- **Start build** — pick a machine model and put it on an idle belt.
- **Shelve** — set a half-built machine aside (for example, waiting on parts). The belt is freed for other
  work.
- **Resume** — bring a shelved machine back onto its belt.
- **Complete** — one build record is one finished machine.
- **Item usage** — record which parts a build consumed.

The owner can sign in here too, read-only: they can open any build, but cannot start, shelve, resume or
complete one.

### Floor dashboard — `/dashboard.html`

The TV in the owner's office. A read-only view of every belt — running, shelved or idle — with elapsed
time and today's output, updated over a WebSocket the moment anything changes on the floor. Selecting a
belt shows the running build, its parts, and what that belt finished today.

### Catalog — owner only

Reached from the **Catalog** button in the terminal header, visible only to the owner. The owner controls
what the operator's dropdowns contain:

- **Machine models** — add, hide or show.
- **Parts & materials** — add, hide or show, each with a unit (pcs, kg, m…).
- **Parts list** per model — the recipe of parts and quantities.

Entries are **hidden, never deleted**. A model used in a build last month can't be removed without
orphaning that history, so the database refuses it. Hiding takes it out of the operator's dropdown and
every past record keeps its meaning.

---

## How it works

```mermaid
flowchart LR
    T["Operator terminal<br/>browser on the floor"] -->|HTTP + WebSocket| S
    D["Floor dashboard<br/>TV in the owner's office"] -->|HTTP + WebSocket| S
    S["FMS server<br/>API · WebSocket · both screens"] --> P[("PostgreSQL 17")]
    B["Backup sidecar<br/>nightly pg_dump"] --> P
```

- **One server does everything.** The API process also serves both screens, so there is one origin, one
  port, and nothing else to install.
- **Every change reaches every screen.** After any write, the server recomputes the whole floor snapshot
  and pushes it over Socket.IO. At this scale that is cheap, and it means a screen can never drift out of
  step after a partial update or a dropped connection.
- **The belt rules live in the database, not only in code.** A belt can have at most one build in
  progress — enforced by a partial unique index in Postgres — and a build is `COMPLETED` if and only if it
  has a completion time, enforced by a `CHECK` constraint. No bug in the application can violate either.
- **LAN first.** Server, terminal and TV talk over the local network. Internet is useful for updates and
  remote support, and is never required to record work.

### The belt lifecycle

```mermaid
stateDiagram-v2
    [*] --> IN_PROGRESS: Start build
    IN_PROGRESS --> PAUSED: Shelve (frees the belt)
    PAUSED --> IN_PROGRESS: Resume (only if the belt is free)
    IN_PROGRESS --> COMPLETED: Complete
    COMPLETED --> [*]
```

A shelved build releases its belt, so another machine can start there. Resuming it fails with
`BELT_BUSY` if the belt has been taken in the meantime.

---

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node.js ≥ 20 (developed on 26) |
| API | Fastify 5, Zod 4 validation, `fastify-type-provider-zod` |
| Realtime | Socket.IO 4 |
| Database | PostgreSQL 17, Prisma 7.10.0 with the `pg` driver adapter |
| Auth | httpOnly JWT cookies, `node:crypto` scrypt password hashing |
| Web | React 19 + Vite 8, two entry points from one codebase |
| Tests | Node's built-in test runner against a real Postgres database |
| Packaging | Docker multi-stage build, Docker Compose |
| Structure | npm workspaces monorepo (`apps/api`, `apps/web`) |

---

## Getting started

### Prerequisites

- Node.js 20 or newer
- Docker with Docker Compose

### Set up from a fresh clone

```bash
cp .env.example .env        # must exist before any Prisma command
npm ci                      # installs exactly what package-lock.json pins
docker compose up -d db     # Postgres only
npm run db:deploy           # apply the migrations
npm run db:generate         # generate the Prisma client
npm run db:seed             # 10 belts and the two starting accounts
```

Set a real `JWT_SECRET` in `.env` — at least 32 characters:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

### Run for development

Two terminals:

```bash
npm run dev:api     # API on http://localhost:3000, restarts on change
npm run dev:web     # screens on http://localhost:5173, proxying /api to the API
```

- Operator terminal: <http://localhost:5173/>
- Floor dashboard: <http://localhost:5173/dashboard.html>

### Run the full stack in Docker

```bash
docker compose up -d --build
```

Database, server and backup sidecar together. Migrations run automatically on start.

- Operator terminal: <http://localhost:3000/>
- Floor dashboard: <http://localhost:3000/dashboard.html>

### Demo data

The real catalog belongs to the client, so none ships with the app. Two optional seeds give you something
to look at:

```bash
npm run db:seed:demo        # placeholder catalog: 3 machine models, 14 parts, their parts lists
npm run db:seed:scenario    # a believable half-day: 5 belts running, 1 shelved, 7 finished today
```

> ⚠️ **`db:seed:scenario` deletes every build record** to stage its story. Use it on a demo machine only,
> never on a real site. It leaves belts 6, 7, 9 and 10 idle so a build can be started live while someone
> watches the dashboard update.

---

## Accounts and passwords

`npm run db:seed` creates two accounts:

| Username | Role | Can |
|---|---|---|
| `owner` | `OWNER` | View everything; manage the catalog |
| `operator` | `OPERATOR` | Record work: start, shelve, resume, complete, item usage |

A `SUPERVISOR` role can do both.

The seeded passwords are **placeholders published in this repository**. Replace them:

```bash
npm run set-password -- owner
npm run set-password -- operator
```

The command prompts for the password with input hidden and never accepts it as an argument, so it cannot
end up in shell history. Minimum 12 characters.

For a fresh cloud database, set `SEED_OWNER_PASSWORD` and `SEED_OPERATOR_PASSWORD` instead, so the
accounts are never created weak in the first place.

**The server checks this at boot.** If any account still uses a placeholder password, it logs a warning —
and when `COOKIE_SECURE=true` (served over HTTPS, so reachable from outside), it **refuses to start**.

---

## Configuration

All configuration is environment variables. `.env.example` lists the development defaults.

### Server

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | — | Postgres connection string. Required. |
| `JWT_SECRET` | — | Signs session cookies. Required, 32+ characters, unique per environment. |
| `PORT` | `3000` | Port the server listens on. |
| `HOST` | `0.0.0.0` | Interface to bind. |
| `COOKIE_SECURE` | `false` | `true` whenever served over HTTPS. Also enables the placeholder-password refusal. |
| `SESSION_TTL` | `12h` | How long a sign-in lasts. |
| `FACTORY_TZ` | `Asia/Kolkata` | Where the working day starts, for "today" on the dashboard. |
| `CORS_ORIGIN` | `http://localhost:5173` | Only relevant when the screens are served by Vite in development. |

### Seeding on start (containers)

| Variable | Default | Purpose |
|---|---|---|
| `SEED_ON_BOOT` | `false` | Create belts and accounts if missing. Safe to leave on. |
| `SEED_DEMO_CATALOG` | `false` | Load the placeholder catalog. Never on a client's server. |
| `SEED_OWNER_PASSWORD` | placeholder | Password for a newly created `owner`. |
| `SEED_OPERATOR_PASSWORD` | placeholder | Password for a newly created `operator`. |

### Docker Compose and backups

| Variable | Default | Purpose |
|---|---|---|
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `fms` / dev value / `fms` | Database credentials. |
| `POSTGRES_PORT` | `5432` | Host port for Postgres. |
| `API_PORT` | `3000` | Host port for the server. Set `80` for a short LAN address. |
| `BACKUP_DIR` | `./backups` | Where backups are written. |
| `BACKUP_RETENTION_DAYS` | `14` | Older backups are pruned after a successful run. |
| `BACKUP_AT_HOUR` / `BACKUP_AT_MIN` | `20` / `30` | Nightly backup time, on the factory clock. |

---

## Testing

After installing FMS dependencies, configuring `.env` and generating Prisma, run `npm run check` for both TypeScript checks,
API unit tests, live board rendering and desktop rules. This needs neither PostgreSQL nor Electron.
Run `npm run board:test` for the desktop rules alone. The database suite follows below.


```bash
npm test
```

66 tests. They run against **real Postgres** in a separate `fms_test` database, created and migrated
automatically. Nothing is mocked: the belt rules live in database constraints, so a mocked store would pass
while production failed.

Covered: duration and working-day boundaries (asserted as absolute instants, so the suite passes the same
under any host timezone), status transitions, password hashing, login throttling, role boundaries, separate
sessions per screen, the full build lifecycle including `BELT_BUSY`, item usage, catalog and parts lists,
and dashboard tallies.

The test files share one database, so they run with `--test-concurrency=1`. Removing that flag makes them
overwrite each other's data.

Other checks:

```bash
npm run typecheck        # API
npm run typecheck:web    # screens
```

---

## API

JSON over HTTP, all under `/api`. Every request body is validated.

| Method | Route | Who | Notes |
|---|---|---|---|
| `POST` | `/api/auth/login` | anyone | Sets the session cookie |
| `POST` | `/api/auth/logout` | anyone | |
| `GET` | `/api/auth/me` | signed in | |
| `GET` | `/api/health` | anyone | For health checks |
| `GET` | `/api/dashboard` | signed in | The full floor snapshot |
| `GET` | `/api/belts` | signed in | Belts with their current build |
| `GET` | `/api/belts/:id` | signed in | Active builds, parts used, today's output, recent history |
| `GET` | `/api/builds` | signed in | History, filtered by belt, model, status and date range |
| `GET` | `/api/builds/:id` | signed in | Full status trail and parts used |
| `POST` | `/api/builds` | operator | Start a build |
| `POST` | `/api/builds/:id/pause` | operator | Shelve; frees the belt |
| `POST` | `/api/builds/:id/resume` | operator | `409 BELT_BUSY` if the belt is taken |
| `POST` | `/api/builds/:id/complete` | operator | Final |
| `PATCH` | `/api/builds/:id` | operator | Notes and quantities; refused once completed |
| `POST` | `/api/builds/:id/items` | operator | Record parts used |
| `GET` | `/api/catalog/models`, `/api/catalog/items` | signed in | `?includeInactive=true` for hidden entries |
| `POST`/`PATCH` | `/api/catalog/models`, `/api/catalog/items` | owner | Add, rename, hide or show |
| `PUT` | `/api/catalog/models/:id/bom` | owner | Replace a model's parts list in one go |

**Realtime:** Socket.IO at `/socket.io`, authenticated with the same session cookie. The server sends
`dashboard:snapshot` on connect and after every change.

**Sessions per screen:** the terminal and the dashboard hold separate cookies (`fms_session`,
`fms_board_session`), chosen by the `x-fms-surface` request header, so both can be signed in in the same
browser at once.

---

## Backups and restore

Backups run as a sidecar in the same Compose stack, so `docker compose up -d` is the whole setup — there is
no cron job for anyone on site to configure.

- Gzipped plain SQL, restorable with `psql` alone.
- One on start, then nightly at `BACKUP_AT_HOUR:BACKUP_AT_MIN` on the factory clock.
- Waits for Postgres to be ready, so a backup after a power cut doesn't fail on a database still starting.
- A failed run retries every 15 minutes rather than waiting a day. A failed or implausibly small dump is
  discarded, and old backups are never pruned after a failure.
- The backup container reports **unhealthy** in `docker compose ps` when the newest backup is over 26 hours
  old.

```bash
npm run backup:now     # take one now — do this before every update
npm run backup:list    # see what exists
ops/restore.sh backups/fms_YYYY-MM-DD_HHMM.sql.gz   # restore (asks you to type the database name)
```

**Test that restores work, not just that backups exist.** [`ops/RESTORE_DRILL.md`](ops/RESTORE_DRILL.md)
restores the latest backup into a throwaway database and checks both the data and that the belt constraints
still *enforce* — without touching the live database.

---

## Deployment

### On site

```bash
docker compose up -d --build
```

- Give the server a static IP or a DHCP reservation, so bookmarks survive a power cut.
- Set `API_PORT=80` for a short address like `http://192.168.1.50/`.
- Rotate both passwords before the machine is reachable from anywhere but the factory network.
- The TV needs its own small PC and a network switch — it is a separate screen, not a mirror of the operator's
  terminal. [`ops/KIOSK_SETUP.md`](ops/KIOSK_SETUP.md) covers the hardware, the Chromium kiosk autostart, and
  an on-site acceptance check.
- For remote support, use a mesh VPN such as Tailscale. Don't forward ports to the internet.

### Cloud demo — Render

`render.yaml` creates the web service and Postgres together from the same Docker image used on site. Step by
step, including the free tier's limits (it sleeps when idle; free databases are deleted after 30 days):
[`ops/DEPLOY_RENDER.md`](ops/DEPLOY_RENDER.md).

A Railway configuration (`railway.json`, [`ops/DEPLOY_RAILWAY.md`](ops/DEPLOY_RAILWAY.md)) is kept as an
equivalent alternative.

---

## Security

- Passwords hashed with scrypt, per-user salt, timing-safe comparison. An unknown username takes as long to
  reject as a wrong password.
- Sessions in httpOnly cookies; `Secure` when `COOKIE_SECURE=true`.
- Failed sign-ins throttled: 10 per address-and-account per 15 minutes. Successful sign-ins don't count, and
  a correct password clears the count, so a real operator is never locked out by their own typing.
- Roles enforced on the server for every write, not just hidden in the interface.
- The server refuses to start over HTTPS while placeholder passwords remain.
- No secrets in the repository: `.env` and `backups/` are ignored, and only `.env.example` is committed.

---

## Design decisions and known limits

- **Durations are raw wall-clock time**, shelved time included, matching the paper sheet this replaces. All
  duration maths goes through one helper (`apps/api/src/domain/duration.ts`). Every status change is
  recorded, so switching to active time later needs no data migration.
- **"Today" follows `FACTORY_TZ`, not the server clock.** Timestamps are stored in UTC and Postgres stays on
  UTC deliberately; putting the database on local time would shift database-generated timestamps by 5½ hours.
- **Changing a password does not sign anyone out.** Sessions are stateless JWTs. To end every session, rotate
  `JWT_SECRET`.
- **Sessions last 12 hours**, so the office TV needs signing in once a day.
- **One build record is one machine.** `targetQuantity` and `quantityCompleted` still exist in the schema and
  API but the screens don't use them.

---

## Things that will bite you

- **Prisma is pinned to exactly 7.10.0.** The CLI's update banner recommends a pre-release that breaks this
  project; `PRISMA_HIDE_UPDATE_MESSAGE=true` hides it. Don't follow it.
- **Use `npm ci`, not `npm install`, for anything you deploy.**
- **npm 12 blocks dependency install scripts by default.** Prisma's engine download is approved by version in
  `allowScripts` in `package.json`. Upgrading Prisma means approving the new version too.
- **`prisma generate` is a manual step**, not a postinstall hook, because Prisma's config needs
  `DATABASE_URL` and `npm ci` would fail on a machine without `.env`.
- **The generated Prisma client lives in `apps/api/generated/`,** next to `src/` and `dist/`. Moved inside
  `src/`, the compiled server fails at start with `ERR_MODULE_NOT_FOUND` even though typecheck and dev mode
  pass.
- **Don't remove `--test-concurrency=1`.** The test files share one database.

---

## Repository layout

```
desktop/beltboard/    standalone Electron app with its own lockfile and Windows installer
apps/
  api/
    prisma/              schema and migrations (belt constraints added by hand in the init migration)
    src/
      auth/              sessions, password hashing, login throttle, placeholder-password check
      domain/            build status transitions, duration and working-day rules
      realtime/          Socket.IO server and snapshot broadcast
      routes/            auth, belts, builds, catalog
      services/          dashboard snapshot
      seed*.ts           belts and accounts, demo catalog, demo scenario
      set-password.ts    password rotation command
      web.ts             serves the built screens
    tests/               66 tests against real Postgres
    Dockerfile
    docker-entrypoint.sh migrations and optional seeding on start
  web/
    src/
      operator/          terminal, build dialogs, catalog screen
      dashboard/         the TV view
      shared/            API client, live-updates hook, types
ops/
  backup.sh, restore.sh  backups and recovery
  RESTORE_DRILL.md       proving a backup restores
  KIOSK_SETUP.md         driving the office TV
  DEPLOY_RENDER.md       cloud demo
  DEPLOY_RAILWAY.md      alternative cloud demo
docker-compose.yml       database, server, backup sidecar
render.yaml, railway.json
PROJECT_BRIEF.md         the full design record: requirements, decisions, trade-offs
```

---

## Further reading

[`PROJECT_BRIEF.md`](PROJECT_BRIEF.md) is the project's design record — why it is built the way it is, every
bug worth remembering, and the decisions made with the client along the way. Read it before changing
anything structural.
