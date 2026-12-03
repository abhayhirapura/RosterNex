# Submission Audit Checklist

Prepared before submission. Each item is verified by an automated test or a manual API/UI check.

## Functional requirements

| Requirement | Status | Evidence |
|-------------|--------|----------|
| Employee / pod / brand / process / shift / skill data | ✅ | Seeded catalogue, CRUD pages + APIs |
| Brand calendar types A/B/C with exceptions & holidays | ✅ | `calendar.test.ts`, engine |
| Min-staffing rules (global + by weekday + by shift) | ✅ | `engine.test.ts`, configs |
| Skill matching & require-all option | ✅ | `eligibility.ts`, `validation.ts` |
| Primary/backup resource assignments | ✅ | `assignments` API + recommendations |
| Availability, leave, comp-off constraints | ✅ | `eligibility.ts`, leave workflow |
| Weekly-off rules (soft + mandatory) | ✅ | Engine + `weeklyOffViolation` |
| Capacity, max brands/processes per day | ✅ | `engine.test.ts`, validation |
| Multi-shift (compatible) days | ✅ | `engine.test.ts`, unique indexes |
| Deterministic generation | ✅ | SHA-256 of CSV identical across two runs |
| Five roster views | ✅ | E2E: company / pod / brand / process / employee |
| Manual edits, lock/unlock, revalidation | ✅ | Integration tests |
| Conflict detection (15 types) + severity | ✅ | `validation.test.ts`, conflict center |
| Explainable backup recommendations + apply | ✅ | `backup.test.ts`, E2E |
| Workflow draft → review → approved → published → reopen | ✅ | Integration workflow test |
| Blocking conflicts prevent approval/publish | ✅ | `transitionStatus` + tests |
| Published rosters immutable | ✅ | Integration 409 test |
| Version history, audit log, CSV export | ✅ | Integration + E2E (incl. `?token=` export) |
| Dashboard metrics | ✅ | E2E + dashboard API |
| Notifications | ✅ | API + topbar badge |

## Roles (tested)

| Role | Capabilities verified |
|------|------------------------|
| Operations manager | Full management, generate, approve/publish, audit, settings |
| Pod lead | Same-pod editing/leave decisions; cross-pod edit → **403**; cannot approve own leave → **403**; cannot approve/publish roster → **403** |
| Employee | Own roster/leave only; manager routes → **403**; audit → **403**; generating → **403**; other employee's leave → **403** |

## Scheduling accuracy / edge cases

- Dec 2026: **100 % coverage, 0 blocking** (66 preference warnings).
- Feb 2027: **99.85 % coverage, 1 gap, 1 blocking** (intentional infeasible `BR23`).
- Leap year Feb 2028: 29 distinct dates, 100 % coverage.
- Regeneration with **locked entries** preserves them and no longer raises duplicate-key errors.
- Invalid month (13) → **400**; invalid ObjectId → **400**; malformed/oversized bodies → **400/413**.

## Security

- JWT auth on all non-public routes; bcrypt password hashing (cost 10).
- Role checks server-side on every mutation; pod scoping enforced in services.
- Helmet headers present (`X-Frame-Options`, `X-Content-Type-Options`, HSTS, …).
- CORS allow-list (unknown origin gets no `Access-Control-Allow-Origin`).
- Rate limiting active (`RateLimit-*` headers); auth limiter separate.
- NoSQL-injection login attempt → **400**; demo accounts cannot delete shared records → **403**.
- Production startup **refuses** weak/default `JWT_SECRET` or missing `MONGODB_URI`.
- `.env` files are gitignored; `.env.example` ships sanitised defaults.

## UI / responsiveness

- Mobile 390×844: burger navigation opens, routing works, page has no horizontal overflow
  (roster table scrolls in its own container).
- Responsive dashboard grids, mobile sidebar overlay, dark-mode toggle persisted.

## Test suite

| Suite | Count | Command |
|-------|-------|---------|
| Unit | 61 | `npm run test:unit` |
| Integration (memory MongoDB) | 29 | `npm run test:integration` |
| End-to-end (Playwright) | 21 | `npm run test:e2e` |

All suites green; `typecheck`, `lint` and `build` pass for both workspaces.

## Live production deployment

| Component | URL |
|-----------|-----|
| Web app | https://rosternex.vercel.app |
| API health | https://rosternex-api.onrender.com/api/health |
| Source | https://github.com/abhayhirapura/RosterNex |

- Vercel (client) + Render free web service `rosternex-api` (Oregon) + MongoDB Atlas free M0
  (`us-west-2`) in a dedicated `RosterNex` project.
- Production smoke: **45/45 API checks** passed — health, three-role login, 30 employees /
  25 brands / 5 pods, Dec 2026 100% coverage / 0 blocking / 66 warnings, Feb 2027 99.85% / 1
  blocking, CSV export via query token, audit, RBAC 403s, workflow 409 guard, leave self-only
  + decision flow, CORS allow/deny, Helmet headers, malformed JSON 400, oversized body 413,
  NoSQL-injection 400, pagination cap.
- Production browser smoke: **12/12 checks** — manager login → dashboard, company roster,
  conflict warning filter, audit `roster.generate`, no client exceptions or 5xx, mobile
  390×844 with no horizontal overflow and working burger navigation.
- CI on `master` is green (typecheck, lint, 90 server tests, build, seed, 21 E2E).

## Deployment readiness

- `npm run build` produces `server/dist` and `client/dist`.
- CI workflow (`.github/workflows/ci.yml`) runs typecheck, lint, tests, build and E2E with a
  MongoDB service.
- `docs/DEPLOYMENT.md` documents the live topology, environment variables and hosting.

## Fixes applied during this audit

1. CSV export via browser (`?token=`) returned 401 → token query accepted for export only.
2. Regeneration with a locked entry raised a duplicate-key 409 → locked entries excluded from
   re-insert.
3. `/auth/me` returned a corrupted `employeeId` string → now derives the ObjectId correctly.
4. Employees could request leave/comp-off for anyone, and pod leads could approve their own →
   self-only + self-approval guards.
5. Pod leads had unscoped mutation access → same-pod enforcement for entries, backups and
   leave/comp-off decisions; approve/publish restricted to managers.
6. Leave/comp-off approval revalidated the newest roster instead of the affected month → now
   revalidates rosters overlapping the date range.
7. Invalid `month` values were accepted → validated 1–12 (and year 2000–2100).
8. Oversized/malformed request bodies returned 500 → now 413/400.
9. Production could start with the default JWT secret → startup now refuses weak secrets.
10. Employees/pod leads saw an Audit nav entry but got 403 → nav/route guards corrected.
11. Topbar notification badge never showed → wired to API meta.
