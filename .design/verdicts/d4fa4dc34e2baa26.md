---
verdict: FAIL
ui-diff: d4fa4dc34e2baa26
base: f31340bb571c63a844b6586e67dcbb248f5177bb
tip: 01857602e7b8eed9b4a143cb3d545363c5765536
branch: feature/change-request-mark-done
date: 2026-12-27
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/ChangeRequestsPage.tsx:259 → #9 — marking one request done closes the Respond panel open on another and silently drops the note typed there (reproduced at 390: type on row 2, mark row 1 done, reopen row 2, the note is empty). Fix: `setExpandedId((id) => (id === req.id ? null : id))`, and do not move focus to the strip while another row's panel is open.
2. web/src/pages/admin/ChangeRequestsPage.tsx:230 → #9, #12 — while one row saves, the other rows' buttons look and act enabled but a tap does nothing (1.5 s save: second tap sent no request, request stayed open, no message). Fix: track saves per row (a set of ids) so each row saves on its own, or disable every row's save, undo and reopen button with a visible disabled style while `savingId` is set.
3. web/src/pages/admin/ChangeRequestsPage.tsx:362 → #3 — does not block alone, but the brief asked for it: after the last open request is closed, "No open requests." is missing below the strips. Fix: show the line whenever the Open tab has `openCount === 0`, below any strips.

## Notes (non-blocking)
- After Undo or Reopen, keyboard focus falls to the page body (checked for Undo). Moving it to the restored card's button would close the loop.
- With nothing open, the title sits 8px above the tabs, because the lede that carried the gap is hidden.
- A disabled Respond, Close or Undo has no disabled look while its own row saves; only the label changes on the button in use.
- `inkMuted` button edges on the cream card are 4.2:1, over the 3:1 floor. Row error on cream 6.8:1, strip text 5.8:1.
- Pre-existing: a failed page load shows the raw server message; opening Respond on a second row discards a note typed in the first; the floating Feedback button covers part of a row button at 1280 until scrolled.

## Screens checked
- /admin/demo/tournaments/winter-open/change-requests at 390x844, 1280x800 and 320x844, network mocked — open, Respond with a long note, saving, one and all closed, All tab, empty, long name. No sideways scroll; the page's own controls are at least 44px.
- 390 only — failed save on the row and in the panel, denied, undo, slow save with a second tap, note typed on another row.
- Branch spec: all 6 tests pass. They do not cover findings 1 to 3.
