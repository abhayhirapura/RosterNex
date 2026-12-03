# REST API

Base URL: `/api` (dev proxy: `http://localhost:4000/api`).
All responses use the envelope:

```jsonc
// success
{ "success": true, "data": …, "meta": { "total": 42 } }   // meta optional
// failure
{ "success": false, "error": { "code": "CONFLICT", "message": "…", "details": … } }
```

Authentication: `Authorization: Bearer <jwt>` (except `POST /auth/login`, `GET /health`).

Roles include **M** for operations managers, **L** for pod leads and managers, and **A** for any authenticated user. Account creation and deletion require a private manager account.

## Auth

| Method | Path | Role | Description |
|--------|------|------|-------------|
| POST | `/auth/login` | public | `{email,password}` → `{token,user}` |
| GET | `/auth/me` | A | Current session |
| POST | `/auth/users` | M | Create user `{email,password,name,role,employeeId?}` |

## Dashboard & analytics

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/dashboard?year&month` | L | Totals, coverage %, conflict counts, workload per employee, upcoming holidays, recent changes |

## Employees / brands / processes / pods

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/employees?page&limit&pod&status&search` | A | List (populated pod + skills) |
| GET | `/employees/:id` | A | Detail incl. availability, preferences, assignments, skills |
| POST | `/employees` | M | Create |
| PUT | `/employees/:id` | M | Update |
| GET | `/brands?page&limit&status&search&pod` | A | List |
| POST / PUT | `/brands` `/brands/:id` | M | Create / update |
| GET | `/brand-processes?brand&process` | A | Operating rules (brand × process) |
| POST / PUT / DELETE | `/brand-processes`… | M | Manage operating rules |
| GET | `/processes` · POST/PUT | A · M | Process catalogue |
| GET | `/pods` · POST/PUT/DELETE | A · M | Pod catalogue |
| GET | `/skills` · POST | A · M | Skill catalogue |

## Resource allocation

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/assignments?employee&brand&process&type` | A | Primary/backup assignments |
| POST / PUT / DELETE | `/assignments`… | M | Manage (DELETE blocked for demo accounts) |

## Leave & time-off

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/leaves?employee&status&from&to` | A | List leave requests |
| POST | `/leaves` | A | `{employee,type,startDate,endDate,reason}` → pending. Employees may only request their own leave. |
| POST | `/leaves/:id/decision` | L | `{status: approved\|rejected\|cancelled, note?}` — pod leads scoped to their pod, cannot approve their own; approval revalidates the affected month |
| GET | `/comp-offs?employee&status` | A | List comp-offs |
| POST | `/comp-offs` | A | `{employee,date,reason}` → pending. Employees may only request their own. |
| POST | `/comp-offs/:id/decision` | L | `{status}` — same scoping/self-approval rules |

## Rosters

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/rosters` | A | All monthly rosters (status, metrics, summaries) |
| GET | `/rosters/by-month?year&month` | A | `{roster, entries[], blockingConflicts, warningConflicts, versions[]}` |
| POST | `/rosters/generate` | M | `{year,month}` → 201, runs engine, persists conflicts + suggestions + version |
| GET | `/rosters/:id/conflicts?severity&type&date&brand&process&employee&resolved&page&limit` | A | Persisted conflicts (populated refs, ≤200/page) |
| PATCH | `/rosters/:id/entries/:entryId` | L | `{status?,shiftCode?,allocations?,locked?,notes?}` — 409 if published or locked |
| POST | `/rosters/:id/revalidate` | L | Re-run validation, refresh conflicts/metrics |
| POST | `/rosters/:id/validate` | L | Dry-run validation (no persistence) |
| POST | `/rosters/:id/recommend?year&month` | L | `{date,brandId,processId,shiftCode}` → ranked backup candidates with reasons |
| POST | `/rosters/:id/backup` | L | `{date,brandId,processId,shiftCode,employeeId,asBackup?}` — apply backup + revalidate |
| POST | `/rosters/:id/status` | L | `{status,note?}` — workflow transition (see below) |
| GET | `/rosters/:id/export` | A | CSV download via the bearer authorization header. Rows are scoped to the viewer. |

### Status workflow

```
draft ──► underReview ──► approved ──► published
  ▲            │              │            │
  └── request  ◄── changes ───┘            └── reopen ──► draft
```

- `approved`/`published` require **0 unresolved blocking conflicts** (409 otherwise).
- Pod leads may submit a draft for review (`underReview`) or revert it to `draft`; only
  operations managers can approve or publish.
- `published` rosters reject entry edits and regeneration (409); reopen to draft first.
- Regeneration is only allowed while the roster is `draft`.
- Reopening a published roster bumps the version.

## Settings

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET/POST/PUT/DELETE | `/shifts`… | A · M | Shift catalogue (compatibility groups) |
| GET/POST/PUT/DELETE | `/holidays`… | A · M | Public holidays |
| GET/POST/PUT/DELETE | `/weekly-off-rules`… | A · M | Weekly-off policies (soft/hard) |
| GET | `/availability` | A | Per-employee weekly availability |
| PUT | `/availability/:employeeId` | L | `{availableWeekdays,preferredStart?,preferredEnd?}` |
| GET/PUT | `/preferences` `/preferences/:employeeId` | A · own or M | Preferred off day/shift, brand prefs |
| PUT | `/employees/:id/skills` | M | Replace skill set |

## Notifications & audit

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/notifications` | A | Inbox + `meta.unread` |
| POST | `/notifications/read` | A | Mark all read |
| GET | `/audit?page&limit&action&entity` | M | Audit trail with diffs |

## Common error codes

| Code | Status | Meaning |
|------|--------|---------|
| `VALIDATION_ERROR` | 400 | Zod rejection (`details.fieldErrors`) |
| `UNAUTHORIZED` | 401 | Missing/invalid token or credentials |
| `FORBIDDEN` | 403 | Role insufficient |
| `NOT_FOUND` | 404 | Missing resource/route |
| `CONFLICT` | 409 | Invalid state (published roster, locked entry, duplicate, workflow) |
| `RATE_LIMITED` | 429 | Too many requests |
