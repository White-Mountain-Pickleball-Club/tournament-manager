---
verdict: PASS
ui-diff: 5eef7ac018f6be5c
base: 5332c1ba053c6142b6ddae24aaa2063099afed6f
tip: ce70781238036cde1f5c108baf77d79bffb68809
branch: feature/issue-1302-public-waitlist
date: 2026-12-18
rendered: no (no node_modules in worktree and the event_waitlist RPC / live data are not available here; graded from code against the diff and the neighbouring RosterPanel)
critic: fresh-context subagent (D-0065)
---
## Findings
None blocking.

## Notes (non-blocking)
- scan: path: screen (no .design/artefacts registry); graded all 21 items on the screen path.
- PublicTournamentPage.tsx:4038 → #14 — position number is 12px #888 on white (about 3.5:1). It carries meaning (queue place) so the 3:1 glyph floor holds, but body text floor is 4.5:1. It matches the existing roster's #888 secondary text (repo-established, #10), so a note; consider #666 across both.
- PublicTournamentPage.tsx:~3910 → #11 — "· N on waitlist" is appended to the count line; reads fine at 390 because the bar has flex-wrap. Not rendered, so wrap behaviour with the "Standings & games" link is from code only.
- PublicTournamentPage.tsx:~463 — an event_waitlist RPC error is silently treated as an empty waitlist (#3 stale/partial). Acceptable for a read-only supplementary list, but a failed load hides the waitlist and its count with no marker.
- WaitlistSection reuses RosterPanel's header/border/row styling (same 11px uppercase header, 7px 12px rows, #e5e7eb frame), no second component copy (#10). Rows are read-only, no actions, so #2/#7/#18 do not apply. Names use overflowWrap:anywhere so long doubles pairs "A & B" wrap at 390 rather than scroll (#13).
- The waitlist list shows only when the roster is open; the count in the toggle bar is visible when closed, so the waitlist's existence is disclosed (#4, #16). Zero waitlisted renders nothing (empty state correct for a supplementary section, #3).
- Standard silent on whether a headline count like "N on waitlist" (#20) must open its rows; here the toggle opens the roster that contains the Waitlist section, which I read as satisfying it.

## Screens checked
- Public tournament page event card roster bar + Waitlist section (390, 1280) — code review only: zero waitlisted, singles waitlist, doubles paired and unpaired entries, long names. Not rendered.
