---
verdict: FAIL
ui-diff: b3cfc4979b3bea8c
base: 187ea598f31d59b999d2ffe47e34bb6da6e22de8
tip: 74b40ee3d66df5da09efa65e603ea2f9a20a5cec
branch: claude/beautiful-johnson-ozc4fo
date: 2026-12-29
rendered: yes
complete: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/EventConsolePage.tsx:2366, `removeNote` (Remove dialog, Teams tab; 390 and 1280), with web/src/lib/registrations.ts:282 → #17, #15 — the dialog understates who is shut out. It says "Anyone with a payment on record is marked withdrawn and can't be added to this event again", but when either player has a payment, both are withdrawn. On the usual half-offered pair (Hal paid, Ida was offered a spot and hasn't paid), Remove also shuts out Ida, and adding Ida to the waitlist or to another team answers "Ida Half was in this bracket before and was withdrawn, so they can't be added to it again." The organizer can't undo that from the app, and the dialog told them it applied only to Hal. → Say what happens: "If either player has a payment on record, both are marked withdrawn and can't be added to this event again." Or withdraw only the player with the payment and delete the other, and the present sentence becomes true.
   Bin 1. The sentence and the withdraw path are new; at the base Remove was refused for this team.

## Earlier findings (f656fced1e6e899b), re-rendered
1. Stranded games: fixed at 390 and 1280. With one of a paid pair taken out, the games go in the same run, the message says so, and a second Remove takes the other out and leaves nothing behind. Games are not mentioned when the event has none.
2. Adding a withdrawn team back: fixed for the refusal. Add team, Edit and the waitlist's Add player each say it in plain words, on screen, and write nothing. A team with no payment is added back correctly. The dialog's new sentence is finding 1.
Earlier rounds re-run on this tip and still hold, apart from the loading and failed-waitlist states, whose code did not change.

## Notes (non-blocking)
- Owners: no open build:agreed issue names these screens.
- After one of a pair is taken out and the games are deleted, the row left behind still says "Has games, so the offer can't be taken back", because the event has other teams' games. It sits under a message saying the games were deleted.
- If one of a pair is taken out and the games then can't be deleted, the message says "The team is out". Read in code.
- "was withdrawn" is also said of someone cancelled or refunded. Read in code.
- Adding a withdrawn partner from the Manage window still shows the database's own words. Read in code; same at the base, and part of the uniqueness-rule card recorded in STATUS.md.
- The uniqueness rule was read from the repo's migrations; the live database was not looked at.
- If the connection drops while withdrawing, the message doesn't say nothing was removed.
- After a refused Remove, keyboard focus goes to the page body.
- The off-screen notice for a half-done change is red while the message itself is yellow.
- Still open from earlier rounds: "Reset all matches" and its siblings delete without a confirmation (base); a request that never answers leaves that event's offer buttons disabled until reload; the event name on the Waitlist page doesn't say it goes to Teams; four buttons stack in three rows at 1280; Attendees and the roster export still say "Waitlist — unpaid" / "not paid"; a card payment in progress isn't stopped by Remove (disclosed).
- No sideways scroll in the Remove states, including 320. Dialog buttons are 44 px.
- wmpc-meta is not checked out here, so DESIGN_SYSTEM.md was not read.

## Screens checked
Rendered in Chromium with network mocks that follow the schema's rules (payment line blocks a delete, deleting a registration empties its game slots, one registration per player and event). No real database.
- Teams tab, Remove (390, 1280) — no payment, with a payment, one of two, then again, refused, connection lost, games not deleted. Base: no payment and with a payment
- Teams tab, Remove (320, 390, 1280) — event with no games
- Teams tab, Add team, Edit, waitlist Add player (390, 1280) — a withdrawn player; Add team for a removed team with no payment. Base (390): waitlist Add player
- Teams tab and Waitlist page (390, 1280) — take back, reorder, remove, no email, leaving mid-send; (390) returning mid-run, retry
- Not rendered: iPhone (WebKit), a real offer email or database, a double-elimination bracket, the Waitlist page's loading state
