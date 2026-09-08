# Deploying to Render

The demo deployment. The same Docker image runs here and on the factory server —
only environment variables differ, so what the stakeholder sees is the real
system, not a cut-down version of it.

## Read this before planning the demo around it

Two properties of Render's **free** tier will affect the day, and neither is
obvious until it bites:

1. **The service sleeps after ~15 minutes of no traffic**, and the next request
   takes roughly a minute to wake it. A dashboard that spends the first minute of
   your presentation on a blank screen is a bad opening. **Mitigation:** open the
   URL five minutes before the call and leave a tab on it. That is enough.
2. **A free Postgres database is removed after 30 days.** Not paused — removed.
   If the demo slips past that date the database is gone and the deploy will come
   up empty. **Mitigation:** note the creation date, and if the demo is more than
   a few weeks out, either redeploy the database closer to the day or move to the
   paid tier.

If the demo genuinely matters, the paid tier is about $7/month for the service
and $7/month for the database, and both problems disappear. Your call — the free
tier is workable with the two mitigations above.

Also worth knowing: the nightly backup sidecar in `docker-compose.yml` does **not**
run here. It is part of the factory deployment. Demo data is disposable, so
nothing is at risk — just don't mistake this environment for one that is backed up.

---

## Steps

### 1. Push

```
cd ~/Projects/FMS && git push
```

Render deploys from GitHub and can only see what is on the remote.

### 2. Create the blueprint

Render dashboard → **New → Blueprint** → pick the `FMS` repo.

Render reads `render.yaml` and creates both the web service and the Postgres
database. You do not configure the build; the blueprint already points at
`apps/api/Dockerfile` with the repo root as context.

**If Render rejects the region:** delete the two `region: singapore` lines from
`render.yaml`, commit, and retry — it will use the default. Singapore is just
closer to India and makes the live demo feel snappier.

### 3. Fill in the two passwords

Render will prompt for the values marked `sync: false`:

| Variable | Value |
|---|---|
| `SEED_OWNER_PASSWORD` | `admin123-ngm-fms` |
| `SEED_OPERATOR_PASSWORD` | `operation123-ngm-fms` |

**At least 12 characters, or the deploy fails.** Verified — `admin123` alone
produces:

```
Error: Seed passwords must be at least 12 characters: owner
```

**Set both.** Setting only the owner one leaves the operator account on the
placeholder password from this repository, and the server then correctly refuses
to start under `COOKIE_SECURE=true`.

Everything else — `DATABASE_URL`, `JWT_SECRET`, `COOKIE_SECURE`, `FACTORY_TZ`,
the seed switches — is set by the blueprint. Do **not** add a `PORT`; Render
assigns it and the app reads it.

### 4. Wait for the first build

It compiles the API and the web UI and pulls Prisma's engines, so the first build
is slow — several minutes is normal. Later builds are faster.

Watch the log for `npm run build --workspace @fms/web`. If that step is missing or
failed, the API will come up with no screens.

### 5. Check it

```
curl https://<your-service>.onrender.com/api/health
```

Expect `{"status":"ok","time":"..."}`. Then open:

- `https://<your-service>.onrender.com/` — operator terminal
- `https://<your-service>.onrender.com/dashboard.html` — floor dashboard

Sign in with the passwords from step 3. Both can be open in one browser at once —
they hold separate sessions.

If health passes but the pages 404, the web build did not make it into the image.

### 6. Stage the demo floor

```
render ssh <service-name>
node apps/api/dist/seed-scenario.js
```

Or use the dashboard's shell. **This deletes every build record** to stage its
story, which is why it is deliberately not wired into the boot path.

It leaves belts 6, 7, 9 and 10 idle so you can start a build live during the call
and let the stakeholder watch the dashboard update in real time.

Run it the **morning of the demo** so "built today" reflects the actual day — the
scenario's timestamps are relative to when it runs.

---

## On the day

1. Open both URLs five minutes early so the service is awake.
2. Re-run the scenario seed (step 6) that morning.
3. Have the terminal in one browser and the dashboard in another, side by side.
4. Start a build live on belt 6, 7, 9 or 10 and let them watch the other screen
   update without a refresh. That is the moment worth showing.

## What this does not decide

Render is where the demo lives. It is not a decision that the factory runs in the
cloud — that question is `PROJECT_BRIEF.md` §21, and it turns on whether the
client can accept a day with no build data when the line drops.

Nothing here introduces a runtime dependency on an external service, and nothing
should.
