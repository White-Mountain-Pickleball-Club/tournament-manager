---
verdict: PASS
ui-diff: 18a09e0ebca1c0ca
base: ff425566b34a0944ae07cd7fe8a3884f21438e2a
tip: 07b412588e41de92b7863ecf9662a4e4e13153ed
branch: feature/issue-1412-white-button-row
date: 2026-12-26
rendered: yes (local Vite app, network-mocked data, Playwright at 320, 390, 768 and 1280 wide)
critic: fresh-context subagent (D-0065)
---
## Findings
None.

Measured on 2026-12-26:
- Every usable row button has one look: white, ink text, ink border (17.8:1), at all five stages and all four widths. Heights 48 px on desktop, 76-77 px on phone and tablet; narrowest 54 px, at 320.
- The line shows on the open page's button only, and on none on the tournament home. It is a shape plus `aria-current`, not colour alone.
- Disabled Summary: white with #6b7280 text and border, 4.83:1. It reads as unavailable beside the ink buttons, and the page says why in words below the row.
- Focus ring: 3 px blue, 2 px off the button, visible on the marked button too. Tab order matches the visual order.
- Stage list: left edge under its button at 1280; shifts left to stay in the row at 1080-1200; full row width at 1050 and below. No sideways scroll anywhere.

## Notes (non-blocking)
- #2 / #1: with nothing filled, only first position marks the stage's main tool, so Review & publish on a draft looks the same as Edit details. This is the owner's choice (#1412) and is not graded.
- web/src/lib/tournamentStage.ts:178 — the comment still says "Stage picker, then the main (dark) button". Neither half is true now.
- web/src/index.css:351 — when the open page is not one of the row's buttons (Schedule while looking at Sign-ups) nothing in the row has the line. Same as before this change; the page heading and All tools still say where you are.
- web/src/components/StageHome.tsx:139-142 — the list's position is measured on click, so resizing the window with the list open leaves it at the old offset until reopened. From reading, not reproduced.
- web/src/index.css:408 — at 320 the row gap is 4 px and the focus ring reaches 5 px, so it touches the neighbouring buttons. Still clear.
- web/src/components/StageHome.tsx:89 — the disabled reason on the button itself is a hover title only. Existing; the page text covers it.
- Outside this change: at 320 a very long surname is clipped in the refund request card; the Coupons page uses a blue button unlike the rest.

## Screens checked
- Tournament home, all five stages (320, 390, 768, 1280) — published with 12 waitlisted; staff; draft with an event; draft with no venue or events; cancelled
- Waitlist (320, 390, 768, 1280) — 128 in the button count; the page's own list was empty in the mock
- Coupons, Attendees, Schedule, Contacts, Edit details, Court manager (320, 390, 768, 1280)
- Stage list open (320, 390, 768, 1280; position also at 1024, 1050, 1080, 1120, 1200) and All tools open (320, 390, 768, 1280)
- Existing phone checks for the row, home, All tools and shared header: 52 passed, 1 skipped (that count includes one throwaway critic check)
