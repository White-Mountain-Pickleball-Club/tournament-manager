---
verdict: PASS
ui-diff: 11f3b3cfcda79f5b
base: f31340bb571c63a844b6586e67dcbb248f5177bb
tip: 4da4abf7d99f3fd7a11744e4be6ccd5146be457f
branch: feature/change-request-mark-done
date: 2026-12-27
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
None blocking. The three findings of d4fa4dc34e2baa26 were tried again and are fixed:
1. Marking row 1 done keeps row 2's panel and its typed note (390, 1280, 320), also when the note is started while row 1 is still saving; focus then stays in the note.
2. Two rows save at the same time and both land. The saving row's buttons are dimmed and disabled; the other rows keep working.
3. "No open requests." shows below the strips at zero open, and the gap under the title is back.

## Notes (non-blocking)
- web/src/pages/admin/ChangeRequestsPage.tsx, `rowError` (#9): it holds one error, but saves can now overlap. When two saves fail, only the last row keeps its message; the first goes back to Mark as done with none (reproduced at 390). The row still correctly reads as open, so this does not block. Fix: keep errors in a map by request id.
- With a panel open on another row, the pressed Mark as done is replaced and keyboard focus falls to the page body rather than its strip.
- Focus lands on Mark as done after Undo and Reopen, and on the strip after closing in Open. Focus on Reopen after Mark as done in All was read from code, not measured.
- Pre-existing: a failed page load shows the raw server message; opening Respond on a second row discards a note typed in the first; the floating Feedback button can cover part of a card at 1280.

## Screens checked
- /admin/demo/tournaments/winter-open/change-requests at 390x844, 1280x800 and 320x844, network mocked — saving with another panel open, note kept, all closed, undo, reopen from All, long name. No sideways scroll.
- 390 only — two failed saves, note typed during a slow save.
- States this commit does not change (error in the panel, denied, empty tab) were rendered in d4fa4dc34e2baa26.
- Branch spec: all 8 tests pass.
