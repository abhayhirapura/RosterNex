# Scheduling Engine

Location: `server/src/scheduling/`
Design goals: **deterministic**, **explainable**, **constraint-correct**, fast (<200 ms for a
30-employee × 31-day month), and independently testable.

## Pipeline

```
loadSchedContext(year, month)          # employees, brands, rules, leave, holidays …
        │
        ▼
generateRoster(ctx)                    # engine.ts — builds every DailyRosterEntry
        │
        ▼
validateRoster(ctx, entries)           # validation.ts — independent re-check
        │
        ├── persistConflicts()         # + attachSuggestions() via recommendBackups()
        ▼
metrics { coveragePct, blocking, warning, generationMs }
```

Validation is deliberately **not** shared with generation: it re-derives the truth from
persisted entries, so a manual edit or an approved leave can never "pass" by construction.

## Calendar model

`calendar.ts` answers *is this brand/process open on this date?*

| Calendar | Rule |
|----------|------|
| **A** | 365-day operations — open every day (custom weekdays ignored) |
| **B** | Mon–Sat, **open on Sundays**, closed on public holidays |
| **C** | Mon–Sat, **closed on Sundays and public holidays** |

Overrides (highest precedence first): process date-exception → brand date-exception →
brand `customWorkingWeekdays` → calendar default. Date exceptions can force
`open`/`closed` per date.

## Demand

For each open date, for each active brand × process config:

```
required = config.minStaffingByWeekday[wd] ?? config.defaultMinStaffing ?? process.defaultMinStaffing ?? 1
```

Shift requirements come from `config.shiftRequirements` (else process `defaultShift`, else `GEN`).
Difficulty = number of eligible employees (rarest demands scheduled first).

When a saved roster is revalidated, coverage counts distinct eligible workers per demand. Approved leave, comp-off, or a change in availability can reduce coverage even while the old shift remains visible for repair.

## Eligibility (`eligibility.ts`)

An employee may cover a demand only if **all** hold:

- employee `active`; brand/process `active`
- no approved leave / comp-off on that date
- availability record allows the weekday (or explicit date exception)
- no **mandatory** weekly-off hit (`weeklyoffrules.mandatory`, employee-anchored offs)
- holds every skill the process requires (or brand-level requirement)
- pod rule: same pod as the brand, or `crossPodEligible`
- an active **resource assignment** (primary or backup) for brand (+ process when set)
- not already covering the exact same brand/process/shift that day
- remaining daily capacity ≥ process workload units
- under `maxBrandsPerDay` / `maxProcessesPerDay` limits
- shift compatibility: existing working shifts that day are compatible
  (same shift or listed in `shift.compatibleWith`)

Soft signals (penalise, never block): preferred-off day hit, preferred-shift mismatch,
pending leave, avoid/preferred brands, brand ≠ pod, month-load fairness.

## Generation (`engine.ts`)

Deterministic greedy with stable tie-breaking:

1. **Sort demands** by (date, difficulty ↑, brand, process, shift).
2. **Score candidates** (higher wins):

   | Signal | Δ |
   |---|---|
   | Primary assignment for brand | +100 |
   | Backup assignment | +60 |
   | Process-specific assignment | +20 |
   | Preferred shift matches | +15 |
   | Preferred brand | +10 |
   | Avoided brand | −30 |
   | Brand in another pod | −25 |
   | Current month workload | −8 × load |
   | Preferred-off day hit | −40 |
   | Pending leave | −50 |
   | Brands already used today | −5 × n |

3. **Assign** the winner; merge into the employee's day (compatible shifts append to the
   same day, otherwise a second entry with a compatible shift code).
4. **Preferred-off repair pass** — bounded iterations: if a working employee hits their
   preferred/mandatory off day and a backup can take all their allocations without creating
   a gap, move the work (explanations recorded).
5. Employees with **no allocation** on a working day receive a `weeklyOff` entry
   (anchored rotating/fixed weekly-off day), otherwise `working` with empty allocations
   is avoided.

Locked entries (manually locked) are **preserved verbatim** across regeneration.

## Validation & conflict taxonomy (`validation.ts`)

| Type | Severity | Meaning |
|------|----------|---------|
| `uncoveredCoverage` | blocking | Required staffing not met for an open demand |
| `zeroAvailableStaff` | blocking | Demand open but nobody eligible at all |
| `insufficientStaffing` | blocking | Partial coverage (actual < required) |
| `overlappingShifts` | blocking | Incompatible shifts stacked on one day |
| `capacityExceeded` | blocking | Daily workload units > capacity |
| `assignedOnLeave` / `assignedOnCompOff` | blocking | Working while on approved leave/comp-off |
| `invalidSkill` | blocking | Assigned without required process skill |
| `invalidAssignment` | blocking | No active resource assignment for brand/process |
| `weeklyOffViolation` | blocking* | Work on a **mandatory** weekly-off day |
| `availabilityViolation` | blocking | Working on an unavailable weekday/date |
| `lockedEntryConflict` | blocking | Locked entry contradicts a hard rule |
| `inactiveReference` | blocking | Entry references inactive employee/brand/process |
| `preferenceViolation` | warning | Work on *preferred* (soft) off day / shift mismatch |
| `maxBrandsExceeded` / rest warnings | warning | Soft policy breaches |

Blocking conflicts gate `approve` and `publish`.

## Backup recommendations (`backup.ts`)

`recommendBackups(ctx, demand, entries, limit)` returns candidates that:

- pass full eligibility, have remaining capacity, and do **not** already cover the demand

Scored with reasons (explainability requirement):

```
+100 primary assignment      +80 backup assignment      +20 process-specific
+25  required skill          +20 same pod               +15 prior brand familiarity
+10  preferred shift         +10 not on preferred off   +5  cross-pod eligible
+10 × remaining capacity     −4 × month-to-date load    (+ fairness note)
```

Used in two places:

1. After generation/revalidation, top candidates are attached to blocking
   coverage-type conflicts (`suggestedBackups`).
2. `POST /rosters/:id/recommend` computes them on demand for the conflict center UI.

`POST /rosters/:id/backup` applies a candidate (creates/updates the employee's working
entry with an `asBackup` allocation) and immediately revalidates.

## Performance

- Complexity≈ O(demands × employees × log) with pre-indexed maps; typical Dec-2026 run
  (750+ demands, 30 employees) completes in ~120–150 ms including persistence.
- Determinism: same context ⇒ byte-identical entries (no randomness anywhere).

## Test coverage

- `engine.test.ts` — coverage, multi-shift days, leave/comp-off/availability outcomes,
  locked-entry preservation, capacity/brand limits, preferred-off repair, infeasible date.
- `calendar.test.ts` — calendar A/B/C, exceptions, holidays.
- `validation.test.ts` — each conflict type, severity split, warning-only preference hits.
- `backup.test.ts` — ranking order, reasons, exclusion of ineligible/overloaded staff.
- Integration — end-to-end generate → workflow → edit → revalidate → export.
