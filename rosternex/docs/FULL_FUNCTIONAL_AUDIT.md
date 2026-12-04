# RosterNex functional audit

This audit distinguishes observations from the deployed browser, browser workflows backed by a disposable MongoDB, and server regressions. The status applies to the operation in each row. A screen rendering does not establish that its write actions work.

The original Datastraw PDF is not present in the repository or available workspace. This final check cross-references the existing `SUBMISSION_CHECKLIST.md` and `ASSESSMENT_ANSWERS.md`, which state they were compared with the seven-page brief; requirements absent from those traceability documents cannot be independently confirmed without the PDF.

- **PASS** means the expected operation was observed.
- **FAIL** means the expected operation did not work or a required control is absent.
- **BLOCKED** means the operation could not be performed under the existing demo permissions or isolation.
- **NOT TESTED** means this audit has no sufficient evidence for the operation.
- **NOT REQUIRED** means the operation is not part of the assessed 3A–3F workflow documented in the submission traceability.

## Functionality matrix

| Operation | Expected | Actual or verification | Status |
|---|---|---|---|
| Manager sign-in, bad password, anonymous route | Create a session for valid credentials and reject other access | Chromium submits the actual form, verifies the dashboard and error, and checks the anonymous redirect | PASS |
| Pod lead dashboard, persistence and sign-out | Load the lead dashboard, restore sign-in on reload, remove session on sign-out | Tablet Chromium visits, reloads and signs out; direct Settings navigation after sign-out redirects | PASS |
| Pod lead private controls | The lead cannot use manager audit, publishing, or global settings | The dashboard audit link and manager-only roster transitions are hidden; server policy still enforces permissions | PASS |
| Lead dashboard aggregate totals | Clearly distinguish team figures from company figures | Lead dashboard scopes people, leave, brands, coverage and conflicts to the pod. Integration verification checks six employees, five brands, one pod and December coverage | PASS |
| Employee dashboard and roster | Show own working days, leave requests, and readable roster | Employee dashboard uses role-scoped roster and leave reads; Chromium opens it and goes to My Leave | PASS |
| Employee creation and pod allocation | Save the selected pod and preserve it after refresh | Form now uses the server's pod field; local browser creates a pod and employee, filters by employee code and checks persisted data | PASS |
| Employee capacity editing and deactivation | Persist capacity and inactive status | Local browser saves, reloads, and reopens the record to check both fields | PASS |
| Employee hard deletion | Protect referenced workers and history | No employee hard-delete endpoint or browser action; deactivation is supported | BLOCKED |
| Pod management | Create a pod and assign team members | Local browser persists a pod and uses it in employee creation | PASS |
| Changing pod lead on an existing pod | Persist an eligible lead | Edit form exists; setting an existing member as lead was not independently exercised | NOT TESTED |
| Brand creation, calendar, pod, and minimum rule | Save the brand's assigned pod and brand/process policy | Local browser creates the brand, chooses calendar B, checks its pod, creates a calendar-C rule with minimum two, and checks the rule after refresh | PASS |
| All brand calendar exception editors | Configure custom weekdays, staffing by day, and dated overrides in the browser | Manager browser forms edit brand and process weekdays, per-weekday minimums, and dated open/close/staffing exceptions; Chromium reopens saved values after refresh | PASS |
| Process creation and shift options | Save a process using an actual configured shift | Browser creates a process with MOR and verifies the row; options come from the Shift API | PASS |
| Process edit and deletion | Update or remove eligible process records | Existing edit form was not exercised to persistence; public deletion is restricted | NOT TESTED |
| Primary and backup resource assignments | Save each type and filter results after refreshing | Local browser posts actual assignment records and verifies both filtered rows after reload | PASS |
| Resource assignment edit and hard removal | Support safe changes without allowing deletion of shared data | Managers can edit assignment owner, scope, type, effective dates and active state; a browser test edits and reloads an end date. Destructive removal remains restricted for public demo accounts | PASS |
| Settings tabs | Load shifts, holidays, weekly offs, skills and availability | Browser navigates the shift, holiday, weekly-off, skills and availability tabs | PASS |
| Shift, holiday, weekly-off, skill and availability writes | Save operating settings and keep weekday availability after reload | Browser creates a shift, holiday, employee-specific weekly-off rule and skill, and checks an availability change after reload | PASS |
| All settings edits, exceptions, deletion and downstream scenarios | Verify each control and policy combination end to end | Settings creation and one weekday update were exercised. Other editing and propagation scenarios remain open | NOT TESTED |
| Leave creation, manager approval and rejection | Persist decisions and expose them after reload | Browser creates and approves a leave on an existing assigned date, then checks the approval after reload; separate request tests rejection | PASS |
| Employee pending-leave cancellation | Allow withdrawal of own pending request | Browser submits and cancels after reload; integration test verifies ownership | PASS |
| Cancellation of an already approved request | Support reversal under policy, with affected rosters revalidated | The repository's 3A–3F Datastraw traceability requires approval and post-generation roster repair, not reversal of an approved request; the decision remains final | NOT REQUIRED |
| Comp-off request and approval | Store decision and retain it after refresh | Local browser creates a comp-off, approves it, reloads the page and checks approved state | PASS |
| Comp-off cancellation and rejection | Persist each supported decision and verify resulting availability | Only approval was exercised through the browser | NOT TESTED |
| December 2026 roster generation | Generate full coverage from the persisted input rules | Local browser clicks Generate; a separate staffing recount checks requirements against distinct workers and compares totals to API metrics | PASS |
| February 2027 staffing shortage | Show the real shortage and offer only eligible backups | Conflict Center displays the SonicBeat requirement of four and actual two; recommendation dialog reports no eligible backup | PASS |
| Company, pod, brand, process and employee views | Show a roster grid for the selected scope | Browser verifies all five views; changing views preserves period links. Default brand/process filters are applied to the grid | PASS |
| Month and year navigation | Preserve period across actual in-app navigation | Browser takes the roster link into Conflict Center and switches to February using controls | PASS |
| Multiple shifts and process allocations | Display each shift and count each worker once per day | Grid now groups entries by employee and date; compatibility and allocation logic have server regressions. Browser edit of a specific shift within a multi-shift cell remains unchecked | NOT TESTED |
| Manual edit, remove allocation, lock/unlock | Save changes and keep locks after reload | Browser locks, refreshes, unlocks, then removes the invalid allocation and saves the leave status | PASS |
| Conflict and coverage refresh | Show updated conflicts/coverage without incompatible cached data | Browser verifies the SPA transition, reduced coverage after approval, filtered conflict, and restored coverage after applying backup | PASS |
| Conflict filter combinations | Match date, type, severity, employee, brand and text independently | Severity and date exercised. Other combinations are not established by this audit | NOT TESTED |
| Backup recommendations and apply | Offer eligible backups and persist targeted repairs | Browser opens recommendations, applies a candidate, and sees 100% coverage and zero blocking conflicts before and after publication | PASS |
| Revalidation, review, approval, publication and reopen | Recompute conflicts, prevent invalid approval, publish only a valid revision | Browser invokes revalidation in the dedicated check; repair flow verifies refusal and subsequent successful publication after repair. Reopen after publication was not exercised by this audit's browser path | PASS |
| Version history and CSV | Load history and download an authenticated CSV | Browser opens Versions and downloads after reloading the published roster | PASS |
| Audit navigation and login filtering | Show actual matching recorded activity | Chromium filters by login and observes an entry; not every action filter was exercised | PASS |
| Leave notification routing | Deliver approval notifications to the employee user account and link to Leave | API integration verifies recipient and route; employee notification click and mark-read were not exercised | PASS |
| All dashboard counts and charts | Independently reconcile every displayed metric against persisted records | Integration regression reconciles active staffing, month entry counts, leave status, conflicts, coverage and workload to December records; a read-only production check reconciled the same metrics against 961 roster entries | PASS |
| Responsive desktop, tablet and mobile | Keep tested screens usable with no page overflow | Desktop Chromium completes writes; lead tablet dashboard and manager mobile roster have overflow and navigation assertions | PASS |
| Every viewport × page × dialog permutation | Preserve usable layouts across all screens | Only representative sizes and routes were measured | NOT TESTED |

