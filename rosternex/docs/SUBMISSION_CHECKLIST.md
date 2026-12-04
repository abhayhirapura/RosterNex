# Submission Audit Checklist

Compared against the seven-page Datastraw assessment attached to the recruiter email. Sections 3A–F cover the core application. Sections 7–9 cover the live URL, repository, demo recording, approach note, LinkedIn profile, and README answers.

## Functional requirements

| Requirement | Status | Evidence |
|-------------|--------|----------|
| Employee / pod / brand / process / shift / skill data | ✅ | Seeded catalogue, CRUD pages + APIs |
| Brand calendar types A/B/C with exceptions & holidays | ✅ | `calendar.test.ts`, engine, and manager browser forms for weekdays/date exceptions |
| Min-staffing rules (global + by weekday + by shift) | ✅ | `engine.test.ts`, configs |
| Skill matching & require-all option | ✅ | `eligibility.ts`, `validation.ts` |
| Primary/backup resource assignments | ✅ | `assignments` API + recommendations |
| Availability, leave, comp-off constraints | ✅ | `eligibility.ts`, leave workflow |
| Weekly-off rules (soft + mandatory) | ✅ | Engine + `weeklyOffViolation` |
| Capacity, max brands/processes per day | ✅ | `engine.test.ts`, validation |
| Multi-shift (compatible) days | ✅ | `engine.test.ts`, unique indexes |
| Deterministic generation | ✅ | Equivalent roster output across repeated runs in `engine.test.ts` |
| Five roster views | ✅ | E2E: company / pod / brand / process / employee |
| Manual edits, lock/unlock, revalidation | ✅ | Integration tests |
| Conflict detection (15 types) + severity | ✅ | `validation.test.ts`, conflict center |
| Explainable backup recommendations + apply | ✅ | `backup.test.ts` and production API repair workflow |
| Workflow draft → review → approved → published → reopen | ✅ | Integration workflow test |
| Blocking conflicts prevent approval/publish | ✅ | `transitionStatus` + tests |
| Published rosters immutable | ✅ | Integration 409 test |
| Version history, audit log, CSV export | ✅ | Integration and live Chromium download with bearer authentication |
| Dashboard metrics | ✅ | Integration suite reconciles every KPI, coverage, conflicts and workload with persisted December data; read-only production check matches 961 roster entries |
| Notifications | ✅ | API + topbar badge |

## Roles (tested)

| Role | Capabilities verified |
|------|------------------------|
| Operations manager | Full management, generate, approve/publish, audit, settings |
| Pod lead | Same-pod editing/leave decisions; cross-pod edit → **403**; cannot approve own leave → **403**; cannot approve/publish roster → **403** |
| Employee | Own roster/leave only; manager routes → **403**; audit → **403**; generating → **403**; other employee's leave → **403** |

## Scheduling accuracy / edge cases

- Dec 2026: **100 % coverage, 0 blocking** (66 preference warnings).
- Feb 2027: **99.85 % coverage, 1 gap, 1 blocking** (intentional SonicBeat Audio staffing shortfall).
- Leap year Feb 2028: unit tests cover all 29 dates and roster entries on Feb 29.
- Regeneration with **locked entries** preserves them and no longer raises duplicate-key errors.
- Invalid month (13) → **400**; invalid ObjectId → **400**; malformed/oversized bodies → **400/413**.

## Security

- JWT auth on all non-public routes; bcrypt password hashing (cost 10).
- Server-side role and employee scope checks cover roster entries, CSV, conflicts, employee details, leave, and availability. Public demo managers cannot delete records or provision accounts.
- Helmet headers present (`X-Frame-Options`, `X-Content-Type-Options`, HSTS, …).
- CORS allow-list (unknown origin gets no `Access-Control-Allow-Origin`).
- Rate limiting active (`RateLimit-*` headers); auth limiter separate.
- Login payloads are validated by Zod. The production smoke verified malformed JSON returns **400**, oversized bodies return **413**, and public managers are blocked from protected actions with **403**.
- Production startup **refuses** weak/default `JWT_SECRET` or missing `MONGODB_URI`.
- `.env` files are gitignored; `.env.example` ships sanitised defaults.
- The six deployment-time npm audit findings (2 critical, 2 high, 2 moderate) were resolved with explicit, non-forced upgrades to patched major versions where required; `npm audit` and `npm audit --omit=dev` both report **0 vulnerabilities**.

## UI / responsiveness

- Mobile 390×844: burger navigation opens, routing works, page has no horizontal overflow
  (roster table scrolls in its own container).
- Chromium checked the mobile sidebar overlay and navigation.

## Test suite

| Suite | Count | Command |
|-------|-------|---------|
| Unit | 64 | `npm run test:unit` |
| Integration (memory MongoDB) | 33 | `npm run test:integration` |
| End-to-end (Playwright) | 37 | `npm run test:e2e` |

All suites green; `typecheck`, `lint` and `build` pass for both workspaces.

## Live production deployment

| Component | URL |
|-----------|-----|
| Web app | https://rosternex.vercel.app |
| API health | https://rosternex-api.onrender.com/api/health |
| Source | https://github.com/abhayhirapura/RosterNex |

- Vercel (client) + Render free web service `rosternex-api` (Oregon) + MongoDB Atlas free M0
  (`us-west-2`) in a dedicated `RosterNex` project.
