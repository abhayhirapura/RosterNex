# Testing

Three layers, all runnable from the `rosternex/` root.

## 1. Unit tests — Vitest (`server`)

```bash
npm run test:unit
# server/src/tests/unit/{engine,calendar,validation,backup}.test.ts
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
  API on :4000 (tsx, memory-safe reuse) and Vite client on :5173 (`reuseExistingServer`
  in dev).
- `e2e/tests/app.spec.ts` (21 specs) drives real Chromium:
  - login/logout, bad-credentials error
  - dashboard loads with metrics
  - all five roster views render rows; company view filters by pod/brand/search
  - cell click → entry dialog → save (employee-visible edit on a draft roster)
  - conflict center severity/type filters, recommended-backup apply
  - leave request → manager approval → revalidation side-effects
  - assignments list, employees/brands/pods/processes CRUD pages render
  - settings tabs (shifts/holidays/weekly-off), audit log action filter
  - RBAC: employee lands on `/my-roster`, manager routes blocked
  - responsive 390×844 viewport: burger navigation works, page does not overflow
- Selectors prefer roles/labels (`getByRole`, `getByLabel`) over CSS; dynamic lists use
  scoped locators to avoid `<option>` shadowing.

## Conventions

- No fabricated results: every claim above corresponds to an executable command.
- Deterministic seeds make assertions on coverage/conflict counts stable.
- CI order: `npm run typecheck && npm run lint && npm test && npm run test:e2e`.
