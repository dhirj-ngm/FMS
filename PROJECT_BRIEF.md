# Factory Floor Live Visibility & Data Logging System

Status: **In development** — build order steps 1–4 complete (schema, API + WebSocket, operator terminal, TV dashboard)
Last updated: 2026-09-07

## 1. Problem & Context

Client: small weighing-machine manufacturer, tier-2/3 location, ~10 assembly belts, each potentially
building a different machine spec at the same time depending on order mix. Today a senior engineer
tracks belt state on a paper hand sheet. This project digitizes that: live visibility for the owner,
persistent record-keeping for the business.

> **⚠️ REVISED 2026-09-07 — read this before §4, §4a and §17.** This brief was written assuming a
> strictly air-gapped site. That was an overstatement of what the client actually said. The firm
> requirement from the meeting was a **Cat6 run from the operator terminal to the owner's TV**; the
> "no internet at all" framing came from a later second-hand summary, not the client. The plan is now
> to **bring an internet connection to the site**, which makes iterative delivery and remote support
> realistic. Sections written under the air-gapped assumption are kept for the reasoning they contain,
> but §18 supersedes them where they conflict.

Site constraints: wired LAN between terminal, server and TV; one on-site always-on server (the client
already has one); UPS present. Internet is now expected to be available, but **the system is designed to
run entirely on the LAN and must keep working when that connection drops** — see §18.

## 2. Physical Topology

| Location | Device | Role |
|---|---|---|
| Workshop floor | Operator/senior engineer's PC | Data-entry terminal (creates/edits build records) |
| Owner's office | Owner's laptop | HDMI-plugs into TV for unrelated work (invoices, Tally) — **not part of this system** |
| Owner's office | Mini PC (always-on) | Drives TV via kiosk-mode browser, reads live dashboard over LAN |
| Server room / wherever | Mini PC or existing server | Hosts backend API + Postgres, single source of truth |

Ethernet LAN connects all three roles. Bluetooth ruled out (industrial RF noise). No wifi anywhere in the design.

## 3. Data Model — Working Sketch

Not final — schema is expected to evolve (iterative delivery is an explicit requirement). Starting shape:

- **User** — id, name, username, password hash, role (`operator` | `owner` | future `supervisor`)
- **Belt** — id, label/number (fixed set of ~10, but shouldn't be hardcoded — configurable)
- **MachineSpec / Model** — *(depends on answer to Q2 below — may or may not exist as a real table)*
- **BuildRecord** — id, belt_id, machine_spec (structured or free text — TBD), status, started_at,
  paused_at/resumed_at events, completed_at, count fields, created_by (operator), timestamps
- **BuildStatus enum** — `in_progress` | `paused` | `completed`
- **ItemUsage** — (depends on Q2) either FK rows into a master Item table, or free-text/quantity pairs per BuildRecord
- **StatusEvent / AuditLog** (likely needed) — every status transition timestamped, so "how long has this
  been running" and "how long was it paused" are derivable from events rather than a single mutable field

All writes are immediate + transactional — status is a field, never a "held until save" draft state.

## 4. Key Risks / Things I Want to Flag Before We Design

1. **Single point of failure**: one server runs both API and DB. If it goes down, the operator can't log
   anything *and* the TV goes blank. Given UPS is present, worth deciding what "acceptable downtime" looks
   like and whether the operator needs any fallback (even "write it on paper, backfill later" is a valid
   answer — just needs to be a decision, not an accident).
2. **UPS runtime vs graceful shutdown**: if the UPS gives you enough runtime, add a script that triggers
   a clean DB/OS shutdown before battery dies, rather than betting solely on Postgres crash-recovery.
3. **No internet = no automatic Docker pulls, no NTP, no cloud auth**. All of these need an explicit
   local-only plan (offline image delivery, server-as-time-authority, local user/pass auth). This is a
   deployment-model decision, not a coding detail — flagged as Q4 below.
4. **Backup destination**: "external drive or owner's laptop" — the laptop isn't always physically present/
   connected. Recommend: automated nightly dump to a local external USB drive attached to the server as
   primary, with an optional manual/periodic copy to the laptop as secondary. Restore should be a documented,
   tested runbook, not just a cron job that's assumed to work.
5. **Elapsed-time semantics**: "how long it's been running" needs a precise definition once paused status
   exists (Q3 below) — otherwise the dashboard and the DB will disagree about what "running time" means.
6. **Update/patch delivery post-launch**: iterative delivery means you'll ship changes after go-live. Since
   there's no internet on-site, decide now how updates get applied (USB stick + a deploy script run by
   the senior engineer or a periodic site visit) — bolting this on later is painful.
7. **Dev/staging vs the single production box**: you'll develop off-site with internet access; the site
   itself is effectively prod-only. Worth deciding whether you need a second identical (or virtualized)
   environment to rehearse deploys before touching the real server.

## 4a. Decisions Locked So Far

- **Data entry**: pure manual entry — operator picks belt + machine spec from a form, no barcode/RFID
  hardware in v1.
- **Items/BOM**: fixed catalog of machine models with predefined BOM — confirmed real. **Real catalog/
  form-sheet data is being deliberately withheld by the client for now.** In the first round of talks
  they said what's already been shared is sufficient to start, and asked for a working plan; the actual
  BOM/model data will only be handed over once V1.0 is demoed and the pipeline earns their confidence.
  Implication: build the catalog module (Model / Item / BOM tables) as schema-correct and data-agnostic,
  seeded with realistic **placeholder** models/items for the demo — not free text, not hardcoded to
  anything resembling their real product line. Swapping in the real catalog later should be a data-import
  task (seed script or a simple admin UI), never a schema change. This is the one deliberately "demo/
  iterable" module in an otherwise real, production-intended V1 — belts, status lifecycle, dashboard,
  auth, and backups are being built for real use, not as a mockup.
  - Placeholder dataset: to be invented by me (assembly-line context — floor receives components, then
    assembles/machines them into finished weighing machines via manual + machine engineering steps).
    Obviously-fake naming (e.g. "Sample Model X") so it's never mistaken for the client's real product line.
    I'll confirm the actual invented dataset with you once we're in that build phase, not before.
  - Catalog editing: a minimal **admin UI** for adding/editing models, items, and BOM entries — not just a
    seed script. Doubles as a good "the pipeline makes sense" artifact for the stakeholder demo, and means
    the real catalog can be entered without a dev cycle once the client hands it over.
