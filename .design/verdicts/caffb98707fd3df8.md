---
verdict: PASS
ui-diff: caffb98707fd3df8
scan: screen — artefact-scan.sh: this repo has no .design/artefacts registry
base: 29bc31a11fe0bd6f294a5deb4b182a6f8fa90977
tip: f475fcf
branch: feature/issue-1510-briefing-states
date: 2026-12-30
rendered: yes (playwright.mock.config.ts, Supabase mocked; 390 and 1280)
complete: yes
critic: fresh-context subagent (D-0065)
---
## Findings
(none)

## Owned elsewhere
(none)

## Notes (non-blocking)
- All six findings from c45cb866fff71c1a are fixed in the render: test failure shows its own "Test email failed" alert and leaves the Send label alone; with a stale preview Send is disabled and says why; a partial send un-ticks consent; the success banner is in the viewport beside Send at 390; a reason line sits under every disabled Send; Try again is replaced by "Fix the highlighted field above" when waiver or reply-to is invalid.
- After a partial send, re-ticking consent relabels Send "Try sending again", which re-sends to every player (including the ones already reached). The alert and the fresh consent guard it, so it is not blocking; consider naming it "Send to all N again".
- Consent stays ticked when a stale-preview error clears and the preview has changed (same as before the change for ordinary edits).
- First-load failure: "Couldn't count players. See the preview section below to try again." has no Try again button when a field is invalid; the preview section says "Fix the highlighted field" instead. Slightly inconsistent wording.
- New margins of 10 px (reason line, Try again) sit off the 4/8/12/16 scale; the page already uses 10 elsewhere.
- "Try again above" in the reason line is about 1000 px above Send at 390; it names the place, which is enough.
- Standard is silent on whether a partial send may offer retry-to-all.

## Screens checked
- /admin/demo/tournaments/winter-open/briefing (390, 1280) — first-load preview failure, stale preview failure, test-send failure, partial send failure, send success, no horizontal overflow. Shots in .design/shots/caffb98707fd3df8/ (not committed).
