---
verdict: FAIL
ui-diff: b3adbbfba03f35b6
base: 12d9b33ab038e6464358959a6ebbb3526c3d977c
tip: fa538f57260e751572d1386b4163743463806600
branch: feature/admin-stage-nav
date: 2026-12-22
rendered: yes
critic: fresh-context subagent (D-0065)
---
## Findings
1. web/src/pages/admin/TournamentContactsPage.tsx:402 (saved contact row), 220-221 (page heading row) → #13, #7 — saved contacts do not fit a phone. The row keeps the arrows, text, Edit and Remove side by side, leaving the text 93 px wide on /contacts at 390 and 63 px at 360. With made-up contacts: at 390 a 41-character email runs past the card edge on /contacts, and a 52-character one runs off the screen there and in the wizard (right edge 407 and 392), where it is cut off with no way to scroll. At 360 on /contacts the name "Tournament Director" runs 7 px under the Edit button, and the heading touches "+ Add contact". The Move up and Move down arrows are 20 px wide at both widths. This breaks two rules in docs/DESIGN_PREFERENCES.md: a row with buttons beside text must stack on a phone, and clipped text passes a page-overflow check. Coupon rows were given `tm-row-card` in this change and contact rows were not. The new phone test only sees an empty contact list, and its cut-off check measures boxes, not text → below 1024 px put Edit and Remove on their own line, make the arrows 44 px wide, let the email wrap (`min-width: 0; overflow-wrap: anywhere`), let the heading row wrap, and test with saved contacts.
2. web/src/pages/admin/TournamentCouponsPage.tsx:321, web/src/pages/admin/TournamentContactsPage.tsx:321 → #3, #9 — the error for a refused or incomplete coupon or contact prints at the top of the form, while the button is at the bottom. Putting labels above fields in this change moved them further apart: 430 to 571 px on coupons, 387 to 481 px on contacts. At 390x844 with two saved coupons and Create coupon mid-screen (y 491), the message is at y -80 to -48: the button says "Saving…", goes back to "Create coupon", and nothing else visible changes. At 390x664, about what a phone browser leaves with its bars showing, and scrolled to the end of the page, the coupon message is hidden or cut off on both pages and the contact message is cut off in the wizard. With the old side-by-side labels put back in the browser, the messages stayed visible in the scrolled cases, and the 430 px gap would keep the mid-screen one visible too. At 844 with no saved rows it is still visible → print the error directly above the form's buttons.
3. web/src/index.css:358-368 → #7 — on a phone turned sideways (844x390), and on any screen from 768 to 1023 px wide, fields are under 44 px: event start time 27 px tall, buffer 30, coupon fields 30-32, wizard fields 35-39. The field heights are as before; what is new is that this change lays these widths out for touch and raises everything around the fields. The new rule says everything you tap is at least 44 px but leaves out text, number and date fields, and the site-wide field rule stops at 767 → add those inputs to the `.tm-taps` rule.

## Earlier findings, re-checked
From e546d3db2bd56d46:
1. Coupon form running off the screen: fixed at 390 and 360, new and edit, in the wizard and on /coupons.
2. Controls under 44 px at 390: fixed. No button, link, dropdown, field or checkbox row under 44 px on any wizard section, /coupons, /contacts or Schedule at 390 and 360, forms open. "Choose a venue" now opens the wizard's Basics (read in code).

From deb1406d8b9a749c: all three fixed. "Move the deadline" lands on the field itself, in view, at 390, 360 and 1280; saving a later date reopened registration. The copied card comes into view. The "unverify an event, then reopen it" advice worked when followed.
From 6bf1b900e94ca646: all four fixed.
From 45b7532ad45c397a: both fixed.
From 975393347fe812d5: fixed on all samples and stages.
From 3efd30f8ea8509e1: 1-4 fixed on screen; 5-7 fixed in code.

## Notes (non-blocking)
- The stage home itself has no blocking fault: one filled button or none per stage, tools grouped, event actions named near the top, and status and event results stay in view.
- Older fault, worth its own issue: on Coupons, a refused Deactivate or Delete says nothing; the coupon simply stays as it was. Contacts' Remove and reorder ignore errors the same way (read in code).
- Older low contrast on screens this change only re-lays out: Active badge 3.00:1, coupon breadcrumb and empty text 3.39-3.54, wizard Draft and Closed badges 3.86, Schedule plan text 4.20; edges of Done 1.35, refund policy cards 1.35, pricing tiles 1.24, Lock schedule 1.29. Colours were not part of this change, so not blocking here, but they are under the floor (#14).
- Coupon and contact fields have visible labels that are not tied to the inputs, so a screen reader does not name them. Older.
- The 44 px link rule opens an uneven gap between lines when a link sits inside a sentence: "Stripe settings" on Accept payment, and the Contacts breadcrumb at 390.
- Two "Edit" controls are narrower than 44 px at 390, though 44 tall: 33 px on Review & publish, 43 px on saved coupons and contacts in the wizard.
- In the wizard's Events list at 390 the grey "doubles ·" text touches the Remove button on longer names.
- 1280 was not compared with the base again, because no base copy was running; the home, wizard Basics and Schedule were looked at there and showed no fault. The layout rules added since the last comparison stop at 1023. One small addition: choosing a wizard section by keyboard at 1280 now draws a thin focus outline around the form; choosing one with the mouse does not.
- Schedule's save handling is filed separately and was not graded.
- Still true from earlier notes: the Tools menu is only on the home; "More" leaves Delete unnamed on live, complete and verified cards; live cards are about 239 px tall; first load is a bare "Loading…"; Contacts, Events and Accept payment in the wizard show two filled buttons.
- #17: the refund dialog refused 20.01 and -1 with limits its own check accepts. The server's own cap was not seen.

## Screens checked
Screenshots: .design/shots/b3adbbfba03f35b6/ (a selection was looked at; the rest measured by script)
- Tournament home — seven samples, all five stages (390, 1280), opening stage (360)
- Home, mocked at 390 and 1280: status changes, event actions, courts, copy, delete, refunds, cancellation, load failure, every event verified, long names (also 360)
- Wizard, all eleven sections, /coupons, /contacts and Schedule — 390, 360, 768, 1023, 1024, 1280; section list open; slow, refused and accepted saves; Publish refused and accepted; new tournament, first step
- Coupons and contacts, mocked with saved rows: add, edit, invalid, refused, accepted, delete dialog, load failure (390, 360, 768); long emails (390, 360, 768, 1280)
- Schedule (390, 360, 1280): unscheduled, scheduled, 16 courts with long names, details open, calendar, locked
- Not seen: real server replies for refunds, cancellation and email; connected Stripe states; the staff role; the "Not everyone is checked in" dialog; a new tournament past its first step; Safari; a real phone keyboard; printing
