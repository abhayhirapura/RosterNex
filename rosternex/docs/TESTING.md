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
- `e2e/tests/app.spec.ts` (21 specs), `functional-audit.spec.ts` (9 specs), and
  `notifications.spec.ts` (7 specs) drive real Chromium:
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
  - all three roles load and refresh Notifications; slow/error/retry paths remain visible
  - manager persists brand/process calendar exceptions and resource-assignment edits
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

## Verification report · 2026-12-04

| Suite | Result | Scope |
|---|---|---|
| TypeScript, ESLint, and production build | Passed | Server and client |
| Vitest unit | 64 passed | Calendars, eligibility, generation, validation, backup ranking, and date math |
| Vitest integration | 33 passed | Express API against disposable MongoDB |
| Local Playwright | 37 passed | Chromium; manager, pod lead, employee, Notifications and management writes |
| Production API smoke | 66 passed, 0 failed | Read-only checks against Vercel alias and Render backend |
| Production Chromium smoke | 21 passed, 0 failed | Desktop, 390×844 mobile, and all three demo roles |
| Production route audit | 0 failures | Manager, pod lead, employee, Notifications and permitted routes |
| Dependency audit | 0 vulnerabilities | `npm audit` and `npm audit --omit=dev` |

GitHub Actions passed for commit `0f0db46`. [CI run 47260031218](https://github.com/abhayhirapura/RosterNex/actions/runs/47260031218)

Vercel and Render deployed commit `0f0db46` to the production aliases. Chromium reproduced the pre-release Notifications crash (`TypeError: f.some is not a function`), then confirmed the deployed inbox works for all three roles with no client exceptions or API 5xx responses.

The public API reported MongoDB connected. Authenticated reads returned 30 active employees, 25 brands, and five active pods. Twenty brands have one primary employee and five have two or three. December 2026 showed 100% coverage, zero blocking conflicts, and 66 warnings. February 2027 showed 99.85% coverage and one intentional blocking conflict. The production dashboard reconciliation matched persisted records, including 961 December roster entries.

The live write workflow generated a roster in April 2029, verified same-pod manual edits and entry locks, exercised review and publication, and reopened the draft. Approving leave reduced coverage, created a gap with a persisted backup recommendation, and blocked approval. Removing the unavailable assignment and applying the recommended backup cleared the targeted gap. The March 2029 preliminary run and April 2029 final run used separate months, leaving test rosters, approved test leave, and audit history. The seeded showcase months were preserved.

The production API smoke verified allowed and rejected CORS preflights, response headers, unauthenticated export rejection, roster and leave scoping, cross-pod edit rejection, disabled demo account provisioning and deletion, and invalid request handling. It ran with `ROSTERNEX_SMOKE_MONTH` unset, avoiding the script's optional write workflow. Chromium verified role navigation, all five roster views, conflict filtering, audit history, and CSV download. The first browser smoke attempt timed out navigating to Conflict Center; the immediate rerun passed all 21 checks.
