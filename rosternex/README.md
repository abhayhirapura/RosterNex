# RosterNex — Smart Roster Management System

Production-quality full-stack application for scheduling D2C brand operations pods.
Built for the Datastraw Tech Internship Assessment.

## Live demo

| Service | URL |
|---------|-----|
| Web app | https://rosternex.vercel.app |
| API health | https://rosternex-api.onrender.com/api/health |
| Source | https://github.com/abhayhirapura/RosterNex |

Hosting: Vercel (client), Render free web service `rosternex-api` (Oregon), MongoDB Atlas
free M0 (AWS `us-west-2`) in a dedicated `RosterNex` project. The Render free tier spins down
after inactivity, so the first request may take ~50 seconds.

Sign in with `manager@rosternex.demo` / `Demo@12345` (or the pod-lead/employee accounts below).

Current test results and reproduction commands are in [Testing](docs/TESTING.md). The [submission checklist](docs/SUBMISSION_CHECKLIST.md) maps the requirements to evidence and records the remaining gaps.

## Stack

| Layer      | Technology |
|------------|------------|
| Frontend   | React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router |
| Backend    | Node.js, Express, TypeScript, Mongoose, Zod, JWT |
| Scheduling | Custom constraint-aware engine (TypeScript, fully unit-tested) |
| Tests      | Vitest + Supertest + mongodb-memory-server (unit/integration), Playwright (E2E) |
| Database   | MongoDB 6+ (local `mongod` or any replica set / Atlas) |

## Quick start

```bash
# 1. Install dependencies (from rosternex/)
npm install

# 2. Configure environment
cp .env.example .env        # dev defaults work out of the box
# production: set a strong JWT_SECRET (>=32 chars) and your MONGODB_URI

# 3. Seed demo data (idempotent — safe to re-run; FORCE=true wipes & reseeds)
npm run seed

# 4. Run API (http://localhost:4000) + web app (http://localhost:5173)
npm run dev
```

Open http://localhost:5173 and sign in with a demo account:

| Role               | Email                        | Password    |
|--------------------|------------------------------|-------------|
| Operations Manager | `manager@rosternex.demo`     | `Demo@12345`|
| Pod Lead           | `lead.cx@rosternex.demo`     | `Demo@12345`|
| Employee           | `emp.cx@rosternex.demo`      | `Demo@12345`|

(Also `lead.gr/rt/op/ql@rosternex.demo`, `emp.op@rosternex.demo`.)

## Scripts

| Command | Where | Purpose |
|---------|-------|---------|
| `npm run dev` | root | API + client concurrently |
| `npm run build` | root | Type-check & build both packages |
| `npm run typecheck` | root | `tsc --noEmit` for server + client |
| `npm run lint` | root | ESLint (flat config) for both packages |
| `npm test` | root | All server tests (unit + integration) |
| `npm run test:unit` | root | Engine/calendar/validation/backup unit tests |
| `npm run test:integration` | root | API integration tests (memory MongoDB) |
| `npm run test:e2e` | root | Playwright end-to-end tests |
| `npm run seed` | root | Idempotent demo seed |
| `npm run start` | root | Production API (`server/dist`) |

## Feature map

- **Dashboard** — coverage %, conflict counts, workload distribution, upcoming holidays, recent changes.
- **Five roster views** — company-wide, pod-wise, brand-wise, process-wise, employee-wise grids
  (month picker, filters, weekend/holiday shading, blocking/warning markers, click-to-edit cells).
- **Scheduling engine** — deterministic greedy heuristic honouring calendar types, operating rules,
  min-staffing, skills, assignments (primary/backup), capacity, availability, approved leave,
  weekly-off rules (soft + hard), preferences, compatible shifts, brand/process per-day limits.
- **Conflict center** — filterable by severity/type/date/brand/employee, with explainable
  backup recommendations and one-click backup application.
- **Workflow** — draft → under review → approved → published → (reopen), blocking conflicts
  prevent approval/publish, full version history + audit log + CSV export.
- **Leave & time-off** — leave requests, comp-offs, approval flow with automatic revalidation.
- **Resource allocation** — primary/backup assignments per brand/process.
- **Settings** — shifts, public holidays, weekly-off rules, skills, per-employee weekly availability.
- **RBAC** — operations manager / pod lead / employee, enforced server-side on every mutation.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system design, data model, request flow
- [docs/API.md](docs/API.md) — REST endpoint reference
- [docs/SCHEDULING_ENGINE.md](docs/SCHEDULING_ENGINE.md) — algorithm, constraints, conflict taxonomy
- [docs/SAMPLE_DATA.md](docs/SAMPLE_DATA.md) — seeded demo dataset design
- [docs/TESTING.md](docs/TESTING.md) — unit, integration and E2E strategy
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — running in production
- [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md) — audit and verification checklist
- [docs/DEMO_VIDEO_SCRIPT.md](docs/DEMO_VIDEO_SCRIPT.md) — narrated walkthrough and recording checklist
- [docs/ASSESSMENT_ANSWERS.md](docs/ASSESSMENT_ANSWERS.md) — answers to the eight assessment questions
- [docs/SUBMISSION_DRAFT.md](docs/SUBMISSION_DRAFT.md) — submission email draft

## Repository layout

```
rosternex/
├── server/          # Express API + scheduling engine + seed + tests
│   ├── src/scheduling/   # engine, calendar, eligibility, validation, backup
│   ├── src/models/       # Mongoose schemas
│   ├── src/routes/       # REST routes
│   ├── src/services/     # business logic
│   └── src/tests/        # unit + integration tests
├── client/          # React SPA
│   └── src/pages/        # dashboard, roster views, conflict center, …
├── e2e/             # Playwright end-to-end tests
├── docs/            # project documentation
└── playwright.config.ts
```


For browser workflow evidence, coverage gaps, and the resettable test workspace, see [the full functional audit](docs/FULL_FUNCTIONAL_AUDIT.md).

## Approach and assessment answers

RosterNex uses a TypeScript scheduling engine, a React interface, and an Express API backed by MongoDB. The engine separates calendar expansion, eligibility, assignment, and independent validation so an operations manager can see both a proposed schedule and the rules it violates.

1. **Data model.** Employees belong to pods and hold skills. Brand-process configurations set operating and staffing rules. Resource assignments connect eligible employees to a brand or specific process as primary or backup.
2. **Generation and validation.** The engine expands the calendar into dated staffing demands, prioritizes hard-to-fill work, and selects eligible employees using a deterministic score. Independent validation checks the saved entries and separates blocking conflicts from warnings.
3. **Single and multiple resources.** A single primary handles eligible work for a dedicated brand within their capacity. Multi-resource brands distribute process allocations and count distinct employees against each staffing minimum.
4. **Dedicated employee unavailable.** The validator identifies affected assignments and uncovered demand. The backup ranker finds eligible alternatives, and the manager applies a targeted repair when coverage is available.
5. **Conflicting requirements.** The engine reports gaps when no eligible assignment exists. The manager can inspect the conflict and resolve it, and hard conflicts block approval and publishing.
6. **Automation and discretion.** Generation, validation, and recommendations are automated. People set operating policies, decide leave, apply exception repairs, lock assignments, and approve publication.
7. **Doubling the workload.** I would benchmark larger months, index queries, pre-group entries by date and shift, and move generation to a serialized job queue if request times warrant it.
8. **One more week.** I would improve availability and preference editing, add more targeted repair scenarios, and extend browser coverage from leave requests through publication.

[Expanded assessment answers](docs/ASSESSMENT_ANSWERS.md)
