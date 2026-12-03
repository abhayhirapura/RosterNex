# Deployment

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
- Terminate TLS at the load balancer; set `CLIENT_ORIGIN` to the HTTPS origin.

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