- **Elapsed time**: raw wall-clock time since a build first started (paused time is *not* subtracted).
  Simpler, matches the existing hand-sheet mental model. Pause/resume events should still be timestamped
  and stored even though they don't affect the displayed duration — cheap to capture now, useful later if
  this decision changes.
  - ⚠️ **REVISIT PLANNED — this is an interim choice, not the final one.** Raw wall-clock is what V1 ships
    with, but we expect to switch to net active time (excluding paused periods) in a later phase. Nothing
    in the DB blocks that: `build_status_events` already records every transition with `occurredAt`, so
    net active time is fully derivable retroactively for records created before the switch — no backfill
    or migration of historical data needed. When changing it, the work is (a) a duration helper on the
    API side, (b) the dashboard label, and (c) deciding whether history should re-render with the new
    definition or stay as-displayed. **Do not let any code depend on `startedAt` as the sole duration
    source** — always compute duration through one shared helper so this swap stays a one-place change.
- **Offline deploy**: local air-gapped mirror — a LAN-local registry/package mirror on-site rather than
  USB-transfer of images per deploy. More upfront setup, but makes ongoing updates repeatable without
  physically carrying drives around. Needs its own design pass (what's mirrored, how it's kept in sync,
  who's responsible for updating it) before build starts.

## 5. Open Questions (running list — beyond the 4 asked directly)

- ~~Belt reassignment~~ — **resolved**: a belt cannot switch model mid-build; it must reach
  `completed` or `paused` before starting a new build. Confirmed separately: this is unrelated to the
  10 belts running *different* models *simultaneously* — that's the normal operating mode and not in
  question. Practically: **at most one `IN_PROGRESS` BuildRecord per belt** — a `PAUSED` build is shelved
  (waiting on a missing component) and *releases* the belt, so it does not block a new build from starting.
  A useful side effect: resuming a paused build correctly fails if another build has since taken the belt.
  Enforced by a DB partial unique index, not just app logic.
- **Customer / order reference — ASK THE CLIENT.** During the first hands-on test of the operator
  terminal, the free-text Notes field was used to record `company - Micon`, i.e. the customer a build
  is for. If builds routinely belong to a named customer or order, that belongs in its own field on
  `build_records`, not in Notes: free text can't be filtered, grouped, or counted, which directly
  undercuts the owner's "look back on past records" goal. Deliberately deferred rather than guessed —
  the client may already track orders in Tally, in which case the useful thing is a reference number
  that links the two rather than a duplicate customer list. Cheap to add now (one migration and a
  form field); much more disruptive after go-live once history exists without it. V1 keeps Notes as
  free text in the meantime.
- Reporting: what does "look back on past records" need concretely — filter by date/belt/model/operator?
  Exportable (CSV/Excel/PDF)? Printable?
- Alerting: does the owner want visual flags for e.g. "paused too long" / "no belt activity", or is status
  display alone sufficient for v1?
- Dashboard device specifics: OS + browser for the kiosk mini PC (affects deployment scripting)?
- Number of simultaneous data-entry terminals now and in the future (one senior engineer only, or will
  operators eventually enter from multiple points)?
- Data retention: any need to prune/archive old records, or keep everything indefinitely (likely fine at
  this scale)?
- Team/timeline: solo build (you + me), or others involved? Any target go-live date driving scope for v1?

## 6. Architecture (as proposed, agreed baseline)

Modular monolith — Node.js/TypeScript (Fastify/Express) + Socket.io + PostgreSQL/Prisma + React/Vite
(two entry points: operator UI, TV dashboard UI) + PM2/systemd + Docker Compose + scheduled nightly
backup job. This is a sound fit for the scale (10 belts, one site, one DB) — no reason to reach for
microservices here.

## 7. Suggested Build Order

1. Schema + migrations (belts, build records, status lifecycle, users)
2. API + WebSocket layer
3. Operator entry UI
4. TV dashboard UI (read-mostly, simplest, do last, most demo-friendly)

Backup job, auth hardening, and the offline-deploy pipeline should be built alongside step 1–2, not
bolted on at the end, since they're infrastructural rather than feature work.

## 8. Tooling, Pinning & Reproducibility

Two toolchain hazards were hit during setup. Both are fixed; this section records *why*, so nobody
"helpfully" undoes them later.

### 8.1 Prisma is pinned to exact 7.10.0 — do NOT follow the CLI's upgrade banner

At time of setup, the `prisma` package's npm `latest` tag points at **`8.0.0-rc.13`** (a release
candidate) while `@prisma/client`'s `latest` is the stable **`7.10.0`**. A plain `npm i prisma` therefore
installs a pre-release CLI mismatched against a stable client.

Worse, the Prisma CLI prints an "update available" banner on every migrate command that explicitly
instructs you to run `npm i prisma@latest` — i.e. the banner advertises the exact command that breaks
the project.

Mitigations in place:
- Both `prisma` and `@prisma/client` pinned to **exact** `7.10.0` (no caret) in `package.json`.
- `prisma` is declared in exactly one place (the workspace root) so the two can't drift.
- `PRISMA_HIDE_UPDATE_MESSAGE=true` in `.env` suppresses the misleading banner.
- `save-exact=true` in `.npmrc` so future `npm install <pkg>` writes exact versions repo-wide.

**Rule: do not upgrade Prisma until 8.x is generally available**, and when you do, move `prisma` and
`@prisma/client` together in the same commit and re-run the constraint tests.

