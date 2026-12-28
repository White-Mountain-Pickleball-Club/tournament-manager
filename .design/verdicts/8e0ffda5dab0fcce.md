---
verdict: FAIL
ui-diff: 8e0ffda5dab0fcce
base: f31340bb571c63a844b6586e67dcbb248f5177bb
tip: 98bf442eb210e1f631634e3b38aae98e9add2db9
branch: feature/email-log-all-types
date: 2026-12-27
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/EmailHistory.tsx:366 → #13, #11 — in the opened list a long unbroken name pushes the Status column out of the card, where it is cut off and can't be scrolled to, because the old sideways scroll was removed (320: only "Bo", "Sp", "Un" show; 390: the "Unsubscribed" pill runs into the card edge). Only the email wraps, not the name. Fix: put `overflowWrap: "anywhere"` on the Recipient cell so it covers the name link too, and `whiteSpace: "nowrap"` on `StatusPill`, which also breaks "Not sent" over two lines at 390.
2. web/src/pages/admin/EmailHistory.tsx:378 → #11 — the time under the pill is not the time of what the pill says. Spam, Bounced and Unsubscribed show the delivery time when there is one (bounced Dec 15, shown as "Bounced, Dec 13"). The brief asked for the last event time, and the new worst-first pill now sits directly on the wrong date. Fix: take the time from the same order as `deliveryState`: complained, bounced, unsubscribed, clicked, opened, delivered.

## Notes (non-blocking)
- Changing the filter remounts the list and the select with it, so keyboard focus drops to the page body. Keeping the select in `EmailHistory`, outside the keyed list, would hold focus.
- A send to several people has no "Not sent" count, so failures only show when it is opened.
- The filter is 360px wide on desktop where the brief said 280. Taste.
- The page intro still describes contact-list email only ("Write to your contact list…"), above a history that now covers everything.
- "Couldn't load who got this. Close it and open it again." is true (opening remounts and refetches), though a Try again button would match the other two errors. Read from code, not rendered.
- The type list differs from the brief on purpose, per the caller, and is not graded against it.
- Pre-existing: the Compose and History tabs are 25px high; the floating Feedback button covers part of a card at 1280 until scrolled.
- Pill contrast on its own fill: 4.6:1 (Delayed) to 7.2:1 (Sent). `inkSoft` on cream 7.0:1.

## Screens checked
- /admin/demo/email?tab=history at 390x844, 1280x800 and 320x844, network mocked — mixed list, opened list with every status, person without a name, long name and email, filter with no results. The page itself never scrolls sideways.
- 390 only — empty, failed load with a filter, failed "Show more", loading more.
- Branch spec: all 7 tests pass. It checks page overflow, which misses finding 1 because the card clips it.
