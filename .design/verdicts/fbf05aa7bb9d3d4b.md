---
verdict: PASS
ui-diff: fbf05aa7bb9d3d4b
base: 0ecdf7f2d30e06e674fcbfaf83a2ad6a9e8b2a7b
tip: 84755ec2bfab329b3127120509f0cef7d3e2987a
branch: feature/issue-1341-teams-waitlist
date: 2026-12-21
rendered: yes (local app and database, Playwright at 390 and 1280 wide)
critic: fresh-context subagent (D-0065)
---
## Findings
None. Both findings from dd2b7cfc6dc9e6ec are fixed, measured independently on 2026-12-21 (table width / space available, row heights):
- Teams tab, 1280: pools 976/976, 65 px rows; doubles 976/976, 65 px rows.
- Teams tab, 390: pools 358/358, 115 px rows (Edit over Remove, no room for both); doubles 358/358, 65 px rows, 105 px where names wrap to four lines.
- Wizard teams step, 390: pools 320/320; doubles 320/320, 65 px rows, 126 px where names wrap to five lines; the dialog no longer scrolls sideways, edit row open or closed.
- Wizard teams step, 1280: 602/602, 65 px rows.
- Offered row: 390 with pools 358/358, 88 px, "Take back offer" 95×44 on two lines; 1280 without pools 976/976, 70 px, 111×44 on one line.

## Notes (non-blocking)
- With pools at 390 the "Spot offered · unpaid" pill wraps to two lines. Readable.
- A single-word surname much longer than "Papadopoulos" could still widen the pool table at 390; `overflowWrap: "anywhere"` on the name cell would cover it. Not reproduced.
- "Spot reserved … but no email went out" shows in the green success panel, as on the Waitlist page; a warning panel would be more honest.
- At 1280 "Add team" (44 px) sits lower than the 30 px inputs beside it.
- The page header's "Set up & start" and the tabs are 35 px tall at 390. Outside this change.
- "Set up & start", and "Distribute: alternate" beside "Add team" when no spot is open, are filled as before; the brief allows both, and the pool and add buttons go secondary when a spot opens.
- A sole entry in line keeps an empty 44 px strip where the move buttons would be. Existing behaviour.
- `.go.mjs 390` prints "FAIL return place", 101 px, the height of the earlier result message; the separate row check in the first two rounds came back to the same place.

## Screens checked
- This hash, seen: Teams tab at 390 — singles with pools, doubles, double elimination, nobody waiting, offered with pools; at 1280 — singles with pools, offered without pools; wizard teams step at 390 (pools, doubles) and 1280 (pools)
- This hash, by script: doubles tab and wizard at 1280, wizard edit rows at both widths, every waitlist action at 390 and 1280, Waitlist page at both widths for sideways scrolling
- Carried from 4d973e2714f4391b and dd2b7cfc6dc9e6ec, code unchanged since: loading, load error, add refused, offer error, take-back confirmation, open spot beside an unpaid offer, the look of the Waitlist page