### 8.2 npm 12 blocks dependency install scripts by default

npm 12 refuses to run dependency lifecycle scripts unless they're allow-listed. Prisma's
`@prisma/engines` postinstall is what fetches the schema/query engine binaries, so with it blocked the
CLI silently installs but cannot run.

Fixed via the version-keyed `allowScripts` block in the root `package.json`:

```json
"allowScripts": {
  "prisma@7.10.0": true,
  "@prisma/engines@7.10.0": true,
  "esbuild@0.28.2": true
}
```

Verified by wiping `node_modules` and running `npm ci` from scratch: scripts run, engines land, and
`prisma migrate status` succeeds.

Two consequences to remember:
- These keys are **version-pinned**. Bumping any of these packages requires re-approving the new version
  (`npm install-scripts approve <pkg>`) or its scripts will be silently blocked again.
- Approving scripts is a supply-chain trust decision. Only these three are approved, deliberately.

### 8.3 Install/deploy rules

- **Use `npm ci`, never `npm install`, for deploys.** `npm ci` installs exactly what the committed
  `package-lock.json` specifies. `package-lock.json` is committed for this reason.
- **The generated Prisma client lives at `apps/api/generated/`, deliberately a sibling of `src/` and
  `dist/` — not inside `src/`.** `tsc` only emits `.ts` files, so a client generated under `src/` never
  reaches `dist/` and the compiled server dies at startup with `ERR_MODULE_NOT_FOUND` (hit during step 2;
  it passes typecheck and dev mode, and only fails once you run the built artifact). As a sibling, the
  import `../generated/prisma/index.js` resolves identically from `src/db.ts` and `dist/db.js`, so no
  build-time copy step is needed. Don't move it back under `src/`.
- **`prisma generate` is an explicit step**, not a postinstall hook. It's deliberately not automatic
  because `prisma.config.ts` requires `DATABASE_URL` to resolve, which would make `npm ci` fail on any
  machine that hasn't created `.env` yet. The Dockerfile must run `prisma generate` explicitly at build
  time. The generated client (`apps/api/src/generated/`) is gitignored — it is a build artifact.
- **Air-gapped constraint**: Prisma's postinstall downloads engine binaries from the internet. The
  on-site server has none, so `npm ci` must never be the on-site install path. Images are built on a
  machine *with* internet and delivered via the LAN mirror (see §4a), which bakes the engines into the
  image. The mini PC only pulls images — it never resolves npm packages.

### 8.4 Local setup, from a fresh clone

```bash
cp .env.example .env      # required before any prisma command
npm ci
docker compose up -d db
npm run db:deploy         # apply existing migrations (use db:migrate to author new ones)
npm run db:generate
```

## 9. API Surface (step 2)

Modular monolith: Fastify 5 + Socket.IO 4, session cookie auth, Zod-validated requests, all writes
transactional. Roles: `OPERATOR` (+`SUPERVISOR`) records work; `OWNER` views and manages the catalog.

| Method | Route | Role | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | public | Sets httpOnly session cookie |
| POST | `/api/auth/logout` | public | |
| GET | `/api/auth/me` | any | |
| GET | `/api/health` | public | For process supervision / uptime checks |
| GET | `/api/dashboard` | any | Full TV snapshot |
| GET | `/api/belts` | any | Belt list with current build |
| GET | `/api/belts/:id` | any | Drill-down: active builds, item usage, today's tally, recent history |
| GET | `/api/builds` | any | History, filterable by belt/model/status/date, paginated |
| GET | `/api/builds/:id` | any | Detail incl. full status-event trail and item usage |
| POST | `/api/builds` | operator | Start a build |
| POST | `/api/builds/:id/pause` | operator | Shelve; frees the belt |
| POST | `/api/builds/:id/resume` | operator | 409 if the belt is occupied |
| POST | `/api/builds/:id/complete` | operator | Terminal |
| PATCH | `/api/builds/:id` | operator | Quantity/target/notes; rejected once completed |
| POST | `/api/builds/:id/items` | operator | Record item usage |
| GET/POST/PATCH | `/api/catalog/models`, `/api/catalog/items` | read: any, write: owner | Admin-UI backing |
| PUT | `/api/catalog/models/:id/bom` | owner | Replaces a model's BOM atomically |

**Realtime**: clients authenticate with the same session cookie during the Socket.IO handshake
(unauthenticated sockets are refused). On connect the server pushes `dashboard:snapshot`, and every
mutation rebroadcasts the full snapshot. Recomputing the whole snapshot is deliberate — at ~10 belts
it's cheap, and it stops the TV from drifting out of sync after a partial update or a reconnect.

**Auth choices**: passwords use `node:crypto` scrypt with per-user salts and timing-safe comparison —
no native module to compile, which keeps the air-gapped Docker build simple. Login runs a verification
even when the username doesn't exist, so a bad username and a bad password take similar time.

### Verified in step 2

- 20 HTTP checks: auth boundaries (401/403 for wrong password, no cookie, operator-writing-catalog,
  owner-starting-builds), the full lifecycle, `BELT_BUSY` 409s on double-start and on resume-while-
  occupied, terminal-state rejection, and validation errors.
- 4 realtime checks: unauthenticated socket refused, snapshot on connect, mutation broadcast, and
  belt returning to idle with today's tally updated.
- Compiled (`dist/`) artifact boots and serves — not just `tsx` dev mode.

### Known gaps to close before go-live

- Seeded accounts use placeholder passwords (`change-me-*`) and must be rotated.
- No automated test suite yet — the above were driven by scripts, not committed tests.
- Rate limiting on `/api/auth/login` not yet added.

## 10. Tests

`npm test` — 48 tests, Node's built-in runner (no test framework dependency, which keeps the
air-gapped image lean). Integration tests run against **real Postgres in a separate `fms_test`
database**, created and migrated automatically by `npm run test:db`. They are not mocked: the belt
lifecycle rules live in database constraints, so a mocked store would pass while production failed.

