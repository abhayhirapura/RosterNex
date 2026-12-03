# RosterNex — Smart Roster Management System

Full-stack, constraint-aware scheduling platform for D2C brand operations pods, built for the
Datastraw Tech Internship Assessment.

**Live demo:** https://rosternex.vercel.app · **API health:**
https://rosternex-api.onrender.com/api/health · **Source:**
https://github.com/abhayhirapura/RosterNex

> The application lives in [`rosternex/`](./rosternex). See the full
> [`project README`](./rosternex/README.md) for setup and the
> [`docs/`](./rosternex/docs) folder for architecture, API, scheduling engine, sample data,
> testing and deployment details.

## Highlights

- **Scheduling engine** — deterministic greedy heuristic with calendar types, operating rules,
  min-staffing, skills, primary/backup assignments, capacity, availability, approved leave,
  weekly-off rules, shift compatibility and pod rules. Reports gaps instead of silently
  overcommitting; validation re-derives truth independently.
- **Five roster views** — company, pod, brand, process and employee grids with manual edit,
  lock/unlock, holidays, weekend shading and conflict markers.
- **Conflict center** — 15 conflict types, severity split, explainable backup recommendations
  and one-click application.
- **Workflow & versioning** — draft → review → approved → published → reopen, blocking-conflict
  gates, immutable published rosters, version history, audit log and CSV export.
- **Roles** — operations manager, pod lead (scoped to own pod) and employee.
- **Quality** — unit + integration + Playwright tests, TypeScript everywhere, CI workflow.

## Quick start

```bash
cd rosternex
npm install
cp .env.example .env          # dev defaults work out of the box
npm run seed                  # idempotent demo data
npm run dev                   # API :4000 + web :5173
```

Open http://localhost:5173 and sign in:

| Role | Email | Password |
|------|-------|----------|
| Operations Manager | `manager@rosternex.demo` | `Demo@12345` |
| Pod Lead | `lead.cx@rosternex.demo` | `Demo@12345` |
| Employee | `emp.cx@rosternex.demo` | `Demo@12345` |

## Verify

```bash
cd rosternex
npm run typecheck && npm run lint
npm test            # unit + integration
npm run test:e2e    # Playwright
npm run build
```

## Structure

```
rosternex/   React client + Express API + scheduling engine + tests + docs
.github/     CI workflow
```
