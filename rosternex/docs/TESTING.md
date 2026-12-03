# Testing

Three layers, all runnable from the `rosternex/` root.

## 1. Unit tests — Vitest (`server`)

```bash
npm run test:unit
# server/src/tests/unit/
```

- Pure functions only — no MongoDB, no HTTP.
- Cover: calendar A/B/C + exceptions, eligibility gates (leave, availability, skills,
  assignments, capacity, compatibility), generation determinism, multi-shift days,
  locked-entry preservation, preferred-off repair, each validation conflict type,
  backup scoring order and reasons.

## 2. Integration tests — Vitest + Supertest + mongodb-memory-server

```bash
npm run test:integration
# server/src/tests/integration/api.test.ts
```

- Spins a real in-memory MongoDB, runs `seed()`, mounts the Express app via supertest.
- Asserts full HTTP contracts: auth/RBAC (403 for employee mutations), generate 201 with
  metrics (Dec 2026 → 0 blocking; Feb 2027 → intentional blocking), workflow transitions
  (published → edit 409, reopen), two-step lock/unlock edits, conflict listing + revalidate,
  leave/comp-off decisions, backup apply, recommend array shape, CSV export, audit access,
  notifications.
- `server/src/seed/run.ts` exports `seed()` and only auto-connects when executed as CLI,
  so tests can reuse it safely.

```bash
npm test          # unit + integration together
```

## 3. End-to-end — Playwright

```bash
npm run test:e2e  # or: npx playwright test
```

- `playwright.config.ts` (repo root of `rosternex/`) boots both servers:
  API on :4000 (tsx, using an existing locally seeded MongoDB) and Vite client on :5173 (`reuseExistingServer`
  in dev).
- `e2e/tests/app.spec.ts` (21 specs) drives real Chromium:
  - manager login, invalid credentials, unauthenticated redirect
  - dashboard loads with metrics
  - all five roster views render rows; company view filters by pod/brand/search
  - cell click → entry dialog → save (employee-visible edit on a draft roster)
  - conflict severity filters and revalidation
  - manager leave decisions and comp-off tab
  - assignments list, employee list, and brand operating rules
  - settings tabs (shifts/holidays/weekly-off), audit login action filter
  - RBAC: employee lands on `/my-roster`, manager routes blocked
  - responsive 390×844 viewport: burger navigation works, page does not overflow
- Selectors prefer roles/labels (`getByRole`, `getByLabel`) over CSS; dynamic lists use
  scoped locators to avoid `<option>` shadowing.

## 4. Production smoke tests

Set `ROSTERNEX_DEMO_PASSWORD` using the public demo password in the README. Run from `rosternex/`.

```bash
node scripts/production-api-smoke.mjs
node scripts/production-browser-smoke.mjs
```

The API smoke reads the seeded demo months and tests authorization and request handling. To exercise generation, manual edits, leave approval, and publication, also set `ROSTERNEX_SMOKE_MONTH` to an unused year and month in `YYYY-MM` format. This creates a roster, an approved test leave, and audit history in that month. It leaves the seeded demo months untouched.

## Conventions

- No fabricated results: every claim above corresponds to an executable command.
- Deterministic seeds make assertions on coverage/conflict counts stable.
- CI order: `npm run typecheck && npm run lint && npm test && npm run test:e2e`.

## Verification report · 2026-12-03

| Suite | Result | Scope |
|---|---|---|
| TypeScript, ESLint, and production build | Passed | Server and client |
| Vitest unit | 63 passed | Calendars, eligibility, generation, validation, backup ranking, and date math |
| Vitest integration | 31 passed | Express API against disposable MongoDB |
| Local Playwright | 21 passed | Chromium |
| Production API smoke | 92 passed | Vercel alias and Render backend `962e2b6` |
| Production Chromium smoke | 21 passed | Desktop, 390×844 mobile, and all three demo roles |

GitHub Actions passed on the deployed API revision. [CI run 47123289350](https://github.com/abhayhirapura/RosterNex/actions/runs/47123289350)

The public API reported MongoDB connected. Authenticated reads returned 30 active employees, 25 brands, and five active pods. Twenty brands have one primary employee and five have two or three. December 2026 showed 100% coverage, zero blocking conflicts, and 66 warnings. February 2027 showed 99.85% coverage and one intentional blocking conflict.

The live write workflow generated a roster in April 2029, verified same-pod manual edits and entry locks, exercised review and publication, and reopened the draft. Approving leave reduced coverage, created a gap with a persisted backup recommendation, and blocked approval. Removing the unavailable assignment and applying the recommended backup cleared the targeted gap. The March 2029 preliminary run and April 2029 final run used separate months, leaving test rosters, approved test leave, and audit history. The seeded showcase months were preserved.

The security smoke verified allowed and rejected CORS preflights, response headers, unauthenticated export rejection, roster and leave scoping, cross-pod edit rejection, disabled demo account provisioning and deletion, and invalid request handling. Chromium verified role navigation, all five roster views, conflict filtering, audit history, and CSV download.