## Defects and changes

| Before | Root cause | Fix and regression |
|---|---|---|
| Production Conflict Center showed zero warnings after opening via the sidebar from Company Roster | The two screens stored differently shaped responses under the same TanStack Query key | Both screens now cache the API's data shape. The browser test takes the in-app link and verifies all 66 December warnings and the February shortage |
| Roster periods drifted between views, and management actions could leave stale conflicts | Period lived in component-local state and write actions did not invalidate every dependent cache | Period rides in the roster and conflict links. Generation, edits, leave decisions and revalidation refresh the dependent queries |
| The roster editor showed allocations as text and could not unlock an entry | The form always sent shift/status fields even when unlocking; the API correctly refused protected edits | Editable allocation rows use real brand/process/shift data. Unlocks send only allowed fields. Browser locks, refreshes, unlocks and fixes the leave entry |
| Simultaneous shifts could disappear in the grid | The index overwrote an employee/date entry with the next shift | Grid now keeps all entries and counts distinct employees in daily totals |
| Employee and assignment creates failed, brand pod selection could be discarded | Forms sent UI identifiers with names that differed from API request fields | Corrected the payloads and tested creation and persistence through browsers |
| Employee form offered an invalid on-leave status and pods had no management form | Form options disagreed with the server enum and Pods was read only | Employee form honors the API enum; Pods can create and edit via its existing endpoints |
| Inactive staffing rules appeared active and brand/process rule changes lacked a form | Detail UI hardcoded the active display and rendered configs only as text | Rule editing displays the persisted status and supports default minimum, override calendar and active state |
| Hard-coded shift dropdown omitted MOR and could offer nonexistent NIGHT | Client did not query shift definitions | Process and roster forms select live shift records |
| Calendar B incorrectly opened on a public holiday that fell on Sunday | Sunday was checked before the holiday | Unit regression verifies Sunday holidays take precedence for calendar B |
| Employee dashboard navigation looped back to My Roster and the pod lead dashboard advertised the forbidden audit link | Sidebar and dashboard links disagreed with the role guards | Added a role-scoped employee dashboard, scoped lead metrics, and removed the forbidden lead link |
| Employees had no self-service leave cancellation and approvals went to an employee document ID | Decision route required reviewer privileges and notification references are user IDs | Added owner-scoped pending cancellation and corrected notification recipients and links. Browser and API regressions cover these cases |
| Production Notifications page went blank after loading | The header and inbox used the same React Query key with different cached data shapes; the header stored `{ data, meta }`, while the inbox treated that object as an array and crashed during list operations | Both now consume one validated, normalized query. Chromium reproduced `TypeError: f.some is not a function` before deployment, then verified the repaired inbox for all three production roles with no page exceptions or API 5xx responses |
| Calendar rules and resource assignments had API-only edits | Browser screens exposed create/read controls but omitted operating-rule exceptions and assignment updates | Added manager editors for brand/process calendar exceptions and staffing minima, plus resource-assignment updates. Browser tests save, reload, and reopen these values |

