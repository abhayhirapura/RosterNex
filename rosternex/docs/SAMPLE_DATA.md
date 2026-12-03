# Sample Data

Seeded by `server/src/seed/` (`npm run seed`, idempotent; `FORCE=true` wipes first).

## Accounts (password `Demo@12345` for all)

| Role | Email |
|------|-------|
| Operations Manager | `manager@rosternex.demo` |
| Pod Leads | `lead.cx@rosternex.demo`, `lead.gr@rosternex.demo`, `lead.rt@rosternex.demo`, `lead.op@rosternex.demo`, `lead.ql@rosternex.demo` |
| Employees | `emp.cx@rosternex.demo`, `emp.op@rosternex.demo` |

## Structure

- **Pods (5)** cover Customer Experience, Growth, Retention, Operations, and Quality.
- **Employees** include 30 active and two inactive fictional people. Active employees have pod-based skills, daily capacity of two or three workload units, and fixed or rotating weekly offs.
- **Brands (25)** include 20 with a single brand-wide primary and five with two or three primary employees. Multi-resource brands include examples of both split and shared process assignments.
- **Processes (6)** include Customer Support (`CS`), Abandoned Cart Conversion (`ACC`), Retention (`RET`), NDR Management (`NDR`), Quality Audit (`QA`), and Escalation Management (`ESC`).
- **Brand-process configurations** define staffing, shifts, and applicable calendar overrides.
- **Shifts** include `GEN` (09:00–18:00), `EVE` (18:00–03:00), `MOR` (06:00–15:00), and `MID` (10:00–19:00). `GEN` and `EVE` are compatible.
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
| **Infeasible date `2027-02-14`** — SonicBeat Audio (`SBA`) raises its Customer Support staffing requirement to four and produces a blocking staffing conflict | Feb 2027 |
| Multi-shift day (compatible shifts stacked) | Brands with dual shift requirements |
| Locked-entry protection | Manual lock survives regeneration |
| Backup recommendations | Brands with spare eligible backups |

Generation is deterministic for the same month, inputs, and locked entries.
