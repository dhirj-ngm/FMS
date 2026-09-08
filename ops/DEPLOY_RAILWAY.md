# Deploying to Railway

> **Superseded 2026-09-08 — the demo now deploys to Render** (`ops/DEPLOY_RENDER.md`).
> Kept because the two are interchangeable: same Docker image, same environment
> variables, different host. Come back to this if Render's free tier limits get in
> the way.

For the stakeholder demo, and as a staging environment afterwards. The same
Docker image runs here and on the factory server — only environment variables
differ. That is deliberate: if the cloud version needed its own build, the demo
would stop being evidence that the real thing works.

## What only you can do

I cannot create the account, hold the card, or own the domain. These five steps
are yours; everything they depend on is already in the repository.

### 1. Push the branch

```
git push
```

Railway deploys from GitHub, so it can only see commits that are actually on the
remote.

### 2. Create the project

1. Sign in at <https://railway.app> with the GitHub account that owns `dhirj-ngm/FMS`.
2. **New Project → Deploy from GitHub repo → FMS.**
3. Railway will read `railway.json` and build `apps/api/Dockerfile`. It does not
   need any build configuration from you.

### 3. Add the database

**New → Database → PostgreSQL**, in the same project.

Railway sets `DATABASE_URL` on the service automatically. Do not paste one in by
hand — if it is ever rotated, the automatic variable follows and a hand-typed one
does not.

### 4. Set the variables

On the **API service → Variables**:

| Variable | Value | Why |
|---|---|---|
| `JWT_SECRET` | a fresh 96-character hex string | Signs session cookies |
| `COOKIE_SECURE` | `true` | The URL is HTTPS and public |
| `FACTORY_TZ` | `Asia/Kolkata` | Where the working day starts |
| `SEED_ON_BOOT` | `true` | A fresh database has no belts and no accounts |
| `SEED_DEMO_CATALOG` | `true` | The stand-in machine models and items |
| `SEED_OWNER_PASSWORD` | something you choose, 12+ characters | |
| `SEED_OPERATOR_PASSWORD` | something you choose, 12+ characters | |

Generate the secret locally and paste the output — never reuse the one in your
`.env`:

```
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

**The two seed passwords are not optional.** With `COOKIE_SECURE=true` the server
checks at boot whether the accounts still use the placeholder passwords from this
repository, and refuses to start if they do. That is working as intended: a
public URL with published credentials is a live exposure, not an untidiness. If
the deploy fails with *"Refusing to start"*, this is why.

Do not set `PORT` — Railway assigns it and the app reads it.

### 5. Give it a URL

**Settings → Networking → Generate Domain** for a `*.up.railway.app` address, or
**Custom Domain** if the client buys one. Railway issues the TLS certificate
either way; nothing in the app needs changing.

---

## Checking it worked

```
curl https://<your-domain>/api/health
```

Expect `{"status":"ok","time":"..."}`. Then open:

- `https://<your-domain>/` — operator terminal
- `https://<your-domain>/dashboard.html` — floor dashboard

Sign in with the passwords you set in step 4. You can now open both in **one
browser at the same time**; they hold separate sessions.

If the health check passes but the pages 404, the web build did not make it into
the image — check the build log for `npm run build --workspace @fms/web`.

## Staging the demo floor

The scenario seed is deliberately not wired into the boot path, because it
**deletes every build record** to stage its story. Run it by hand when you want a
populated floor:

```
railway run npm run db:seed:scenario
```

It leaves belts 6, 7, 9 and 10 idle so you can start a build live on the call and
let the stakeholder watch the dashboard update.

---

## What this does *not* change

Railway is where the demo lives. It is not a decision that the factory runs on
the cloud.

The system is built LAN-first on purpose: the server, the terminal and the TV
talk to each other over the local network, and the floor keeps recording work
with the router unplugged. Nothing here introduces a runtime dependency on an
external service, and nothing should — no CDN fonts, no external APIs, no cloud
auth. If the client later chooses cloud hosting, that is a real decision with a
real trade-off (see `PROJECT_BRIEF.md` §21), not something to arrive at by
accident because the demo happened to be hosted.

## Cost

The hobby plan is around $5/month plus usage; a stack this small sits near the
bottom of that. Avoid Render's free tier for this — it sleeps after inactivity,
and a dashboard that spins down mid-presentation is not a good look.