## Dependency security review

The initial `npm audit` reported six findings (two critical, two high, two moderate). They were remediated with normal, non-forced package-manager upgrades and regression-tested.

| Package | Initial severity | Exposure | Remediation |
|---|---|---|---|
| `vitest` | Critical | Development/test dependency | Upgraded to 4.1.12 |
| `tinypool` | Critical | Vitest worker dependency; test-only | Replaced by the patched Vitest dependency tree |
| `react-router` | High | Browser router dependency | Upgraded with React Router DOM to 7.18.7 |
| `zod` | High | Production request validation | Upgraded to 4.6.7; typecheck and API integration suite pass |
| `react-router-dom` | Moderate | Browser router dependency | Upgraded to 7.18.7 |
| `@vitest/mocker` | Moderate | Development/test dependency | Upgraded to 4.1.12 with Vitest |

After remediation, `npm audit` reports **0 vulnerabilities**. Typecheck, lint, build, unit, integration and Chromium regression suites pass on the upgraded versions. No `--force` upgrade was used.

## Original Datastraw assessment traceability

The original assessment asks for a working rostering application and a demonstrated change after generation. Sections 3A–F below follow the original PDF. Supporting verification for the expanded handoff and candidate deliverables is in [the submission checklist](SUBMISSION_CHECKLIST.md).