Coverage: duration semantics (including the deliberate "paused time counts" V1 behaviour), status
transition rules, password hashing, auth boundaries and role separation, the full build lifecycle
including `BELT_BUSY` conflicts, item usage, catalog/BOM handling, and dashboard tallies.

Test files share one database, so the runner is pinned to `--test-concurrency=1`. Removing that flag
makes the suites clobber each other's fixtures.

The suite was checked against a deliberate regression (making `COMPLETED` non-terminal): 3 tests
failed at both unit and integration level, confirming it detects real breakage rather than just passing.

## 11. Containerisation

`docker compose up -d` runs the whole stack. `apps/api/Dockerfile` is a multi-stage build on
`node:26-bookworm-slim`, running as the non-root `node` user under `tini`.

Notes worth keeping:
- **Debian, not Alpine** — Prisma's engines are glibc/openssl-3 builds; musl variants invite runtime
  surprises on a machine nobody can easily debug once it's on the factory floor.
- **`openssl` is installed explicitly.** Without it Prisma warns it cannot detect the libssl version
  and silently falls back to an openssl-1.1.x engine.
- **`prisma generate` runs with a placeholder `DATABASE_URL`** at build time. The config resolves the
  variable eagerly even though `generate` never opens a connection; the real URL comes from the
  environment at runtime.
- **Migrations run on every boot** via `docker-entrypoint.sh` (`prisma migrate deploy`, a no-op when
  current). Nobody is going to SSH in after a power cut to run them by hand.
- `JWT_SECRET` has no default in compose — the stack refuses to start without one, rather than
  quietly booting with a guessable key.

Verified: image builds, stack boots healthy, the full HTTP flow behaves identically to the host run,
SIGTERM shuts down cleanly in ~1s with exit code 0 (graceful shutdown, not a force-kill), and killing
the Node process auto-restarts the container back to healthy (`RestartCount` 0 → 1).

Still open for deployment: no `docker save`/registry-mirror pipeline yet, no backup sidecar, and the
seeded placeholder passwords still need rotating.

## 12. Operator Terminal (step 3)

`apps/web` — React 19 + Vite 8, one codebase with two entry points (`index.html` → operator
terminal, `dashboard.html` → TV dashboard, built in step 4). Run with `npm run dev:web`.

Dev serves through a Vite proxy to the API rather than enabling CORS, so the session cookie behaves
in development exactly as it will in production, where both come off the one on-site server.

**Design decisions for a workshop floor**, not a desk:
- 48px minimum touch targets and 17px base text — used standing, at arm's length, sometimes gloved.
- Dark high-contrast palette; belt state is carried by colour *and* a text badge, so it survives a
  glance and doesn't depend on colour vision.
- One screen shows all belts. Starting or updating a build is a single tap from that screen — no
  navigation, no nested menus.
- Completing a build asks for confirmation, because the API refuses every later edit and a mis-tap
  would otherwise cost a run.
- Elapsed time ticks client-side between snapshots so the display never looks frozen, but the value
  still originates from the API's duration definition.
- The UI disables actions the signed-in role can't perform, and the API independently refuses them —
  verified, so the disabled button is a convenience rather than the control.

### Placeholder catalog

`npm run db:seed:demo` loads the invented catalog: 3 models (Bench Scale 30kg, Platform Scale 500kg,
Weighbridge 10T) sharing 14 components with per-model BOMs. Deliberately a **separate** script from
`db:seed`, so a real deployment cannot pick it up by accident. Names are generic and unprefixed by
request; the separation, not the naming, is what keeps it out of production.

### Verified in step 3

18 UI-contract checks against the running stack, asserting every field the components read and
walking the full operator flow (login → start → count → item usage → shelve → resume → complete →
belt returns to idle with today's tally updated), plus confirming the API refuses an owner's write
independently of the UI.

**Not yet verified: the UI has not been opened in a browser.** Layout, rendering, and live socket
updates in the page are unconfirmed — the checks above prove the data contract, not the visuals.

## 13. TV Dashboard (step 4)

`apps/web` second entry point (`dashboard.html` → `npm run dev:web`, then /dashboard.html). Read-only;
shares the same socket hook and API client as the operator terminal, so there is no second copy of the
live-update logic to drift.

**Built for a wall, not a desk:**
- All sizing is in `vw` units, so the same build is legible on a 32" monitor and a 65" TV without
  per-device tuning. 5×2 grid fits ten belts on one 16:9 screen with no scrolling.
- Each tile leads with elapsed time at ~2.5vw — the number the owner glances for from across a room.
- Belt state is carried by a coloured top edge *and* a text badge, as on the terminal.
- Clicking a belt opens a detail panel (items used on the current run, what finished today). It
  **closes itself after 60 seconds** — a click-in on a wall display is nobody's session, and the
  default state should be the floor overview.
- The panel re-fetches every 10s while open, so nobody reads a frozen number off the wall.
- The connection dot pulses when disconnected, so a dead link is visible from a distance rather than
  silently showing stale data.

### Bug caught during step 4

`activeBuilds` returns the running build *and* any shelved ones, oldest first. A belt that was shelved
and then restarted therefore lists the shelved build **first**, so reading `activeBuilds[0]` labelled a
shelved build as "running". Now selected by status rather than position, and shelved builds are shown
separately. Found only because the demo data included a shelve-then-restart on the same belt — the
exact scenario the client will hit routinely.

### Deployment gap: the kiosk session

`SESSION_TTL` defaults to **12h**, so the always-on dashboard PC will eventually drop to a login form
on the owner's TV until somebody signs it in again. That is not acceptable for an unattended wall
display. Options, to decide before go-live:
1. A dedicated read-only display account with a long `SESSION_TTL` (simple; the credential lives on the
   kiosk machine, which is inside the locked office on a LAN with no internet).
2. Bind the dashboard to the kiosk machine's IP and skip auth for that origin (no stored credential,
   but a weaker boundary).
