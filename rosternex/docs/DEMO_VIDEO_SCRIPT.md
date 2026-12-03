# RosterNex demo video

Target runtime is 4 minutes 30 seconds. Use an isolated, seeded local instance for the write-heavy walkthrough so the public demo remains predictable. Keep the live site open in a separate tab for the introduction.

| Time | Screen and action | Suggested narration |
|---|---|---|
| 0:00–0:30 | Open the live dashboard as operations manager. Show the app and repository URLs. | “RosterNex schedules operations staff across multiple D2C brands. A person can support several processes, and every brand can have a different calendar, staffing requirement, and backup pool.” |
| 0:30–1:05 | Open Employees, Pods, Brands, and Assignments. Open a brand’s detail panel and compare calendar types. | “Employees belong to pods and have skills and capacity limits. Brand-process policies define when coverage is required. Primary and backup assignments define who can provide it.” |
| 1:05–1:45 | Switch to the local instance. Open Company Roster, select December 2026, and generate. Open Pod, Brand, Process, and Employee views. | “The engine expands the calendars into daily shift requirements and assigns eligible employees. December reaches full coverage in the seeded scenario. Each view uses the same roster entries with a different filter.” |
| 1:45–2:40 | In Company Roster, identify an employee on a working date and note their brand and process. Open Leaves, submit and approve leave for that employee on that date. Return to Conflict Center and filter by date and blocking severity. | “When approved leave changes availability, RosterNex revalidates the affected roster. The conflict records show which work still needs staff and which assignment is no longer valid.” |
| 2:40–3:30 | Open the relevant conflict and inspect backup reasons. Remove the invalid allocation in the roster editor, then apply an eligible backup if available. Revalidate and compare the blocking counts. | “The recommendations rank eligible employees using their assignments, load, and preferences. Applying a recommendation updates the targeted shift. Any gap that still lacks an eligible employee remains visible.” |
| 3:30–4:05 | Show February 2027’s blocking scenario, then December’s Versions and Audit screens. Download CSV from a roster. | “February includes an intentionally infeasible requirement. Blocking conflicts prevent approval or publication. Versions and audit events preserve the workflow history, and CSV rows follow the signed-in user’s access.” |
| 4:05–4:30 | Sign in as employee and open My Roster. Finish with the architecture and links. | “Employees see their own roster and leave. Pod leads work within their team. The React client uses an Express API backed by MongoDB, and an independent TypeScript scheduling engine handles generation and validation.” |

## Recording checklist

- Rehearse the leave and backup scenario on a disposable local seed. Choose a date and allocation with an eligible backup before recording.
- Reset only the disposable local fixture if the rehearsal changes it.
- Check that the public homepage and API health load before recording. Allow time for Render to wake up.
- Keep browser tabs with environment settings, tokens, and Atlas connection information out of the recording.
- Verify playback, audio, duration, and reviewer access after uploading. Add the recording link and LinkedIn profile to the submission draft.

## Browser rehearsal

Use [the full functional audit](FULL_FUNCTIONAL_AUDIT.md) for the resettable workspace and exact steps from generation through leave approval, repair, publication, and export. Start the local workspace with `node scripts/audit-local.mjs --serve` to rehearse without changing the public showcase.
