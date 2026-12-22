---
verdict: FAIL
ui-diff: 6f4fe3b4e5aeaa44
base: 1f273230373abe460ddbe92261fd6cb645e3c04c
tip: ca001d85b64490ee9587c264bb27eb32fe8aeaca
branch: feature/admin-stage-nav
date: 2026-12-22
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/components/NoCourtCountNotice.tsx:37-61, returned alone by web/src/pages/admin/SchedulePage.tsx:922-932 → #12, #15 — for staff, Schedule on a tournament with no court count is a dead end, and the home's one filled button leads there.
   - Rendered as staff on stage-empty, 390 and 1280: Set up → Schedule opens a page holding only "No court count for this tournament. The schedule needs the venue's court count. Only owners and admins can add it." It has no page title, no back link and no control (0 links, 0 buttons in the page). Only the site's own menu or the browser's Back leads out. stage-cancelled gives the same page.
   - This change caused it: removing the "Choose a venue" link for staff was right, but it was the only link on the page. Owners still have it.
   → keep Schedule's back link and title above the notice, for every role. Test: as staff, on stage-empty and stage-cancelled, Schedule shows "← <tournament>".
2. web/src/pages/admin/SchedulePage.tsx:1638-1647 and web/src/pages/admin/TournamentBriefingPage.tsx:258 → #6, #12 — two texts still tell staff to use controls this change took away from them.
   - Schedule's last box reads "How auto-schedule works. Events run in the order shown (drag the ⋮⋮ handle, or use ▲▼)…", under "Only owners and admins can change the schedule." Staff have no handle, no arrows and no Auto-schedule button. Rendered at 390, 360, 768 and 1280.
   - Player briefing, a staff tool, says "Set start times on the Schedule page" when an event has no start time. Staff who follow it land on a Schedule with no field to set. Rendered as staff on stage-registration, 390 and 1280, with the preview reply mocked.
   - Smaller than finding 1, but the same kind as the hints failed in 45b7532ad45c397a.
   → show the auto-schedule box only when canManage; on the briefing, tell staff an owner or admin can set the times, without the link.

## Earlier findings, re-checked
From 1c0fc61bc318bb62:
1. The home linking staff into a refused form: fixed. With no venue, Details reads "No venue" as plain text. No link from any of the eleven staff tools leads to the wizard, an event form, merge, a court manager or venues (checked on stage-running). The wizard (four addresses), old edit form, New event, Edit all, Merge, event edit and both court managers show "Only owners and admins can use this page." with a way back; owners still get all of them.
2. The filled button leading staff to refused work: fixed. Schedule shows times and courts as text, with no field, arrow, pin, Lock or Auto-schedule, and sent no save while opened, expanded and switched to Calendar at 390, 360, 768 and 1280. Run leads with Check-in, live event or not, and Court manager is out of the staff menu. Findings 1 and 2 above are what the fix left behind.

From the other fifteen, re-run in part:
- Status saved, refused and failed; Verify saved and failed after scrolling away, with Show; refunds approved, denied and refused in the dialog; delete, copy and court changes; a cancellation with a failed refund (390, 1280): each result was in view or said at the foot. The mock does not keep a court change, so only its first showing was seen.
- An offline Verify, and a home that cannot load (390, 1280): the reason is shown, with Try again on the failed load.
- Coupons: delete, refused Deactivate, refused Edit. Contacts: move saved and failed, remove (390, 1280): all reported.
- Phone layout of the eleven wizard sections, /coupons, /contacts and Schedule (360, 390, 768): nothing off screen, nothing under 44 px, with long saved rows.
- Not repeated: page position when a notice goes away, two overlapping saves, a saved change whose refresh fails, and late replies in the wizard's own coupons and contacts. Those rest on the earlier gradings.

## Notes (non-blocking)
- The structure does what was asked: five stages, one filled button or none, named tools, two buttons on an event card. No stage on any of the seven samples had more than one filled button, for owners or staff.
- The event's own page still shows staff controls the database refuses. It is older than this branch, unchanged by it, named in the brief and filed separately, and staff may change teams there, so "Open →" is not counted against this change. It should follow soon: every staff event card leads to it.
- The new role wrapper does not disturb creating a tournament: saving Basics moved on to Events, and picking Pricing, which crosses into the wrapped address, kept the draft (390, 1280, mocked save).
- The first-time wizard at /tournaments/new has no such wrapper, so staff still get the Basics form there (rendered as staff, 390 and 1280; no save tried). The brief says the setup wizard turns staff away; it should say which address, or cover both.
- "Choose one" in Details is 16 px tall, for owners. It sits inside a line of text and Tournament setup is another way to the same place.
- A success notice can still cover part of a refusal for up to ten seconds (coupons at 390: "Deleted…" over the refused Edit and its Save button).
- "Only tournament admins can manage coupons" still differs from "owners and admins" elsewhere.
- "It may already be gone, or your role may not allow it" still offers no next step.
- Older colours under the contrast floor, not changed here: Schedule's Tournament time tile and plan text 4.20:1, "Review & publish" in the wizard list at 1280 4.37:1, calendar blocks 3.68 and 4.37:1.
- The calendar still says "Hover a block for details", which a phone cannot do. Older text.
- The Tools menu is still only on the home.

## Screens checked
Screenshots: .design/shots/6f4fe3b4e5aeaa44/ (a selection was looked at; the rest measured by script)
- Tournament home — seven samples, all five stages, as owner and staff (390, 1280); opening stage (360)
- Schedule as staff — six samples, 390, 360, 768, 1280; Details open, Calendar, locked, no court count
- Schedule, coupons, contacts and the eleven wizard sections as owner (360, 390, 768, 1280); contacts and coupons as staff (390, 1280)
- The turned-away page, All tools as staff and the eleven tool pages it opens (390)
- Not seen: Safari or a real phone; a phone keyboard; the repo's own phone tests (not run); real server replies for refunds, cancellation and email; a real staff sign-in (role mocked, write rules read in the local database); the printed schedule. Staff write rules were compared by reading the code and the database rules, not by saving as staff