3. Keep 12h and accept a daily manual sign-in (rejected — defeats the point of an always-on display).

Option 1 is the recommendation; not yet implemented.

**Not verified: neither UI has been opened in a browser by me** — no browser automation in this
environment. Data contracts, module transforms, typechecking and production builds are verified;
rendering and live repaint are not.

## 14. One build record = one product (revision after first demo run)

Removed the order-quantity field from the start form and the units-completed stepper from the build
dialog. **Client feedback, and it reflects how the floor actually works:** nobody knows the belt's
target at the start of a run, and the operator doesn't count up during one. A product is either
finished (Complete) or set aside (Shelve), and then the next entry begins.

So a build record now represents a single product. The day's output is the number of *completed build
records*, not a summed quantity — `totals.buildsCompletedToday` is what both UIs display.

`quantityCompleted` and `targetQuantity` remain on `build_records` and in the API, unused by the UI.
Left in place rather than migrated away: the columns cost nothing, and batch quantities are a plausible
V2 topic alongside the admin form designer. If V2 confirms they aren't wanted, drop them then.

## 15. Owner terminal vs dashboard — V2 scope

The operator terminal and the TV dashboard currently show the owner the same information, which is
fine for the first presentation. What the admin side actually needs, and does **not** have yet, is the
ability to **design the entry forms the operator fills in** — deferred to V2 by agreement. That pairs
naturally with the catalog admin UI (§4a) and the customer/order-reference question (§5), since all
three are about the client shaping their own data capture once they've seen V1 work.

## 16. Stakeholder demo (V1 presentation)

Remote presentation. Agreed approach: **screen-share only** — the app runs on the developer's machine
and the stakeholder watches. Nothing is installed on their side. Installing the stack on the
stakeholder's machine for a demo was rejected: it is almost certainly Windows, this stack is
Linux-tested, and a half-configured Docker Desktop failing mid-call costs more than the demo is worth.

A phone/tablet APK was also rejected — and not on effort grounds. This is a web UI *plus* a Node server
*plus* Postgres; an APK cannot contain the server, so it would only ever be a browser pointed at a URL
that does not exist on their network. It would also misrepresent the product, which is a kiosk browser
on a mini PC and a terminal on the floor, on a LAN with no internet.

**Worth saying out loud during the demo:** the internet is only involved because the presentation is
remote. The delivered system runs entirely on their LAN — no outage risk, no subscription, no data
leaving the building. A stakeholder watching an online demo will otherwise assume the opposite.

- `npm run db:seed:scenario` resets the floor to a believable half-day: 5 belts running with varied
  elapsed times, 1 shelved build ("waiting on 500kg load cells — stock ran out"), 7 finished today.
  Belts 6, 7, 9 and 10 are left idle **on purpose** so a build can be started live during the call and
  the dashboard seen updating in real time — the moment that proves it is not a mockup.
- Demo-only. It truncates all build records first, so it must never be pointed at the live site.
- Run the demo on Docker, not `dev:api` — it is the real artifact, and a file-watcher restart mid-call
  looks bad. Remember `docker compose build api` after any code change.
- Rotate the `change-me-*` passwords before showing the login screen on a shared display.

Hands-on access for the stakeholder is planned **after** the presentation, not during — see §17.

## 17. Delivery & shipping to site

There is no download link for an air-gapped factory. The software arrives physically, or someone
carries it in. Decisions so far:

- **Server hardware: the client already has one.** This removes the "ship a pre-configured mini PC"
  option, which was otherwise the lowest-risk path, and replaces it with a dependency on a machine
  nobody on this project has seen yet.
- **Updates: ask the client whether a temporary phone hotspot during a maintenance window is
  acceptable.** If yes, iterative delivery becomes viable without giving the site permanent internet,
  and support stops requiring a courier or a trip. This is a common compromise and worth asking early,
  because the answer shapes the whole support model.

### ⚠️ Blocking unknown: what is that server?

The deployment path cannot be planned until this is answered. **Ask before committing to any date:**

1. **OS and version?** Windows Server, or Linux, and which? This decides everything below.
2. **What else runs on it already?** If it hosts Tally, accounts, or a file share, installing Docker on
   a business-critical box is a real risk. A dedicated machine may be safer even though one exists.
3. **Can Docker be installed?** On Windows this means Docker Desktop (WSL2, admin rights, and a licence
   check — free for a company this size, but confirm) or a switch to a native Node + Postgres install,
   which is a different delivery path entirely. On an older Linux, installing Docker normally wants
   internet, which the site does not have — packages may need carrying in too.
4. **Specs and free disk?** The stack is light, but Postgres plus nightly backups need headroom.
5. **Does it come back up by itself after a power cut?** A BIOS "restore on AC power loss" setting.
   `restart: unless-stopped` is worthless if the machine never powers on again.
6. **Is it on the UPS?** And how much runtime does the UPS actually give?
7. **Static IP?** The operator terminal and the TV both need a fixed address to point at.
8. **Who administers it, and is there an admin password?** Needed on the day, not discovered on the day.
9. **Can an external USB drive stay attached** for nightly backups?

### Handover, whenever it happens

What travels matters as much as how: a one-page runbook (restart, restore, what to do if the TV is
blank), rotated credentials, a **tested** restore — not an assumed one — and the senior engineer
trained on the terminal.

### Revisiting the "local air-gapped mirror" decision (§4a)

Now that the system is built, that choice looks over-engineered for a **single** server. A registry
mirror is another service to maintain on a machine nobody administers, and images still have to reach
it by USB. `docker save` → USB → `docker load`, plus a one-command update script, has fewer moving
parts and fails more visibly. A mirror only earns its keep across many machines. **Recommend switching
to the USB image kit** unless the client turns out to have more machines in scope.

## 18. Revised connectivity plan (supersedes the air-gapped assumptions)

