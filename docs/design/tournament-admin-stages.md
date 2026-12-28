# Design brief: Tournament admin home, one stage at a time

Card #1347 (build), brief card #1358. Written from code only (local stack not run), so nothing below was seen rendered at 390px. Source: `web/src/pages/admin/TournamentDetailPage.tsx`, `App.tsx`, `types/supabase.ts`. Items marked **decision** are ones the code leaves open.

## 1. What this screen is for
"Show me the tournament I'm running and the next thing I should do." Today the header holds up to 15 buttons at once (20 distinct labels), so the next step is hard to find. After this change the page shows five stages, opens on the one that matches where the tournament is, and puts one filled button on it.

Order, left to right: **Build, Sign-ups, Set up, Run, Wrap up.**

## 2. How the page picks the default stage
Inputs already loaded on the page: `t.status` (`draft|published|closed|completed|cancelled`), event statuses (`draft|ready|active|medal_round|on_hold|complete|verified`), event count, venue (`location_id`).
Evaluate top to bottom; first match wins:

| # | Condition | Opens on |
|---|---|---|
| 1 | `completed` | Wrap up |
| 2 | Any event `active` or `medal_round` (decision: `on_hold` counts as live, so a paused event never hides) | Run |
| 3 | Every event finished, or the last day has passed (`closed` or `published`) | Wrap up |
| 4 | `closed`, or `published` past its registration closing time or from its start day | Set up |
| 5 | `published` | Sign-ups |
| 6 | `draft` or `cancelled` (decision: cancelled lands on Build; its only action is Reactivate) | Build |

