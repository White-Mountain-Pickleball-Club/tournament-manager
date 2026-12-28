---
verdict: PASS
ui-diff: ab0dcdac70fe5161
base: 781318c537734b01ff299245c4437275610ed65d
tip: a1198ef4ace2e6d53537fe686826293831354b69
branch: feature/team-list-partner-status
date: 2026-12-27
rendered: yes (network-mocked Playwright, dev server :5223)
critic: same critic as 7fca3edd5d23f50c, re-grading what changed since (D-0065)
---
## Findings
None. Both notes acted on from 7fca3edd5d23f50c are fixed:
- After a failed refetch, the waitlist rows now say the same as the team rows ("Invited a partner · couldn't load who"); "Try again" brings the names back and clears both panels.
- A paid player whose invite was never emailed reads "Invite to Rob Bateman not emailed yet".

## Notes (non-blocking)
- 2-pool bracket at 390: the Team cell is still narrow, so partner lines run several lines. Nothing is cut off.
- The "not emailed yet" row doesn't say where to send it; Resend is on the Attendees page.
- Already there, not graded: several filled buttons on the Teams tab, the offer pill collapsing in the narrow Team column, the Feedback button overlapping content at 1280.

## Screens checked
- Teams tab, 2 pools, never-emailed invite (390 viewed; 1280 captured and asserted)
- Teams tab waitlist after a failed refetch, then a successful retry (390 viewed; 1280 captured and asserted; no sideways scroll)
- Supplied mock tests re-run: 12 passed
- Carried from earlier verdicts, not viewed again: /waitlist, retry states, loading, 1 pool, wizard
- Wizard with LoadRetry, "Partner … is on the waitlist" and "No partner yet": read from code only
- Shots: .design/shots/ab0dcdac70fe5161/
