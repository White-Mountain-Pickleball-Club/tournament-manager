---
verdict: PASS
ui-diff: 7fca3edd5d23f50c
base: 781318c537734b01ff299245c4437275610ed65d
tip: 4570718d470c706c3170a8bf135d072f3f717093
branch: feature/team-list-partner-status
date: 2026-12-27
rendered: yes (network-mocked Playwright, dev server :5223)
critic: same critic as 1cde3d4114a52374, re-grading what changed since (D-0065)
---
## Findings
None that block.

## Notes (non-blocking)
- After a failed refetch with older data loaded, one player can read two ways: Olive's team row says "Invited a partner · couldn't load who" while her waitlist row says "Invite to Nora New goes out when Olive pays". Introduced since the last PASS. It does not block because it needs a failed refetch and both sections sit under a failure panel with a retry. Fix: in BracketTeamsTab pass `pendingInvites={error ? null : data.pendingInvites}` to QueueView.
- "Invited Rob Bateman · invite not emailed yet" says both that Rob was invited and that nothing was sent. "Invite to Rob Bateman not emailed yet" is shorter and matches the unpaid line. The row also doesn't say where to send it; Resend is on the Attendees page.
- Two failure panels at once (above the teams, above the waitlist) are clear: each names what failed beside the part it affects, and one retry drives both.
- 2-pool bracket at 390: the Team cell is still narrow, so partner lines run several lines. Nothing is cut off.
- Already there, not graded: several filled buttons on the Teams tab, the offer pill collapsing in the narrow Team column, the Feedback button overlapping content at 1280.

## Screens checked
- Teams tab, paid player whose invite was never emailed: 1 pool at 390 viewed; 1 pool at 1280 and 2 pools at 390 and 1280 captured and asserted (text present, no sideways scroll)
- Teams tab, load succeeded then refetch failed, both panels showing (390, 1280) — viewed
- Supplied mock tests re-run: 12 passed
- Carried from 1cde3d4114a52374, not viewed again: /waitlist, retry states, loading, wizard
- Wizard with LoadRetry, "Partner … is on the waitlist" and "No partner yet": read from code only
- Shots: .design/shots/7fca3edd5d23f50c/
