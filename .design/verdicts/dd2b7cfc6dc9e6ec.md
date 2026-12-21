---
verdict: FAIL
ui-diff: dd2b7cfc6dc9e6ec
base: 0ecdf7f2d30e06e674fcbfaf83a2ad6a9e8b2a7b
tip: d023bded0543b4e7645b866926839626343de801
branch: feature/issue-1341-teams-waitlist
date: 2026-12-21
rendered: yes (local app and database, Playwright at 390x844 and 1280 wide)
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/EventConsolePage.tsx:2155 with :1964 → #5 — the new `flexWrap` stacks Edit over Remove on every team row, at 1280 as well as 390 and with no pool column, so rows grew from 65 px to 115 px and an eight-team list pushes the waitlist about 400 px further down. The Actions column is 140 px, which leaves 116 px inside its padding, and the two buttons with their gap need 118 px → widen the Actions column to 144 px or more. At 150 px with 4 px side padding, rows measured 65 px again; 144 px was not measured on a bracket without pools.
2. web/src/pages/admin/EventConsolePage.tsx:3931-3943 (`thStyle` / `tdStyle`, used by the teams table) → #13 — in the setup wizard's teams step at 390, a bracket with pools has a 369 px table in a 320 px space: Edit and Remove hang over the edge of the white dialog and the dialog scrolls sideways (404 px in 390). On the Teams tab the same table is 367 px in 358 px, which leaves the page itself unscrolled → on a phone, cut this table's side cell padding from 12 px to 6 px. Measured in the page with that change: 320 in 320 in the wizard, 358 in 358 on the tab, and no sideways scroll. 8 px is not enough (329 in 320). The overflow is older than this change and the wrap reduced it, but this change re-laid out the table to fix it and the wizard still fails.

## Notes (non-blocking)
- All four findings from 4d973e2714f4391b are fixed: Save, Cancel and every Teams heading button are 44 px tall; the two small-print lines use `inkSoft` and `successFg`; `tinySecondaryBtn` is edged in `inkMuted`.
- With pools at 390, "Take back offer" wraps to three lines and the "Spot offered · unpaid" pill to two. Both stay readable.
- A very long single-word surname can still widen the pool table at 390; `overflowWrap: "anywhere"` on the name cell would cover it.
- A singles bracket labels its one picker "Player A" and its button "Add team". Existing wording.
- The pool brackets show "Distribute: alternate" and "Add team" both filled when no spot is open. Existing, and the brief allows it; both go secondary when a spot opens.
- The page header's "Set up & start" and the tabs are 35 px tall at 390. Outside this change.
- The notes in 4d973e2714f4391b about the green "no email went out" panel, the 1280 input alignment, the wrapped "+ Add player" and the empty strip on a sole entry still stand.
- `.go.mjs 390` still prints "FAIL return place", again 101 px, the height of the earlier result message. The separate row check came back to the same place.

## Screens checked
- Singles bracket with pools, Teams tab (390, 1280) — start, open spot, offered, taken back, edit row
- Doubles bracket, Teams tab (390, 1280) — edit row, adding; offered (390); every action by script at both widths
- Double-elimination bracket, Teams tab (390, 1280) — heading buttons, nobody waiting
- Teams tab (390) — nobody waiting, load error
- Setup wizard, teams step — singles with pools (390, 1280), doubles without pools (390); the event was shown as ready by altering the response, not the database
- Tournament Waitlist page (390) — populated; at 1280 checked by script for sideways scrolling only