See [Testing](TESTING.md) for the live run results and [Deployment](DEPLOYMENT.md) for the hosting setup.

## Official brief traceability

| Datastraw section | Implementation | Verification |
|---|---|---|
| 3A / 4 · Team, brands, pods, and sample data | `seed/run.ts`, `models/`, management controllers, and the management pages | API sample counts and assignments, integration reference data, and browser management pages. Public demo assignments can be created and edited. Removal is reserved for a private manager. |
| 3B · Client-specific working rules | `scheduling/calendar.ts`, brand-process configs, brand detail, and settings | Calendar and engine tests cover the three calendars, holidays and staffing requirements; Chromium saves, reloads and reopens custom weekdays, weekday minima and dated exceptions. |
| 3C · Monthly roster generation | `scheduling/engine.ts`, `eligibility.ts`, `rosterService.ts`, and Company Roster | Engine and integration tests exercise generation, hard constraints, and persisted coverage. Production checks cover the December and February scenarios. |
| 3D · Conflict detection and validation | `scheduling/validation.ts`, `backup.ts`, and Conflict Center | Validation and backup unit tests, live conflict filtering, and blocking workflow checks. |
| 3E · Roster views and editing | `RosterPage.tsx`, `RosterGrid.tsx`, `EntryDialog.tsx`, and roster controller | Chromium covers all five views, and API checks cover manual edits and entry locking. |
| 3F · Change after generation | `leaveController.ts`, roster revalidation, and targeted backup application | Integration and production scenarios approve leave after generation and check resulting conflicts. The production run applied a persisted recommendation and cleared the targeted gap. |
| 7–9 · Submission | Live deployment, README, environment template, approach answers, demo script, and draft | Live app and repository verified. The recording and LinkedIn URL are pending candidate deliverables. |

## Expanded OpenCode brief and evidence boundaries

| Brief item | Implementation and evidence | Remaining limitation |
|---|---|---|
| Configure availability and weekly-off preferences | `SettingsPage.tsx` edits weekday availability. `routes/config.ts` exposes availability exceptions and employee preferences, which the engine reads. | The browser has no dedicated editor for employee preferences or dated exceptions. |
| Monthly roster views and filters | `RosterPage.tsx` and `RosterGrid.tsx` render all five views, search, and per-view filters. Chromium covers the five views locally. | Entity filters select one entity at a time. The expanded OpenCode brief requests multi-select filters. |
| Incremental repair after changes | `leaveController.ts` revalidates overlapping draft months, and `rosterService.ts` applies a backup to the targeted entry. Test coverage includes leave approval, lock preservation, recommendations, and edits. | Validation recalculates the affected month. There is no date-level incremental validator or automatic targeted regeneration. |
| Full browser workflow in the expanded OpenCode brief | The isolated Chromium audit runs generate → approve leave → observe the coverage gap → apply backup → publish, then refreshes and exports. The production rehearsal independently completed the same workflow. | Candidate-specific recording and reviewer-accessible upload remain pending. |
| Optional Excel export and plan comparison | CSV export is implemented. | Excel and side-by-side plan comparison remain optional. |

## Candidate submission items

- [x] Live app, source, setup instructions, and demo accounts.
- [x] [Demo video script and recording checklist](DEMO_VIDEO_SCRIPT.md).
- [x] [Assessment answers](ASSESSMENT_ANSWERS.md) and [submission draft](SUBMISSION_DRAFT.md).
- [ ] Record and upload the 3–5 minute walkthrough (script target: 4:30); rehearse write-heavy steps on the disposable local seed, verify playback/audio and reviewer access, then add its URL to the draft.
- [ ] Add the candidate’s LinkedIn and demo video URLs to the draft.
- [ ] Review the draft and send only after explicit approval. The recruiter email gives `talent@datastraw.in`, which completes the address abbreviated in the PDF.

### Final handoff details

| Item | Value / action |
|---|---|
| Live website | https://rosternex.vercel.app |
| GitHub repository | https://github.com/abhayhirapura/RosterNex |
| Operations manager | `manager@rosternex.demo` / `Demo@12345` |
| Pod lead | `lead.cx@rosternex.demo` / `Demo@12345` |
| Employee | `emp.cx@rosternex.demo` / `Demo@12345` |
| Video requirement | 3–5 minutes; target 4:30. Upload to a reviewer-accessible host and insert the link in `docs/SUBMISSION_DRAFT.md`. |
| Candidate LinkedIn | Candidate must provide the profile URL; draft placeholder remains. |
| Submission | Manual review and send only after explicit approval; not submitted automatically. |

## Deployment readiness

- `npm run build` produces `server/dist` and `client/dist`.
- CI workflow (`.github/workflows/ci.yml`) runs typecheck, lint, tests, build and E2E with a
  MongoDB service.
- `docs/DEPLOYMENT.md` documents the live topology, environment variables and hosting.

## Fixes applied during this audit

1. CSV downloads now send the bearer token in the Authorization header and apply role-specific row filters.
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
12. Coverage now excludes assignments made ineligible by approved leave, comp-off, availability, or resource rules. Revalidation refreshes the stored metrics and saves eligible backup candidates.
13. Backup application checks for a current coverage gap, rechecks eligibility, and preserves locked entries.
