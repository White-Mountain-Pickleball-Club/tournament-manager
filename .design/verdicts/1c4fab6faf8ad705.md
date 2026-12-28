---
verdict: FAIL
ui-diff: 1c4fab6faf8ad705
base: 877ff8d0374ff1c7b0b77003294ae94bd955fb5b
tip: fdae7fc90586a24f7040c93e40f8b7b841686db0
branch: feature/email-drafts
date: 2026-12-27
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/hooks/useEmailDraft.ts:103 (shown by web/src/pages/admin/EmailPage.tsx:142) → #15, #3 — after a send where some failed, tapping "New email" empties the form, but the banner still says "2 of 3 emails failed. The other 1 went out. Your email is still here." It is not there. A saved email is now only in Drafts; a never-saved one, after "Don't save", is gone. Reproduced at 390, 1280, 320 and 430, saved and never-saved (never-saved read from the page text at 320 and 430). → Clear the failed message whenever the form is replaced: in `startNew` (line 103) and in the address-lost-its-draft branch (line 113, the sidebar's Email link; read in code, not rendered). Not inside `show()`: a successful send sets its message just before calling it (lines 304–305).
2. web/src/pages/admin/EmailPage.tsx:138 (with line 195) → #15, #9, #3 — if an earlier sent draft is still waiting to be removed, a second email that partly fails says nothing. `!leftover` hides the failure panel and `!sentMsg?.failed` hides the "may already have been sent" panel, so the only banner is the old "Sent to 2 contacts, but the draft is still listed." The person can believe the second email went out. The warning appears only after "Remove draft" works. Reproduced at all four widths. By the same condition a second email's success message is hidden too (read in code). → Show the latest send's result as its own panel above the leftover one. If the aim was to avoid two messages about one send, hide only the message that belongs to the leftover's own send.

## Notes (non-blocking)
- EmailPage.tsx:142 — "Check who got it before sending it again" has no quick follow-through: the people who got it must be removed one by one. A "send only to those who failed" choice would finish the job.
- EmailPage.tsx:138 — the failure banner also sits over Drafts and History, where "Your email is still here" and, on History, "Open History" fit poorly.
- Saving after a partial failure swaps the count for the vaguer "This may already have been sent".
- The red send-stopped box says "Check History" as plain text; the link is in the panel at the top of the page.
- The green "being sent" message stays up while the next email is written.
- A long PDF name hides its own size on a phone, and "Attachments can total 5 MB at most (this one is 4.7 MB)" does not say how much is already used.
- "Reset removed" has no undo.
- EmailHistory.tsx:163 — "Try again" is a text link here and a button on Compose and Drafts.
- History says "To 3 people" for a partly failed send, though the function records rows only for those that went out.
- App-wide Feedback button can cover a row's link or the HTML toggle at some scroll positions at 1280.
- At 320x640 the new-people Add button is below the first screen (bottom edge 851–893). At 390x844 it is inside it (809–830).
- Earlier findings hold as fixed here: a partial failure is a warning that keeps the words and draft, "Leave them off" reads plainly, Add is 44px wide, and a second send warns that some people may already have the email.

## Screens checked
All replies mocked; no real email or live backend. Chromium only. No sideways scroll in any state at any width. At 390 the only control under 44px is the permission checkbox, inside a full-width label.

Every state below was viewed at 390x844 and 1280x800. At 320x640 and 430x844 the main states were viewed.
- Compose: empty, filled, sending (plain and with PDFs), sent, some failed (saved and never-saved), refused, service refused, unclear, stopped part-way with PDFs, and the second-send dialog after partial, unclear and part-way.
- After a partial failure: Drafts, History, "New email", save.
- Drafts: save, saved, save failed, saved with PDFs, conflict, draft gone (on send and on open), save-as-new failed.
- Unsaved dialog with and without a PDF; attachments, rejected files, missing-PDF notice and its send dialog.
- Drafts list: loading, empty, failed, retrying, populated, long names, sending now, may-have-been-sent, delete dialog, delete failed, deleted.
- Leftover draft: shown, removing, remove failed, removed, and a second partly failed send on top.
- New people 1, 2, 12, 150: panel, review, send dialog, added, left out, reset. At 320 the panel was viewed for 1 and 150 only; at 320 and 430 the follow-on states were viewed for 150 only, without reset.
- Large HTML draft with many removed; contacts loading, failed, none; History populated, empty, failed.

Rendered and measured at 320 and 430 but not viewed there: drafts retrying, draft opening and open-failed, and the never-saved variants of the after-failure states other than the 320 failure page.

Not looked at: iPhone/WebKit; keyboard focus after actions and screen readers; browser Back; "Save as club default" succeeding; someone else changing a draft during delete; the sidebar Email link after a partial failure (code only); History filter, "Show more" and "Trying again…" (repo specs only).

Tests: 64 of 64 in the throwaway walk (removed), 30 of 30 in the repo's email drafts and history specs.
