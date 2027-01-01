---
verdict: FAIL
ui-diff: b314d0ddbd5bac65
base: e7e6a1f909f31ec15ee4c719c8207a308a58f303
tip: 7e5d4074e0713d88a3f454387158f493b45c6468
branch: claude/beautiful-johnson-ozc4fo
date: 2026-12-30
rendered: yes
complete: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/EventConsolePage.tsx:2137-2141 (Teams tab, an offered team in an event that has games; 390) → #13 — the new "Has games, so the offer can't be taken back. Remove deletes the team and its games." sits in the team-name cell, which the three stacked buttons squeeze to about 85 px. It wraps to 12 lines of 2-3 words each and makes the row about 480 px tall, with the name and pill beside it also broken up. On a phone the row is unreadable. → Put the note in the full-width row (under the whole row) or in the Remove dialog only, or give the name cell a minimum width so the note reads as two or three lines.
   Bin 1. The note is new in this change, and so are the added "Resend offer" button and its stacked actions column.
2. web/src/pages/admin/EventConsolePage.tsx:2136 (Teams tab, "Spot offered · unpaid" pill, with and without games; 390) → #13 — the pill is squeezed into the same narrow cell and wraps to four lines ("Spot / offered / . / unpaid"), so its dot lands on a line of its own. The extra Resend button makes the actions column wider than before. → Same fix; keep the pill on one line (`white-space: nowrap`) or let it sit below the row.
   Bin 1 (the pill existed at the base; the narrower cell comes from this change's extra button, so by D-0420 it is treated as introduced).

## Why this hash changed
The previous PASS was `6339d92ae657ddb6`, with later ones for this branch. The only UI-file change from the pre-merge branch (`d848932`) to this tip is `web/src/App.tsx`: the merge brought in main's share-link routes (+7 lines). The pull request's own hunks in EventConsolePage, EventQueue, TournamentWaitlistPage and LateResults, and the App.tsx `LateResults` lines, are unchanged. The hash moved because the base moved to e7e6a1f. The merge is not a design change.

## Owned elsewhere
None. There are no open `build:agreed` issues in this repo.

## Notes (non-blocking)
- Earlier verdicts passed this same code at 390. I looked at the 390 Teams render again, on its own, with a game on the offered pair; this is the one place I disagree with them. The no-games state (`teams-390.png`) is better but still shows finding 2.
- Remove dialog at 390 and 1280, with and without games or a payment: it reads well, buttons 44 px, no sideways scroll, closes after Remove. The lockout sentence is long but clear.
- Waitlist page at 390 and 1280: offered teams are gone from the list, copy points to the Teams tab, the event name links to Teams, the off-screen notice shows at the foot of the screen with Show and Dismiss. Fine.
- At 1280 the Teams row for a team with an offer stacks Resend and Take back offer above Edit and Remove, three rows. Acceptable, noted before.
- The e2e spec `mock-admin-waitlist-manage.spec.ts:84` ("pair is one row, reorder renumbers…") fails on this tip: `getByText(/Dee Last is now #1/)` matches both the in-page banner and the off-screen notice (strict mode). It is a test-selector problem, not a visual one. The other 36 mock specs, including offered-team at 320/390/1280, pass. Whether it also failed before the merge was not checked. Fix by making the selector specific (`.first()` or scope to `role=status`).
- wmpc-meta is not checked out here, so DESIGN_SYSTEM.md was not read.

## Screens checked
Chromium via the repo's mocked-network specs plus a throwaway spec (deleted afterwards). Shots in `.design/shots/b314d0ddbd5bac65/`.
- Teams tab (390, 1280) — with games and without; offered pair, half-offered pair, paid pair
- Waitlist page (390, 1280) — populated, with a waiting pair
- Remove dialog and its result (390, 1280) — no games / no payment, and games with a payment
- Not rendered: iPhone (WebKit), a real database, loading state of the Waitlist page
