# Sample Data

Seeded by `server/src/seed/` (`npm run seed`, idempotent; `FORCE=true` wipes first).

## Accounts (password `Demo@12345` for all)

| Role | Email |
|------|-------|
| Operations Manager | `manager@rosternex.demo` |
| Pod Leads | `lead.cx@`, `lead.gr@`, `lead.rt@`, `lead.op@`, `lead.ql@rosternex.demo` |
| Employees | `emp.cx@`, `emp.op@rosternex.demo` (other employees get `emp<code>@rosternex.demo`) |

## Structure

- **Pods (5)**: `cx` (Customer Experience), `gr` (Growth), `rt` (Retention), `op` (Operations), `ql` (Quality).
- **Employees (30, all active)**: `EMP01`–`EMP30`, assigned round-robin `i % 5` → pod; skills drawn
  from `S1`–`S5`; capacity 8 units/day; rotating weekly-off anchor.
- **Brands (25)**: `BR01`–`BR25`.
  - `BR01`–`BR20` — **single-resource** brands (one brand/process pair, min-staffing 1–2).
  - `BR21`–`BR25` — **multi-resource** brands (2–3 process configs each, higher min-staffing up to 4).
- **Processes (6)**: `P1`–`P6` (e.g. Inbox, Social, Escalations, QA, Reporting, Onboarding) with
  required skills and default shifts.
- **Brand×process configs**: every brand has ≥1 active config; min-staffing varies by weekday on
  some brands to exercise the calendar/weekly rules.
- **Shifts**: `GEN` (09–18), `EARLY`, `LATE`, plus a compatible pair (e.g. `LATE` ⇄ `NIGHT`) so
  multi-shift days are representable.
- **Resource assignments**: each brand's employees are assigned as primary (and backup where useful);
  cross-pod backups exist for a few brands to exercise recommendation logic.
- **Calendar mix**: brands split across calendar types A/B/C, with `customWorkingWeekdays` on some
  and a couple of date-exceptions (open/closed) to prove override precedence.
- **Weekly-off rules**: global 1-day rule (rotating anchors), one pod-level rule, and one
  **mandatory** rule on an employee to exercise hard enforcement.
- **Availability**: most employees available Mon–Fri (or Mon–Sat per pod); a few have restricted
  availability to create eligibility pressure.
- **Preferences**: mixed preferred off days/shifts, plus preferred/avoided brands — drives
  `preferenceViolation` warnings.
- **Leave/comp-off**: a handful of approved leaves in Dec 2026 and a pending leave; approved
  leave dates are excluded from eligibility by the engine.
- **Holidays**: a public holiday inside Dec 2026 (calendar B/C brands closed that day) plus one
  in the next month.

## Intentional demo scenarios

| Scenario | Where |
|----------|-------|
| **100 % coverage, 0 blocking, ~66 warnings** (preference violations) | Dec 2026 |
| **Infeasible date `2027-02-14`** — `BR23` requires 4 staff but only 2 eligible → `uncoveredCoverage`/`zeroAvailableStaff` blocking conflicts | Feb 2027 |
| Multi-shift day (compatible shifts stacked) | Brands with dual shift requirements |
| Locked-entry protection | Manual lock survives regeneration |
| Backup recommendations | Brands with spare eligible backups |

Regenerating the same month always yields identical results (deterministic engine).