**What actually changed:** the client never stated a hard "no internet" requirement. Their firm ask was
a Cat6 run from the operator terminal to the owner's TV. The air-gapped framing came from a second-hand
summary. An internet connection is now planned for the site.

### The rule this must not break

**Internet is a maintenance channel, not a dependency.** The server, terminal and TV talk to each other
over the LAN and must keep working with the router unplugged. In a tier-2/3 location the line *will*
drop, and on that day the operator still has to record builds and the owner's TV still has to be live.
Nothing in the stack may reach the public internet to serve a request — no CDN fonts, no external APIs,
no cloud auth. It is built that way today; keep it that way.

Also: WiFi for internet access in the office is fine, but **WiFi is not the transport for the
terminals**. The terminal, server and TV stay wired, for the same industrial-RF reason Bluetooth was
ruled out at the start.

### What genuinely gets easier

- **Updates**: no courier, no USB. This is what makes iterative delivery after go-live actually viable.
- **Remote support**: fixes without a site visit.
- **Time sync**: NTP works, so timestamps stay honest without the server being the sole clock authority.
- **Off-site backup copies** become possible as a second line of defence (the local drive stays primary).

### Remote access: mesh VPN, not port forwarding

**Decision: a mesh VPN (Tailscale or equivalent) on the server.** Reachable from anywhere, no open
ports, no router configuration, nothing exposed to the public internet, and free at this scale.

**Port forwarding was rejected.** Opening a port would put the machine on the public internet — and
today it runs plain HTTP with placeholder passwords. That combination is indefensible.

### Security work this makes non-optional

Under the air-gapped assumption these were tidy-ups. With connectivity they are prerequisites:

1. **Rotate the `change-me-*` passwords.** Now a real exposure, not a theoretical one.
2. **Rate-limit `/api/auth/login`** (listed as a gap in §9, still not done).
3. **Keep `COOKIE_SECURE=false` only while strictly LAN-HTTP.** If the UI is ever reached over anything
   but the local network, it needs HTTPS and `COOKIE_SECURE=true`.
4. **Do not enable unattended auto-updates.** Updates stay deliberate; an unattended upgrade that breaks
   the floor at 6am is worse than a delayed fix.

### Superseded

- The **local air-gapped registry mirror** (§4a) is dropped. With connectivity, images can be pulled
  normally; without it, `docker save` → USB remains the fallback. Either way the mirror was
  over-engineered for one server.
- §17's USB-kit and courier logistics become the **contingency** path rather than the primary one.

### Still to confirm with the client

- ~~**What is the Cat6 run for?**~~ **RESOLVED 2026-09-08 — it must be networking.** See
  `ops/KIOSK_SETUP.md`. The dashboard is a separate client of the server, not a copy of the operator's
  screen: it redraws because the data changed, not because pixels travelled from the floor. A screen
  extender would put the operator's terminal — Start and Complete buttons included — on the owner's
  wall, which the brief explicitly ruled out. **The office mini PC and a network switch are both
  required, and a client picturing an extender has budgeted for neither. Raise it before quoting.**
  Original wording follows.
- **What is the Cat6 run for?** Almost certainly networking, but confirm — read literally, "a cable from
  the terminal to the TV" could describe an HDMI-over-Cat6 extender, i.e. mirroring the operator's
  screen. The original brief explicitly said the TV is *not* a mirror, and the dashboard as built is a
  separate view on its own mini PC. Confirm there is a **network switch** in that run and that a
  **mini PC for the office is budgeted**, because a screen-extender mental model implies neither.
- Who provides and pays for the internet connection, and what happens if it lapses.
- The server survey in §17 is still unanswered and still blocking.

## 19. Deployment gaps closed (2026-09-08)

Three things stood between "runs on a developer machine" and "installable". All three are now done.

### 19.1 The API serves the UI

Until now `docker compose up` produced an API and a database and **no screens**. The UI only worked
because Vite was serving it and proxying `/api` — and Vite is a development tool that is not in the
deployment. The container was never able to show anybody anything.

`apps/api/src/web.ts` now serves `apps/web/dist` from the API process: one origin, one port, which is
what the session cookie already assumed. Registered from `index.ts` rather than `buildServer()`, so the
test suite still exercises the API alone and never depends on a built UI.

- Fingerprinted assets are cached `immutable`; HTML is `no-cache`, or the wall display keeps running a
  stale build after an update with nobody there to press reload.
- Unknown paths now return a 404 page naming both entry points. Previously `dashboard.html.` (with the
  trailing dot) fell through to the operator terminal and silently showed the wrong screen — which is
  exactly how it was first missed.
- The Dockerfile builds `@fms/web` and copies only `dist` into the runtime; React and Vite are not in
  the shipped image.

### 19.2 The working day is configuration, not the host clock

Timestamps are stored as `TIMESTAMP(3)` — no zone. `startOfToday()` previously used the *process*
timezone, so it was correct on a developer machine in IST and wrong in a container, which defaults to
UTC: the day would have rolled over at **05:30 IST** and the morning's output would have been filed
against the previous date.

It now takes the boundary from `FACTORY_TZ` (default `Asia/Kolkata`), computed with `Intl` so it does
not care what the host clock says. Invalid zones fail at boot rather than silently falling back.

**Postgres is deliberately left on UTC.** Setting `TZ` on the database container would make
`CURRENT_TIMESTAMP` write local wall-clock into columns the application reads back as UTC, shifting
every DB-defaulted timestamp by 5h30. The API owns the boundary; the database stores instants.

The old test asserted `getHours() === 0`, which read the host clock and so passed in IST while proving
nothing. Replaced with absolute-instant assertions plus a small-hours case; the suite now passes
identically under `TZ=Asia/Kolkata`, `TZ=UTC` and `TZ=America/New_York`.

### 19.3 Backups

`ops/backup.sh` runs as a sidecar on the same compose stack — not a host cron job, because the site has
no ops staff and `docker compose up -d` has to be the entire story. It reuses `postgres:17-alpine`,
already on the machine, so there is nothing extra to carry in.