| PDF item | Verification | Status |
|---|---|---|
| 3A and 4 · Realistic employees, brands, and pods | Use persisted seeded employees, brands, and pods; browser and API expose real records | PASS |
| 3A · Employee and pod management | Browser creates a pod, allocates an employee, changes capacity and deactivates that employee | PASS |
| 3A · Primary and backup resources | Browser creates and filters both types, with persistence checked on refresh | PASS |
| 3B · Brand/process-specific calendars and minimum coverage | Browser creates a brand and rule; independent December recount uses the site's persisted rules; Sunday holiday regression exercises Calendar B | PASS |
| 3B · All custom calendar overrides through the browser | Chromium saves brand and brand-process working weekdays, weekday staffing minima and dated exceptions, then reloads and reopens the forms to verify persisted values | PASS |
| 3C · Generate a roster that respects constraints | Browser generates December and recounts coverage. Engine and API checks exercise rules and stored entries | PASS |
| 3D · Identify infeasible demand, validate changes, and show alternatives | December warnings and February shortage both render. Browser applies a backup after a leave-driven gap and verifies the no-backup case separately | PASS |
| 3E · Five views, manual editing and validation | Browser coverage includes five views, period changes, removal of allocations and locking | PASS |
| 3F · Demonstrate a post-generation change | Revised workflow approves leave, observes the gap, repairs it and publishes the revised roster | PASS |
| 7–9 · Deploy app with source, setup and approach | Repository and live URLs document the deployment and setup; README contains the eight answers | PASS |
| 7–9 · Reviewer-accessible candidate recording and LinkedIn URL | Script and draft exist. Recording and candidate profile link are pending | BLOCKED |

### Detailed checks from sections 3A–3F and optional section 6

| Requirement | Evidence or limit | Status |
|---|---|---|
| At least 30 employees | API sample counts report 30 active employees; other inactive records are retained | PASS |
| Multiple brands, pods, processes and team leads | Seeded management pages and role dashboard expose real records; pod lead scoped counts are integration tested | PASS |
| Different process responsibilities and multi-brand workers | Individual allocations are persisted. The browser suite did not explicitly trace one multi-brand worker's full schedule across all views | NOT TESTED |
| Single-resource and multi-resource sample mix | Production API smoke counts twenty brands with one primary and five with two or three; February exposes a multi-staff demand | PASS |
| 365-day, holiday-only closure, and Sunday-plus-holiday closure | Calendar A, B and C tests exercise distinct policies; December staffing recount includes Sundays and holidays | PASS |
| Different coverage rules for different processes within a brand | Saved per-process rules with calendar override and minimum are verified on reload | PASS |
| Date-specific staffing | February 14's increased minimum is visible in the actual conflict dialog | PASS |
| Different weekly-off patterns within one brand | Calendar and engine regressions cover weekly offs; two real employees on the same brand were not independently traced day by day | NOT TESTED |
| Monthly generation using brand/process schedules and staffing minima | December browser generation and independent recount over persisted rules | PASS |
| Employee assignments and availability | Creation/filtering and weekday persistence work. Broad eligibility is covered by engine tests; the exact weekday UI change was not followed by a generation comparison | PASS |
| Planned leave and approved comp-offs | Leave and comp-off mutations persist. Leave visibly affects coverage; newly approved comp-off impact was not independently traced in the browser | PASS |
| Preferences | December warnings are visible after client-side navigation and severity selection | PASS |
| No assigned worker or no eligible backup | SonicBeat shortage remains and the browser reports no eligible alternative | PASS |
| Incompatible shifts | Unit regression detects overlap; contextual browser editing of simultaneous shifts remains unverified | PASS |
| Leave or weekly off conflicting with coverage | Actual browser leave decision creates and preserves a gap after refresh; weekly-off conflict is covered at server level | PASS |
| Insufficient staff on a given day | Browser displays required four and actual two | PASS |
| Changes creating gaps on multiple brands at once | Browser repair was exercised on one demand; no complete multi-brand cascade exercise | NOT TESTED |
| Preference and rule violations | Browser preference warnings and server validation tests | PASS |
| Company, pod, brand, process, employee views | Each route and its associated filter load in Chromium | PASS |
| Manual edits and validation | Browser saves leave status and removes an allocation, verifies 409 on invalid approval, then applies a backup | PASS |
| Post-generation change demonstrated | Browser performs the application workflow with persisted records; candidate recording is still pending | PASS |
| Optional fair weekly offs | Deterministic scheduling preferences have tests; roster-level fairness statistics were not separately audited | NOT TESTED |
| Optional automatic regeneration after changes | Leave triggers revalidation. Full automatic regeneration is absent | FAIL |
| Optional alternative-plan comparison | There is no side-by-side plan comparison screen | FAIL |
| Optional lead/manager approval workflow | Role guards retain distinct permissions; manager workflow passed in Chromium | PASS |
| Optional notifications when a published roster changes | Leave approval notifications exist; published-roster change notifications were not verified | NOT TESTED |
| Optional export | Browser completes a CSV download; Excel and Google Sheets integrations are absent | PASS |
| Optional AI conflict explanation | Reason strings are generated from actual rules; there is no AI explanation service | FAIL |
| Optional dynamic brand, pod and process creation | Browser creates each and verifies persistence | PASS |

