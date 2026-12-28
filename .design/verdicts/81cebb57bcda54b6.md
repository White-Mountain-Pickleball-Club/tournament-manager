---
verdict: PASS
ui-diff: 81cebb57bcda54b6
base: f31340bb571c63a844b6586e67dcbb248f5177bb
tip: feec40a7e940ba07a0222a5d7c915f5a3e592ba5
branch: feature/change-request-mark-done
date: 2026-12-27
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
None blocking. Checked in this round:
1. Two saves that both fail each keep their own message on their own row (the note in 11f3b3cfcda79f5b).
2. A request someone else closed first keeps its full card, with their status, their note, "Someone else already changed this request, so yours wasn't saved." and Reopen. Nothing overflows at 390, 1280 or 320.
3. The Undo line shows on the Open tab only; All shows the card.
4. While a row saves from its panel, the outcome is disabled, the note is read-only and that row's buttons are dimmed.

## Notes (non-blocking)
- web/src/pages/admin/ChangeRequestsPage.tsx, `mine` (#9): tapping Reopen on a request someone else closed clears the message, so the card turns into the green line "Marked Marlo O'Donnell's request as denied. Saving…" until the save lands. If that reopen fails, the green line stays, with "Couldn't reopen this request" under it and the other organizer's note hidden. The line is true of the request but reads as this person's action. It needs a second step after a rare clash, so it does not block. Fix: remember these rows in their own set instead of reading it from the error text, and keep the full card for them.
- When someone else got there first, a note typed in Respond leaves the screen with the panel, and keyboard focus falls to the page body.
- Focus lands on Reopen after Mark as done in All, now measured.
- Pre-existing: a failed page load shows the raw server message; opening Respond on a second row discards a note typed in the first; the floating Feedback button can cover part of a card at 1280.

## Screens checked
- /admin/demo/tournaments/winter-open/change-requests at 390x844, 1280x800 and 320x844, network mocked — saving from the panel, closed first by someone else, reopening that request, that reopen failing.
- 390 only — two failed saves, normal close, Mark as done in All.
- States this commit does not change were rendered in 11f3b3cfcda79f5b and d4fa4dc34e2baa26.
- Branch spec: all 11 tests pass.
