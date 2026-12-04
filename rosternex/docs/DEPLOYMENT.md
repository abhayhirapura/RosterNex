# Deployment

## Live deployment

| Component | Host | URL / config |
|-----------|------|--------------|
| Client | Vercel (CLI deploy) | https://rosternex.vercel.app |
| API | Render free web service `rosternex-api`, Oregon | https://rosternex-api.onrender.com (`/api/health`) |
| Database | MongoDB Atlas free M0, AWS `us-west-2` | Dedicated `RosterNex` project, DB `rosternex` |
| Source | GitHub | https://github.com/abhayhirapura/RosterNex (branch `master`) |

- Client build env: `VITE_API_URL=https://rosternex-api.onrender.com/api`.
- Render build: `npm ci --include=dev && npm run build -w server` (dev deps are needed for
  `tsc`; `NODE_ENV=production` would otherwise omit them).
- Render start: `npm run start -w server`; the server binds `0.0.0.0:$PORT` and trusts the
  single Render proxy so rate limiting sees the real client IP.
- Render env: `NODE_ENV=production`, generated `JWT_SECRET`, `MONGODB_URI`,
  `CORS_ORIGINS=https://rosternex.vercel.app`, `AUTH_RATE_LIMIT_MAX=60`, `RATE_LIMIT_MAX=3000`.
- Atlas DB user: `rosternex_app` with `readWrite@rosternex` only. The project access list is
  `0.0.0.0/0` because Render free-tier egress IPs are dynamic; the database is still
  protected by a strong generated password and least-privilege role.
- Seed: `MONGODB_URI="<atlas-uri>" npm run seed` (creates demo data plus Dec 2026 and Feb 2027
  rosters). Re-running is idempotent; `FORCE=true` wipes and reseeds.

Verified on 2026-12-04. Vercel and Render deployed commit `0f0db46` to the public aliases. The API health check reported MongoDB connected; production API and Chromium smoke tests passed, including the Notifications page and role-scoped routes. GitHub Actions run [47260031218](https://github.com/abhayhirapura/RosterNex/actions/runs/47260031218) passed for this commit. See [Testing](TESTING.md) for the smoke results.

> Render free services spin down after inactivity; the first request after idle can take
> ~50 seconds.

## Production build

```bash
npm install
npm run build          # server → dist/, client → dist/
npm test               # unit + integration must pass
```

`npm run build` runs `tsc` for the server and `vite build` for the client; both are
prerequisites for a correct deploy.

## Environment variables

| Variable | Required | Notes |
|----------|----------|-------|
| `MONGODB_URI` | yes (prod) | Any MongoDB 6+ (Atlas, replica set, or standalone). The server **refuses to start in production** without it. |
| `JWT_SECRET` | yes (prod) | Strong unique value, ≥ 32 chars. The server **refuses weak/default secrets in production**. |
| `PORT` | no | Default `4000` |
| `CORS_ORIGINS` | yes (prod) | Comma-separated allow-list of browser origins |
| `RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_MAX` | no | Request budgets (defaults 5000 / 30 if unset) |
| `NODE_ENV` | yes | `production` disables dev error detail and enforces the secret checks |

Seed first (idempotent): `npm run seed`.

## Running

**Node process (recommended):**

```bash
NODE_ENV=production node server/dist/index.js   # API on :PORT
# serve client/dist with any static host (nginx, Vercel, Netlify…)
```

- Point the static host's SPA fallback at `client/dist/index.html`.
- Proxy `/api` → Node process (same pattern as the Vite dev proxy).
- Terminate TLS at the load balancer; set `CORS_ORIGINS` to the HTTPS origin.

**Docker (sketch):** multi-stage build → `node:20-slim` runtime running
`node server/dist/index.js`, with `client/dist` copied for an optional single-container
nginx serving both.

## Checklist

1. `MONGODB_URI` + strong `JWT_SECRET` + `NODE_ENV=production` set (weak secrets abort startup).
2. DB user has read/write on the roster database only.
3. `npm run seed` executed once (or migrations applied).
4. `npm run build && npm test` green before rollout.
5. Reverse proxy forwards `/api` and serves the SPA with history fallback.
6. CORS origins and rate limits reviewed for the real domain.
7. Log aggregation / uptime checks on `/api/health`.