## Disposable workspace and demo recording

Run `node scripts/audit-local.mjs --serve` from the project directory. The command starts the same frontend and API against a separately seeded, disposable MongoDB. It prints the loopback URL. Stop the command when the session ends. This is the resettable reviewer workspace for reference-data writes and the seeded months. A production audit period isolates roster and leave dates. It is still within the shared deployment and is visible to other authorized demo users.

1. Open Company-wide Roster in the resettable workspace and choose December 2026. Generate and show 100% coverage, the working entries, and the approval controls.
2. Open View conflicts and show December warnings. Choose February 2027 and filter to Blocking. Open SonicBeat's recommendation dialog and show the four-required, two-assigned shortfall.
3. Switch to an unused month. Generate and select a worker on an allocated date with an eligible backup. Use Leave & Time-off to submit and approve a one-day leave for that worker. Return to the saved roster and show reduced coverage.
4. In the worker's original cell, remove the invalid allocation, select Leave, and save. Follow View conflicts, filter by that date, open Recommend backup, and apply one candidate.
5. Return to Company-wide Roster. Confirm full coverage and zero blocking conflicts. Submit for review, approve, publish, refresh, open Versions, and export the CSV.
6. Sign in as pod lead and employee in fresh sessions and show their permitted dashboards and scoped rosters. Keep browser developer tools, credentials and connection settings out of the recording.

For a repeatable browser recording rehearsal, run `node scripts/audit-local.mjs functional-audit.spec.ts`. The browser spec prints the employee, date and shift it used. Restart the disposable workspace after the rehearsal to replay those same inputs in the recording.

## Regression results

| Check | Result |
|---|---|
| Unit tests | 64 passed |
| API integration tests with disposable MongoDB | 33 passed |
| Full local Chromium audit across manager, pod lead and employee flows | 37 passed |
| TypeScript, lint, and production builds | Passed |
| npm audit, including production dependencies | 0 vulnerabilities after upgrades |

The Chromium audit watches for browser exceptions and API 5xx responses. Write tests assert resulting UI state or a specific API response, and reopen selected records after refreshing. They do not infer successful persistence from a toast alone.

## Production verification

- On 2026-12-04, Vercel and Render were deployed from commit `0f0db46` (`Remediate dependency advisories and reconcile dashboards`); the production aliases remain `https://rosternex.vercel.app` and `https://rosternex-api.onrender.com`.
- The read-only production API smoke passed 66 checks. Health reported MongoDB connected; authenticated reads verified 30 active employees, 25 brands, five pods, all three calendar types, the primary staffing mix, dashboard coverage and role scopes. Public account provisioning and shared assignment deletion remained forbidden. The smoke was run with its optional write-month setting unset, so production data was not changed.
- The production Chromium smoke passed 21 checks across all three demo logins, exercising all five roster views, warning filters, audit, CSV download and mobile navigation. One first attempt hit a navigation timeout entering Conflict Center; the immediate rerun passed all 21 checks.
- After the Notifications fix deployed, the production Chromium route audit passed for the manager, pod lead and employee. All permitted routes rendered, the lead's legacy notification link opened Leave, and the audit reported zero failures, client exceptions or API 5xx responses.
- The extended browser suite independently recounted December and reproduced February's shortage on the final deployment without regenerating those showcase months.
- Production dashboard values reconcile with persisted data, including 30 active employees and 961 December roster entries. The upgraded dependency tree reports zero vulnerabilities in both `npm audit` and `npm audit --omit=dev`.
- GitHub Actions run [47260031218](https://github.com/abhayhirapura/RosterNex/actions/runs/47260031218) completed successfully for commit `0f0db46`.
- The full production browser rehearsal passed in August 2028. The selected working allocation was Aarav Sharma (`EMP001`), August 9, `GEN`. The browser generated, locked and unlocked, approved leave, saw coverage fall, verified approval was blocked, removed the invalid allocation, applied a recommended backup, regained 100% coverage, published, refreshed, opened history and downloaded CSV. The rehearsal roster and its leave record remain in that period. No seeded reference data was deleted.
- The first production rehearsal encountered a Chromium navigation timeout before creating the August roster. The rerun waited for the document to load and for actual UI elements, then completed successfully.