- Plain gzipped SQL, restorable with `psql` alone, by someone working from a phone call.
- Runs once on boot (a backup system that has never run is not a backup system), then daily at
  `BACKUP_AT_HOUR:BACKUP_AT_MIN` on the factory clock; 14 days retained by default.
- A dump that fails or comes back implausibly small is discarded rather than left to be mistaken for a
  backup, and previous backups are never pruned when a run fails.
- `npm run backup:now` takes one deliberately — do this before every update.
- `ops/restore.sh` restores one, with a typed confirmation.

**Verified:** the dump contains all 9 tables, correct row counts, and — the part that matters — both
hand-written guarantees: the `build_records_one_in_progress_per_belt` partial unique index and the
`completedAt` CHECK. A dump that lost those would restore data into a database that no longer protects
itself.

**Not yet verified: an actual end-to-end restore.** It needs to create and drop a scratch database, and
that is worth doing as a deliberate drill rather than in passing. Until it is done, treat the backups as
untested. This is the next thing to close.

### 19.4 Dependency advisories

`npm audit` reported 5 high-severity advisories reaching the **production** image: Prisma 7 declares the
CLI as a peer dependency of `@prisma/client`, so `npm ci --omit=dev` still installs it — and with it
Prisma Studio's chart libraries and a MySQL driver we never load. npm's suggested fix was downgrading
Prisma to 6.19.3, which we will not do (§8.1).

Pinned instead via `overrides`: `mysql2@3.24.4`, `lodash@4.18.1`, `deepmerge-ts@8.0.2`. Now 0
vulnerabilities, with `prisma generate`, `migrate status` and all 52 tests confirmed still working —
`deepmerge-ts` was a major bump inside `@prisma/config`, so that check was not a formality.

## 20. Security pass (2026-09-08)

Under the air-gapped assumption these were tidy-ups. §18 made them prerequisites, and a public demo URL
(§21) makes them non-negotiable.

### 20.1 Failed sign-ins are throttled

`apps/api/src/auth/loginThrottle.ts`. Ten failures per address-and-account pair in fifteen minutes,
then a `429` with `retry-after`.

**Not `@fastify/rate-limit`, and the reason matters.** That plugin counts every request to the route, so
a legitimate user signing in normally spends the same budget as someone guessing. It was tried first and
promptly locked the *test suite* out of its own fixtures — which is precisely the failure an operator
would have hit on the floor. The throttle here counts only failures, and a correct password clears the
counter, because it proves the attempts were the real user all along.

Keyed on address **and** username: on site every terminal shares one LAN, and over the VPN they may
share a single address, so keying on address alone would let an attack on the owner's account lock the
floor out of recording work. Usernames are lowercased so casing cannot buy extra attempts, and the map
is bounded so a spray of invented usernames cannot grow it without limit.

In-memory rather than Redis: one server, one process. A restart clearing the counters is an acceptable
trade for not putting a second datastore on a factory floor.

Ten in fifteen minutes is deliberately generous. This exists to stop unattended guessing, not to punish
an operator fumbling a password at the start of a shift.

### 20.2 Passwords can actually be rotated

`npm run set-password -- <username>`. The password is never accepted as an argument — arguments land in
shell history and are visible to every process via `ps`, which is the exposure the command exists to
remove. Input is hidden, confirmed twice, and must be at least 12 characters.

It also states plainly that existing sessions survive the change: sessions are stateless JWTs, so
rotating a password does not sign anyone out. If a password is believed to be compromised, `JWT_SECRET`
must be rotated too. That is a real limitation of the stateless design, recorded rather than papered
over.

### 20.3 The server notices it is still running on seeded passwords

`apps/api/src/auth/defaults.ts` checks at boot whether any account still uses the placeholder passwords
from `db:seed` — which are in the git history and in a public repository.

- On the factory LAN it **warns**. Refusing to start would stop the floor recording work, which is worse
  than a weak password on a machine in a locked office with no route in from outside.
- When `COOKIE_SECURE=true` it **refuses to start**. That flag means the deployment is served over
  HTTPS rather than a private LAN — i.e. reachable — and there a seeded password is a live exposure.

### Verified

62 tests (was 52). The throttle suite was checked against a deliberate regression — neutering
`recordSuccess` so a correct password no longer clears the counter — which failed 3 tests, including
the one asserting the floor is not locked out while another account is attacked.

### 20.4 Two screens, one browser

The operator terminal and the owner's board are served from one origin at path `/`, so they shared a
single session cookie: signing in on one replaced the other. On site this rarely bites, because the
terminal and the TV are different machines — but it made the system impossible to demonstrate from one
laptop, and it is what made the original "you do not have permission" report look like a role bug when
it was not.

Each surface now has its own cookie (`fms_session`, `fms_board_session`). Every request carries an
`x-fms-surface` header saying which screen it is; the Socket.IO handshake carries the same value in its
auth payload, because browsers cannot set custom headers on a WebSocket handshake. A client that sends
neither still authenticates, falling back to whichever cookie is present — health probes, curl, and any
tab left open across a deploy keep working.

**This is a convenience fix, not a concurrency fix.** The system was never single-user: sessions are
stateless JWTs with no lock and no session table, and the terminal and TV have always worked
simultaneously. The constraint was one browser holding one cookie. Worth stating plainly before anyone
describes it to the client as multi-user support that was previously missing.

Verified with 4 tests, checked against a deliberate regression (ignoring the surface header), which
failed 3 of them.

## 21. Cloud hosting: the fork worth taking deliberately

Raised 2026-09-08. The plan is to ask the site-survey and Cat6 questions at the presentation, and
possibly to argue the client into internet + cloud hosting instead — they buy a domain, we deploy.

**The demo goes on Railway either way** (`ops/DEPLOY_RAILWAY.md`). That is not the decision. The
decision is whether the *factory* runs on someone else's computer.

### What the pitch genuinely gets them

