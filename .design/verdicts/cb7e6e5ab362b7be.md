---
verdict: FAIL
ui-diff: cb7e6e5ab362b7be
scan: screen — artefact-scan.sh: this repo has no .design/artefacts registry, so nothing claims the artefact path
base: 97eb954c7073d54dd5fd2bc8cb98ab23881de61f
tip: 60ad4b3
branch: feature/issue-1461-summary-resume-ux
date: 2026-12-28
rendered: yes (mocked-network Playwright, 390x844 and 1280x800; shots in .design/shots/cb7e6e5ab362b7be/, gitignored; sending state rendered with a delayed reply)
complete: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. SummaryEmailModal.tsx:283 ("Check your connection, then try again." in inkMuted #6b7280 on the danger panel #fdeae6, 13px; shot 13-preview-failed) -> #14 — 4.16:1, under 4.5. Bin 1 (new this branch). -> Use inkSoft or dangerFg for that line.
2. SummaryEmailModal.tsx:292,296 (inkMuted spans "from Demo <...>" and "N have no email and will be skipped" on the cream info panel #f6efd6, 13px; every state) -> #14 — 4.20:1, under 4.5, and the sender address and the skipped count are information the person must act on. Bin 2 (inkMuted-on-cream pattern; no owning issue). -> inkSoft (6.98:1).
3. SummaryEmailModal.tsx:470 lockedStyle (opacity .6 + sunken fill; shots 08, 09, 10, 12, 13) -> #14 — the locked subject and message are the record of what already went out and must be read; they measure about 4.44:1 (ink at .6 over #f9f9f9). The fallback token var(--surface-muted) is also not defined in tokens.css. Bin 1. -> Dim with a fill and muted border but keep text at inkSoft or darker; define or drop the token.
4. SummaryEmailModal.tsx:149-157,322 (done state; 07-done-390) -> #12/#3 — after a successful send the fields are dimmed and locked but lockReason is null, so no line says why; the lede still reads "Every registered player gets this message…" in the future tense beside a green "on its way" panel. Bin 1 (the "stated reason" rule is this branch's own, and the done state breaks it). -> Add a done reason ("Sent — these are the words that went out") and make the lede past tense.
5. SummaryEmailModal.tsx:240 (done message "Track delivery on Email → History." is plain text; 07-done-390) -> #15 — the terminal state names the next move but does not offer it; Close is the only control. Same text existed at base (bin 2); no owning issue. -> Make "Email → History" a link to that page (or add a text button).
6. SummaryEmailModal.tsx:217-221 + 153-155 (first send fails before any email goes; 12-first-error-390) -> #6/#15 — the lede/helper then says the fields are "fixed to what the first emails said" although no email was sent, and the person cannot fix a bad subject in-session. The error does not say whether anyone was reached. Bin 1. -> When the log shows nothing sent, say "Nothing was sent" and keep the fields editable; reserve the "fixed" wording for sends that reached someone.

## Owned elsewhere
(none confirmed)

## Notes (non-blocking)
- Fixed since round 4: consent checkbox now sits in the sticky bar directly above the primary at 390 and 1280 in first send, test-sent, resume, partial and error; ticked carries across partial and first-error; locked states carry a reason in loading, preview-failed, resume, partial and error; Try again is on its own line; no horizontal scroll anywhere; every button is 44 px at both widths, inputs 44 px at 390 (39 px at 1280, the repo rule); one filled button in every state; inline confirm fits in all states; counts on buttons match confirm counts (40, 15, 14).
- Disabled primary has no sentence beside it; the unticked box directly above it is the implied reason. Acceptable now, a "Tick the box to send" line would be clearer. The disabled primary is about 3.5:1 (disabled controls exempt).
- Sticky bar edges: the underlying red missed panel's side borders and a few pixels of its text show beside and under the bar at 390 and 1280 (10-partial, 11-partial-confirm). Nit.
- At 390 in the 14-missed state the sticky bar takes about 180 px and only about 1.5 addresses show before scrolling; acceptable because the dialog scrolls.
- "Test sent to …" persists after the subject or message is edited. Stale, not blocking.
- No focus trap, no initial focus, and focus is lost when "Send now" unmounts (base behaviour); modal is centred rather than a bottom sheet on phone (#8, base behaviour). Standard silent on how this repo applies it.
- Error copy "Press the button to carry on" does not name the button.

## Screens checked
- Summary report page email dialog (390, 1280) — loading, first send, test sent, ticked, confirm, sending (delayed reply), done, resume + resume confirm, partial failure with 14 long addresses + confirm, first-send error, preview failed.
