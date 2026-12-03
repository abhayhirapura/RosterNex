# Architecture

## Overview

```
┌──────────────┐   HTTP/JSON (JWT)   ┌───────────────────┐      ┌────────────┐
│  React SPA   │ ──────────────────► │   Express API     │ ───► │  MongoDB   │
│  Vite+TW+TQ  │ ◄────────────────── │  Zod · RBAC ·     │      │  Mongoose  │
└──────────────┘   {success,data,    │  audit · rate-    │      └────────────┘
                   error} envelope   │  limit            │
                                     └────────┬──────────┘
                                              │ in-process
                                     ┌────────▼──────────┐
                                     │ Scheduling engine │
                                     │ calendar·eligib · │
                                     │ validate·backup   │
                                     └───────────────────┘
```

The scheduling engine is a **pure TypeScript library** inside the server package
(`server/src/scheduling/`). It never touches the database directly — a `SchedContext`
is loaded by `services/context.ts` and entries are mapped to plain objects, which makes
the engine fully unit-testable without MongoDB.

## Request flow

1. **Auth** — `POST /api/auth/login` issues a JWT (`sub`, `email`, `role`, `employeeId`).
   Every `/api/*` route (except login/health) passes `authenticate`; mutations additionally
   require `requireManager` / `requireManagerOrLead`.
2. **Validation** — Zod schemas (`validateBody`) reject malformed payloads with 400.
3. **Controller** — thin handlers; business logic lives in `services/*`.
4. **Response envelope** — `{ success, data, meta?, error? }` via `utils/response.ts`.
5. **Errors** — `AppError` (typed status/code) or unknown errors funnel through
   `middleware/error.ts`; never leak stack traces.
6. **Audit** — every meaningful mutation writes an `AuditLog` row
   (actor, action, entity, before/after diff).

## Data model (core collections)

| Collection | Purpose |
|------------|---------|
| `users` | Login identities, role, optional employee link |
| `employees` | Staff profile: pod, skills, capacity, weekly-off anchor, status |
| `pods` | Delivery pods (lead, description) |
| `brands` | Client brands: calendar type (A/B/C), pod, working-week overrides, date exceptions |
| `processes` | Workstreams: default shift, default min-staffing, required skills |
| `brandprocessconfigs` | Brand × process operating rules: min staffing (global/by-weekday), shift requirements, calendar override |
| `resourceassignments` | Who may cover which brand/process (primary \| backup), date-ranged |
| `shifts` | Shift codes, windows, compatibility groups (compatible shifts may be stacked same day) |
| `employeeavailabilities` | Available weekdays + date exceptions + preferred window |
| `weeklyoffrules` | Global/pod/employee weekly-off policy; `mandatory` = hard constraint |
| `employeepreferences` | Preferred off day/shift, preferred/avoid brands |
| `publicholidays` | Country (or brand) holidays — close calendars per brand rules |
| `leaverequests` | Leave with status workflow; approval triggers roster revalidation |
| `compoffs` | Compensatory time off |
| `monthlyrosters` | One doc per (year, month): status workflow, version, metrics |
| `dailyrosterentries` | One doc per (roster, employee, date): status, shift, allocations, lock |
| `schedulingconflicts` | Persisted validation results with severity + suggested backups |
| `rosterversions` | Immutable version history (generated / status-change / manual-edit …) |
| `auditlogs` | Full audit trail |
| `notifications` | User inbox |

### DailyRosterEntry uniqueness

Partial unique indexes keep the grid consistent:

- one **non-working** entry per (roster, employee, date)
- one entry per (roster, employee, date, shiftCode) for working entries —
  multi-shift days are represented by several entries with *compatible* shifts.

## Frontend structure

- `lib/api.ts` — fetch wrapper: JWT header, envelope unwrapping, 401 → logout redirect.
- `lib/auth.tsx` — session context (`/auth/me` bootstrap).
- `lib/queryClient.ts` — TanStack Query with short staleTime.
- `components/ui/*` — primitives (Button, Card, Table, Dialog, Toast, Form, Badge, Skeleton).
- `components/layout/*` — sidebar (role-aware nav), topbar, responsive shell.
- `pages/roster/*` — shared `RosterGrid` used by all five views; `EntryDialog` for manual edits.
- Query invalidation after every mutation keeps grids/dashboard/conflicts in sync.

## Security

- Passwords: bcryptjs (cost 10).
- JWT: HS256, 12h expiry, secret from env.
- Rate limiting: general API limiter + stricter auth limiter (configurable via
  `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`).
- Helmet headers, CORS restricted to configured origins.
- Role checks server-side on every mutation; demo accounts cannot DELETE shared records.
- Published rosters are immutable — edits require reopening to draft (409 otherwise).
