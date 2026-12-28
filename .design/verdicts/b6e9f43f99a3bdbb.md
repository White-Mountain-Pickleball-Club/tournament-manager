---
verdict: FAIL
ui-diff: b6e9f43f99a3bdbb
scan: screen — artefact-scan.sh: this repo has no .design/artefacts registry, so nothing claims the artefact path
base: 97eb954c7073d54dd5fd2bc8cb98ab23881de61f
tip: ebc552911c94eed6b51bf09a319b8528e80b59a2
branch: feature/issue-1461-summary-resume-ux
date: 2026-12-28
rendered: yes (mocked-network Playwright, 390x844 and 1280x800; PDF build forced to throw; shots in .design/shots/b6e9f43f99a3bdbb/, gitignored)
complete: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/components/SummaryEmailModal.tsx:272-277 → #6/#15 — When the PDF cannot be built while finishing a stopped send (reopened with a saved send, so `broadcastRef.current` is already set), the catch says "The send stopped: … Press “Carry on sending”", but the only primary button on screen reads "Finish sending — 15 left" (render `resume-390` and `resume-1280`). The message names a control that does not exist, so the next step is not followable; the same send also did not "stop" now, nothing new went out. This round's new branch tests `broadcastRef.current`, which is truthy on the resume path as well as after a started send. Bin 1 (the wording is new this round and the dialog is new at this branch). → Name the button the screen shows: choose the label from the same state the button uses (`resume ? "Finish sending" : "Carry on sending"`), and for the resume case say "The PDF couldn't be built: <why>. Nothing new was sent; press “Finish sending” to try again."

## Owned elsewhere
(none)

## Notes (non-blocking)
- Verified in render at 390 and 1280: test-email thrown error reads "The test email didn't send: <why>. Nothing went to attendees; try again."; first-send thrown error reads "The send didn't start: <why>. Nothing went to attendees; try again." Both name the action, say whether anyone was emailed, and give a next step; buttons stay 44 px, no horizontal scroll.
- `<why>` is the raw exception text (pdf-lib messages such as "Invalid font data" are developer wording a club organiser would not use). The prefix and next step carry the meaning, so a note only; a fixed phrase ("the PDF could not be built") for non-network exceptions would read better.
- Round-9 faults re-checked and still fixed (test-failed prefix, error follow-up none / some / all reached / preview failed, "Carry on sending" wording on the first-send path).
- Earlier-round notes unchanged: consent tick stays on after "nothing was sent"; at 390 the sticky bar covers most of a long missed list; loading panel one line vs loaded panel two (small shift); centred dialog on phone rather than bottom sheet (standard silent); no focus trap or initial focus; "Test sent to …" persists after the subject is edited; reopening after a lost first window reads "stopped partway" with 0 sent.
- Contrast from committed hex: inkSoft #4a5159 on cream about 6.98:1; locked ink #14181f on #f1efe9 about 15:1.

## Screens checked
- Summary report page → Email dialog (390, 1280) — test email thrown error, first-send thrown error, resume (saved send) thrown error; the other states (loading, confirm, sending, done, partial, preview failed) were graded in earlier renders and the code for them is unchanged this round