- The §17 blocker disappears. No survey, no unknown server, no Docker on a box that might be running
  Tally.
- Iterative delivery without a site visit or a courier — which is what was promised.
- Off-site backups by default.
- Lower upfront cost: no server, no UPS sized for one, possibly no office mini PC.
- We control the environment, so support stops being archaeology.

### What it costs, stated plainly

**When the line drops, the floor cannot record work.** Not degraded — unavailable. The terminal is a
browser talking to a server that is no longer reachable, and the TV goes blank with it. In a tier-2/3
location that is not a hypothetical, and the honest consequence is that the paper hand sheet comes back
on those days and the data has a hole in it.

Two further points a factory owner will care about:

- It becomes a **subscription they must keep paying**. If a card expires, production tracking stops.
  Capex on a mini PC has no such failure mode, and some owners will prefer that even at higher cost.
- Roughly: Railway ~$5/month plus a domain, versus a one-time mini PC and UPS. Cheaper to start,
  permanently owed thereafter.

### Why "cloud with an offline fallback" is not a small feature

Worth knowing before it gets offered in a meeting. The guarantee that a belt can only have one build in
progress is a **partial unique index in Postgres**, not application logic — that was a deliberate choice
in step 1 and it is why the rule has never been violated. An offline-capable terminal would queue writes
locally and reconcile later, and no local queue can enforce a uniqueness constraint that lives in a
database it cannot reach. Offline-first is therefore a different architecture, not a feature to add
later.

### Recommendation

Put one question to the client and let their answer decide:

> *If the internet is down for a day, is it acceptable that no build data is recorded that day?*

- **Yes** — cloud is genuinely simpler and cheaper. Take it, and stop planning a server.
- **No** — the server stays on site as the system of record. Internet remains what §18 already
  established: a maintenance channel, never a dependency. A cloud mirror for the owner's remote
  visibility is possible on top, and is the more expensive but strictly better answer.

Until that question is answered, **the architecture does not change**. Nothing in the Railway
deployment introduces a runtime dependency on an external service, and nothing should.

## 22. Catalog admin screen (2026-09-08)

Supersedes the V2 "form designer" for now, by agreement: the owner does not need dynamic fields, they
need control of the dropdowns the operator picks from. That turned out to be UI work only — the API
(`routes/catalog.ts`) and the `isActive` flags already existed and were already tested, and
`StartBuildModal` was already telling the operator "an owner can add them from the admin screen" for a
screen that did not exist.

**No schema change, no migration.**

Reached from a **Catalog** button in the terminal header, shown only to `OWNER` and `SUPERVISOR` — the
same roles the API gates the writes on, so the button never appears to someone the server would refuse.

- **Machine models** — add, and hide or show. Hidden models leave the operator's dropdown.
- **Parts & materials** — add, hide or show, with a unit.
- **Parts list (BOM)** per model — rows of part and quantity, saved atomically.

### Two things the screen says out loud, because they are not obvious

**Entries are hidden, never deleted.** A model used in a build last month cannot be removed without
orphaning that history, and the database refuses it (`onDelete: Restrict`) — which is why there is no
DELETE endpoint. Hiding takes it out of the operator's dropdown while every past record keeps its
meaning. The admin list deliberately shows hidden entries, struck through, because this is the screen
where you bring one back.

**A parts list is a recipe, not a record.** Editing a model's BOM does not alter what past builds
actually consumed — `build_item_usages` records that separately.

### Why this matters commercially

The client is withholding their real catalog until V1 earns trust (§4a). This screen turns that blocker
into a feature: they never have to hand it over, because they enter it themselves. Worth demonstrating
live.

### Verified

The exact call sequence the screen makes, against the running container: owner creates a model → it
appears in the operator's dropdown → owner hides it → it leaves the operator's dropdown but stays in
the owner's admin list → operator attempting to create a model gets 403. Then a parts list saved, read
back, re-saved (replacing rather than appending), and a duplicate part rejected with 400.

**Still not verified: how any of it renders.** No browser automation here. The user is testing the two
screens in separate browsers (Zen and Chrome) and remains the only person who has actually looked at
this.

## 23. Kiosk session — decided (2026-09-08)

`SESSION_TTL` stays at **12 hours**. Client's call: the factory runs an 8–10 hour day, so the board
being signed in each morning is not a burden, and a shorter-lived credential on a kiosk machine is the
safer default anyway.

The practical consequence is that the kiosk needs a keyboard within reach, or Chromium's saved password
so the morning routine is one click. If it becomes annoying in practice, the fix is a longer session for
the board only (`BOARD_SESSION_TTL`) — which §20.4's split sessions already make possible, since the two
screens no longer have to share one policy. Not built, because it is not needed.

Closes the deployment gap recorded in §13.

## 24. Backups were failing silently (found 2026-09-13)

A status check five days after §19.3 found **every backup since 2026-09-08 had failed** — five in a row,
all `connection refused`.

**Cause:** each was the boot-time backup, fired when the machine restarted. Docker's restart policy
brings containers back together and does not honour `depends_on`, so the backup container reached
Postgres before it accepted connections, failed, then waited until the next 20:30 slot. In development
that was a laptop resuming from sleep; **on site it is exactly what a power cut does.** The failure guard
worked — no good backup was overwritten or pruned — but the gap in protection was real.

**Fixed:** each run waits up to 5 minutes for `pg_isready` before dumping, and a failed run retries
every 15 minutes (up to 4 attempts) instead of waiting a day. Verified by restarting Postgres and the
backup container simultaneously: the backup that previously failed now succeeds.

**The deeper failure was visibility.** Nobody reads container logs, and nobody on a factory floor ever
will. The backup container now has a healthcheck that turns **unhealthy when the newest backup is over
26 hours old**, so it shows in `docker compose ps`. Worth going further before go-live — surfacing
backup age somewhere the owner actually looks, such as the Catalog screen — because a check nobody runs
protects no one.
