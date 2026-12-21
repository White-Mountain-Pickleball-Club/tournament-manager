---
verdict: FAIL
ui-diff: e14df8abf38b7b2d
base: 0ecdf7f2d30e06e674fcbfaf83a2ad6a9e8b2a7b
tip: de06ddde09bcce8bb51dbee4448addb8f1c2c8ef
branch: feature/issue-1341-teams-waitlist
date: 2026-12-21
rendered: yes (local app and database, Playwright at 390 and 1280 wide)
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/EventConsolePage.tsx:1247, :1371 and :1940 → #3 — "Jessica Grasshoff & Alexander Gilchrist added to the waitlist. Nobody was emailed." stays under the form after that team is offered a spot, with the block below reading "Waitlist (0) · 1 spot offered, unpaid" (seen at 390). Where email is set up the offer does email them, so the line becomes untrue; it is also only cleared by the next "Add team", so it outlives a removal → clear it whenever another action on the tab changes the teams or the waitlist, for example by sending it through the tab's existing single `notice`.
2. web/src/components/ConfirmModal.tsx:183 → #14 — the new "Add anyway" button is edged in `--border` (#e2e2e2) on white, 1.30:1 against the 3:1 floor for a control's edge, the same fault refused on "Take back offer" in 4d973e2714f4391b → use `var(--border-strong)` in `secondaryBtn` (#6b7280, 4.83:1, computed 2026-12-21), the token the repo already keeps for control edges. It also corrects Cancel in every confirmation.

## Notes (non-blocking)
- The Contacts prompt opens on top of the Register dialog, and the bracket prompt on top of the setup wizard. #8 says modals are never stacked. Not blocking because confirming over an open dialog is the app's existing pattern (RegistrationEditorModal, Remove team in the wizard) and Escape closes only the prompt. In Contacts an inline warning with "Register anyway" above the buttons would avoid it. The standard and the app disagree here and one should be changed.
- The Contacts prompt says to use the event's waitlist but gives no link to it.
- While "Add anyway" is working, the word "Working…" appears on "Add to waitlist", the button that was not pressed (read from code).
- On a bracket already over its limit, "takes it over its limit of 2 teams" is not quite right (Mixed Doubles showed 3 of 2). "is over its limit" would cover both.
- "Registering Ngozi takes Social Doubles, Full check over the limit" reads better with "and".
- At 390 "Add to waitlist" wraps to its own line under Cancel and "Add anyway". Clear, all three 44 px.
- The notes in fbf05aa7bb9d3d4b still stand.
- Good: the waitlist is the filled choice and going over is the quieter one; Cancel keeps the picked players and adds nothing; a failed capacity check says so and writes nothing in all three places; Resend does not ask.

## Screens checked
- Teams tab (390, 1280) — full prompt, added to waitlist, offer prompt, offered over the limit, added over the limit, check failure
- Setup wizard teams step (390, 1280) — full prompt, Escape
- Tournament Waitlist page (390, 1280) — offer prompt (seen at 390, by script at 1280), check failure by script
- Contacts, Register (390, 1280) — prompt for two full events, Escape, check failure; registering anyway by script at 390
- Not re-checked: offering an open spot on a bracket with room (reads as not asking, from code); singles wording of the prompts