Decisions:
- Live play beats the status badge. A `published` tournament with a live event opens on Run, not Sign-ups. Card AC2 and AC4 do not conflict because AC2 assumes nothing is live.
- A `closed` tournament whose events are all complete/verified is about to auto-flip to `completed` (`inferTournamentStatus` runs on each load). Treat as Wrap up in the same load, so there is no flash on Set up.
- A stage the organizer picked (section 8) overrides it only until the tournament itself moves to another stage; then the page follows the tournament (Ron, 2026-12-26, #1414). Picking the stage tagged "Now" also goes back to following.
- Every stage tab is always tappable. No stage is locked.

## 3. The five stages

**Superseded in the row (Ron, 2026-12-26, #1412):** no button in the row is filled. The main tool comes first, every button is white, and a line along the top marks the open page. The stage picker sits last, after All tools. "Filled" below now means "first in the row".

Rule for all five: **one filled button.** Everything else under it is an outlined/secondary button or a plain link. Tools are shown as a short list (max 5) in the order a person would do them. Anything not listed lives in All tools (section 5).

### Build (draft; cancelled)
- Filled: **Continue setup** (wizard). Once the tournament has a venue (`location_id`) and at least one event, the filled button becomes **Review & publish**. It opens the wizard's review step. It does not publish on one tap, because Publish has public side effects (stop list row 1). Publishing stays a confirmed action.
- Tools: Edit details (wizard), + New event, Edit all events, Import from PickleballBrackets, Tournament contacts.
- Status line: "Needs a venue" / "Needs an event" shown as plain text when missing, replacing the missing step as a link (the page already has "choose one" and "add it on the venue" links in the details block).
- Cancelled: filled button is **Reactivate** (restores to draft). Cancel is not shown.

### Sign-ups (published, registration open)
- Filled: **Attendees**.
- Tools: Waitlist, Coupons (owner/admin), Donations (only if `accepts_donations`), Public page (view + copy link), Close registration (secondary, confirm as today).
- Needs you: refund requests and open change requests (section 4).

### Set up (closed, nothing live)
- Filled: **Schedule**.
- Tools: Check-in, Player briefing, Court manager (secondary here), Offline field, Reopen registration (secondary).
- Events list shows each event's "Set up & start" so the bracket work is one tap from here.

### Run (any event live)
- Filled: **Court manager**.
- Tools under it: Check-in, Schedule, Offline field, Public page.
- **Live events are listed first**: the events list on this stage sorts `active`/`medal_round` first, then `on_hold`, then `ready`/`draft`, then `complete`/`verified`. Within a group keep current order. Each live row shows Open (the console) as its main action.

### Wrap up (completed)
- Filled: **Summary report**.
- Tools: Attendees, Player briefing (post-event note), Donations (if enabled), Public page, Reopen (secondary, returns to `closed`, so events can be unverified or replayed).
- Events needing Verify are listed first (decision), because Verify precedes completion.

Note on Mark complete: when `closed` and not all events are done, the tournament-level "Mark complete" sits in Set up and Run as a secondary button, never filled.

## 4. "Needs you" and "All tools"

**Needs you** is a band under the stage tabs, visible on every stage, hidden when empty. It is about people waiting on the organizer, not about stages.
- Pending refund requests (owner/admin only, as today). Keep the existing Approve/Deny rows inside it.
- Open change requests (count, links to `/change-requests`).
- Waitlisted players (count, links to `/waitlist`) when greater than 0 (decision).
- Failed refunds after a cancel, with the existing "Retry failed refunds" button (appears only in the result banner today; moves here until dismissed).
- Each item is one row, count first, then a text link or button. Never a modal on load.

**All tools** is a collapsed disclosure at the bottom of the header area, same on every stage, closed by default (progressive disclosure). Opening it lists every tool from today's header, grouped by stage, so the old muscle memory still works. Implement as a `button` with `aria-expanded` controlling a region (Radix Collapsible pattern).

## 5. Every button in today's header, placed

Counted from the header in code: **13 navigation buttons + 7 status buttons = 20 distinct labels.** At most 15 show at once (closed tournament with donations on), which is the "about 16" on the card. All 20 appear in All tools.

| # | Today's label | Shown when | Stage (primary home) | Also |
|---|---|---|---|---|
| 1 | Publish | draft | Build (reached via Review & publish) | All tools |
| 2 | Close registration | published | Sign-ups | All tools |
| 3 | Reopen registration | closed | Set up | All tools |
| 4 | Mark complete (tournament) | closed | Set up and Run, secondary | All tools |
| 5 | Reopen (tournament) | completed | Wrap up | All tools |
| 6 | Reactivate | cancelled | Build (filled) | All tools |
| 7 | Cancel | draft, published, closed | All tools only, danger, confirm modal as today | none |
| 8 | Edit | always | Build | All tools |
| 9 | Continue setup → | draft | Build (filled until Review & publish) | All tools |
| 10 | Public page ↗ (with copy) | published, closed, completed | Sign-ups, Run, Wrap up | All tools |
| 11 | Schedule | always | Set up (filled); Run | All tools |
| 12 | Check-in | always | Set up, Run | All tools |
| 13 | Player briefing | always | Set up; Wrap up | All tools |
| 14 | Summary report | always | Wrap up (filled) | All tools |
| 15 | Offline field | always | Set up, Run | All tools |
| 16 | Import from PickleballBrackets | always | Build | All tools |
| 17 | Tournament Contacts | always | Build | All tools |
| 18 | Coupons | owner/admin | Sign-ups | All tools |
| 19 | Donations | `accepts_donations` | Sign-ups; Wrap up | All tools |
| 20 | Court manager → | always | Run (filled); Set up | All tools |

Not header buttons but placed so nothing is lost: **Attendees** (today only reachable from the "Players registered" stat) becomes the Sign-ups filled button and appears in Wrap up and All tools. **Waitlist** and **Change requests** stay reachable from their stats and from Needs you. Events-section buttons Edit all, Merge, + New event stay in the events section header; Edit all and + New event are also Build tools.

Cancel gets no stage on purpose: a danger action should not sit beside the next step. It lives in All tools under "Danger", last, with its existing refund-warning modal.

## 6. Per-event row: the More / Courts menu

Today the event card has no menu: a flat row of buttons plus a "Courts assigned" chip strip (`EventCard`). Decision: collapse it to one primary, a quick link, and a **More** menu; court chips move into a **Courts** disclosure. Behaviour of every item is unchanged. Only placement changes.

- **Always visible on the row**: the one state-driven button, then **Open →**, then **More**.
  - draft/ready: **Set up & start** (filled; disabled with the "Add at least 2 teams first." reason shown as text, not only a tooltip, under 2 teams)
  - active/medal_round: Open → is filled
  - on_hold: **Resume** (filled)
  - complete: **Verify** (filled)
  - verified: Open → only
- **More menu** (Radix DropdownMenu: `button` with `aria-haspopup="menu"`, arrow keys move, Esc closes, focus returns to the trigger). Items in this order:
  1. Pause (active/medal_round)
  2. Mark complete (active/medal_round)
  3. Reopen (complete; sets back to active)
  4. Unverify (verified)
  5. Edit
  6. Copy (shows "Copying…" and disables while busy)
  7. separator
  8. Delete (danger, last; keeps its existing confirm modal)
  Only the items valid for the event's status appear (same conditions as today). Each item row is at least 44px tall.
- **Courts**: a disclosure on the row, labelled "Courts (n)" where n is the count claimed. Opens the existing chips ("Court 1"...). A chip claimed by another active event stays disabled and says so in text ("In use by another event"), not only a tooltip. No venue court count: show today's sentence, "Set a court count on this tournament's venue to assign courts." Courts disclosure is open by default on Set up, closed on other stages (decision).
- Check from AC8: Pause, Mark complete, Reopen, Edit, Copy, Delete, and the court choices each still work as today. Copy still creates a draft without registrations.

## 7. Layout rules

**390px (design and check here first)**
- No sideways scroll. The page must not exceed 390px, and content is not clipped to hide overflow.
- Every button, link-button, tab, menu item and chip is at least 44px tall (set `minHeight: 44`). Today's buttons are about 30 to 36px, so they all need raising, including Approve/Deny, event buttons and court chips.
- Stage tabs: a single row that scrolls within itself only if five labels do not fit. Preferred: labels short enough to fit as five equal tabs (about 78px each) with the label under a small icon. If they do not fit, **decision:** a 2-line label is not allowed; use the horizontally scrolling tablist with a scroll-snap and edge fade, and the tablist is the only scroller on the page. The selected tab scrolls into view on load.
- First screenful: title + status badge, stage tabs, the filled button at full width, then the Needs you band if non-empty. Tools under the button stack one per row, full width. The stats strip and details block move below the events list on phone.
- Header status buttons (Publish, Close, Cancel) are no longer in the header. The header holds the title, badge, and the stage area.
- Rows with actions stack on phone (rule in DESIGN_PREFERENCES). Refund request rows: text first, Approve and Deny on a second line, each full-width half.
- The floating Feedback button must not cover the filled button.

**1280px**
- Content max width about 960px, left aligned with the existing page gutter.
- Stage tabs left-aligned in one row. Filled button is content-width, not stretched. Tools sit in a row of outlined buttons (wrapping to 2 rows is fine) or a 2 to 3 column grid.
- Needs you sits full width under the tabs. Stats strip and details block keep their current positions and widths.
- Events: one column of cards, as today.

**Style**: inline styles, `var(--token)` only, no raw hex (the current file uses `#fff`, `#2563eb`, and so on; replace them when touching those lines). Filled button uses the existing primary token; secondary uses the existing outline style at 44px minimum height. Selected tab: a 2px underline plus bold label, and the blue only reinforces it (per the DESIGN_PREFERENCES note on selection that does not rely on colour).

## 8. Chosen-stage persistence
- The chosen stage lives in the **URL query: `?stage=build|signups|setup|run|wrapup`.**
- Tapping a tab updates it with `setSearchParams(..., { replace: true })`, so tapping tabs does not stack browser history (decision; Back then leaves the tournament cleanly after you press it from a tool).
- With no `stage` param, the page uses the default from section 2. A bad value falls back to the default.
- Reload keeps it (it is in the URL). Opening a tool and pressing Back returns to `/tournaments/:slug?stage=...` with the same stage open, since that is the history entry the tool was pushed on. No localStorage and no state-only memory.
- The header is shared by every page of the tournament (#1396, 2026-12-24) and shows the stage being looked at, so links back to this page keep that stage. This replaces the earlier rule that they pass nothing.
- If the stage is not the default, the default is not marked. If it is the default and no param exists, leave the URL clean.

## 9. Stage tabs accessibility (Radix Tabs / shadcn conventions)
- `role="tablist"` wrapper with an accessible name ("Tournament stage"); each tab `role="tab"`, `aria-selected`, `aria-controls` pointing at its panel; the panel `role="tabpanel"` with `aria-labelledby`.
- Roving tabindex: the selected tab has `tabIndex=0`, others `-1`. Left/Right arrow keys move between tabs (wrapping), Home/End jump to first/last. Activation follows focus (automatic activation) since panels are cheap.
- Tab focus ring is visible (2px token ring). Tab text is never colour alone for the selected state.
- Mark the stage that the tournament is actually at with a small "Now" text tag, so the organizer knows where they are when browsing another stage. It is text, not just a dot.
- Needs you uses `role="region"` with a heading; count changes are not announced on load.
- More menu: Radix DropdownMenu keys as above. All tools: `aria-expanded` disclosure.

## 10. States
- Loading: existing "Loading…" text, then tabs render only once status and events are known, so the default does not flash from one stage to another.
- Empty Needs you: the band is hidden.
- Error: existing `ErrorBox`. If the Needs you counts fail to load, show "Couldn't load requests. Try again" in the band rather than hiding it.
- No events on Build: filled button stays Continue setup; "Needs an event" is text.
- Stage with nothing to do (for example Wrap up on a draft): the tab still opens, with its filled button disabled and one line saying why.

## 11. Reuses
- `TournamentStatusActions`, `EventCard`, `PublicPageLink`, `ConfirmModal`, `primaryLinkBtn`/`secondaryLinkBtn` styles (raised to 44px), the pending refund section, `Stat`. No second copy of any: stage tools are the same `Link`s moved, not duplicated, and All tools renders from one shared tool list that each stage also filters from (one array with `{label, to, stages, filled?}`).
- If a shared `Tabs` or `DropdownMenu` component does not exist, extract one under `components/` rather than writing it inline in the page (reuse rule D-0049). Search `components/` first.

## 12. Checklist items most at risk
- Touch targets under 44px (events row, chips, Approve/Deny).
- Hover-only information: the "why disabled" reasons are tooltips today (`title=`); show them as text.
- Raw hex in inline styles.
- Colour-only selection on the tabs.
- Danger action (Cancel, Delete) next to a primary one.
- Overflow clipped instead of scrolled at 390px.

## 13. Open for Ron (routes back if you disagree)
1. Live play beats registration status for the default stage (section 2).
2. Review & publish opens the review step and does not publish in one tap.
3. Waitlisted count is added to Needs you.
