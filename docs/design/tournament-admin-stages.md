# Tournament admin, organized by stage

Design brief (Jony, Mode A), 2026-12-21. Written before the build. The author does not grade it; a fresh critic does.
Checklist numbers refer to daemon `infrastructure/design-gate/CHECKLIST.md`.

**The answer in one paragraph.** The tournament home shows one stage at a time: Build, Sign-ups, Set up, Run, Wrap up.
It opens on the stage the tournament's own data points to, and the other four are one tap away. Each stage has one
filled button and a short list of named tools. A **Tools** menu on the home (every tournament page is #1348) reaches every tool without
going home. Event cards drop from up to 10 visible controls to 2, plus one or two rows that open. No tool is lost, and nothing about what a tool
does changes.

## 1. What it looks like today

Measured on a populated local copy, one tournament per stage, by script at 390x844. "Filled" counts ink-filled buttons
and leaves out selected court chips.

| Stage sampled | Controls on the page | Header buttons | Filled buttons | Controls under 44px tall | Events heading starts at | Page height |
|---|---|---|---|---|---|---|
| Building (2 events) | 37 | 13 | 4 | 35 | 983px | 1500px |
| Registration (6 events, 2 refund requests) | 82 | 15 | 10 | 77 | 1459px | 2912px |
| Setup (6 events) | 77 | 16 | 9 | 74 | 979px | 2564px |
| Running (6 events) | 80 | 16 | 7 | 77 | 979px | 2564px |
| Post (6 events) | 76 | 14 | 3 | 73 | 983px | 2568px |

- The same header shows at every stage. A draft offers Summary report; a finished tournament's only filled header button
  is Court manager (1, 2).
- On a phone the header buttons run from about 285px to 555px. No event is on the first screen at any stage (16).
- "Mark complete" is filled during setup, before a game has been played (2).
- Every tool page offers only "← back", so going from Check-in to Court manager means passing through the home (12).

## 2. What the organizer does at each stage

**Email sample.** 24 threads opened, about 20 more judged from search snippets. Counts are threads, and one thread can count
twice. Most player mail is from two tournaments that took registration **on another platform**, so it shows what players
need, not how our screens perform. One tournament in the sample registered on Bert & Erne.

| Stage | Job | What triggers it | Tool used | How often in the email |
|---|---|---|---|---|
| Build | Set brackets, capacity, prices, policies; connect payments; publish | A host agrees to a tournament | Setup wizard, events editor, coupons, contacts | One long host thread (51 messages) plus smaller ones. Price and bracket changes came **after** going live |
| Sign-ups | Repair partners and teams | "My partner isn't on the roster", a failed invite, two people looking | Attendees, pending invites, event Teams tab | ~9 |
| Sign-ups | Fit people in | "Is there room?", late entry | Attendees, waitlist | ~4, plus 4 waitlist adds or removals |
| Sign-ups | Move or drop a bracket | A player asks | Attendees, change requests | ~4 |
| Sign-ups | Answer refund and charge questions | A player withdraws or is billed | Refund requests on the home | 2 |
| Sign-ups | Say whether it is DUPR rated | A player asks | None; it is page copy | 3 |
| Set up | Tell people when they play | "What time do I play?" | Schedule, Player briefing | **11, the largest single kind.** About 6 arrived while registration was open, about 5 in the last 2-3 days |
| Set up | Close sign-ups, fix odd teams, set courts and pools, print, prepare the offline laptop | The runbook's T-7 to T-1 lists | Schedule, Attendees, Merge, event console, Offline field | 0; evidence is the runbooks |
| Run | Check people in, start events, keep courts full, enter scores | The clock | Check-in, event console, Court manager | 0 from organizers; evidence is the runbooks and STATUS.md |
| Wrap up | Results, recap, unpaid balances, ratings submission | The last medal match | Summary report, results export | 4 threads, one each: ratings, press, unpaid balance, thank-you |

STATUS.md adds two patterns. Partner invites that failed and needed hand repair recur through December 2026. A
spot opened on 2026-12-18 and nobody offered it until 2026-12-20, because nothing on the home said so.

**What this settles**
- Schedule leads Set up. It answers the most common question.
- Attendees leads Sign-ups. Partner, late-entry and move requests are all handled there.
- Build must stay one tap away during Sign-ups, because organizers do keep building.

## 3. The structure

### Which stage opens

The first matching row wins. It is worked out on page load, after the existing status refresh has run.

| # | If | Opens on |
|---|---|---|
| 1 | Status is cancelled | Wrap up, in its cancelled state |
| 2 | Status is completed | Wrap up |
| 3 | Any event is active, in its medal round or on hold | Run |
| 4 | There are events and all are complete or verified | Wrap up |
| 5 | Status is draft | Build |
| 6 | Today is between the start and end dates | Run |
| 7 | The end date has passed | Wrap up |
| 8 | Status is closed, or the registration deadline has passed | Set up |
| 9 | There are no events, or registration has not opened | Build |
| 10 | Anything else | Sign-ups |

- **It is a view, never a write.** PRODUCT_CONTEXT rules out a "global date-based auto-transition for the tournament",
  and this makes none. Stage is not stored. The status changes the home already makes on load stay exactly as they are.
- **The organizer's choice wins.** Tapping a stage puts `?stage=` in the address, so reload, Back and a shared link keep it.
- A tab never implies status. The status badge sits beside the title at every stage.
- A closed tournament that is reopened falls to row 10 by itself, unless its deadline has still passed.

### The four hard cases

1. **Building while registration is open.** Build is the first tab and works the same when published. Locks on prices and
   other settings stay where they are, inside those tools.
2. **Some events running, others not.** One live event opens Run. Each event card acts on its own status, so an event that
   hasn't started offers "Set up & start" next to one that is playing.
3. **A tool needed out of its stage.** Two taps from the home: Tools, then the tool.
4. **Tool to tool.** The same Tools menu, on the same row as the back link. Not built yet: #1348.

### The Tools menu

One menu on the home, the same contents and order at every stage, grouped under the stage names. It is a menu, not a strip (13), and its
groups hold at most five items (11).

- **Build:** Tournament setup · New event · Edit all events · Tournament contacts · Coupons (owners and admins)
- **Sign-ups:** Attendees · Waitlist · Change requests · Import from PickleballBrackets · Donations (when accepted)
- **Set up:** Schedule · Player briefing · Merge events (2+ events) · Offline field
- **Run:** Check-in · Court manager
- **Wrap up:** Summary report
- **Tournament:** Tournament home · Public page (once published) · Tournament status

The menu marks the page you are on. On the setup wizard it is left out, because the wizard has its own section list and
"Save & exit". It carries `no-print`, so score sheets and pool sheets print as they do now.

### Who gets the filled button

**The page does; event cards and refund rows never do.** An event card is a repeated row (18), and on a mixed day its label
changes from card to card, so filled buttons there compete with each other and with the page. Today's setup home shows nine.

## 4. Control inventory

### Tournament home

| Control | Today | New home | Why |
|---|---|---|---|
| Publish | Header, filled | Tournament status section, outlined | Same action, no longer rivals the wizard. See open question 1 |
| Close registration / Reopen registration | Header | Tournament status section | Status changes live together, in one place, at every stage |
| Mark complete / Reopen (tournament) | Header, filled when closed | Tournament status section, outlined | Filled today before play begins |
| Cancel | Header, red, beside Publish | Tournament status section, last, reads **Cancel tournament** | Destructive action away from the primary (2); "Cancel" alone is unclear (6) |
| Reactivate | Header | Wrap up's cancelled panel | The only next move there (15) |
| Refund result and Retry failed refunds | Panel after cancelling | Same panel, top of the page | Unchanged |
| Edit | Header | Tools and Build: **Tournament setup** | "Edit" didn't say what |
| Continue setup → | Header, drafts | Build's primary button | Same address as Edit; one door |
| Public page, Copy link | Header | Title area, once published | Used at every stage |
| Schedule | Header | Set up primary; Tools | |
| Check-in | Header | Run; Tools | |
| Player briefing | Header | Set up; Tools | |
| Summary report | Header | Wrap up primary; Tools | |
| Offline field | Header | Set up, last; Tools | Needed once, two days out |
| Import from PickleballBrackets | Header | Sign-ups, last; Tools | Brings in registrations; rare |
| Tournament contacts | Header → wizard step | Build; Tools → its existing standalone page | That page has no link to it today; same component |
| Coupons (owner/admin) | Header → wizard step, odd blue | Build; Tools → its existing standalone page | Same |
| Donations (when accepted) | Header | Sign-ups; Tools | |
| Court manager → | Header, filled at every stage | Run primary; Tools | Filled only when it is the job |
| Players registered tile | Stat tile | Count on the Attendees row | The number opens the rows it counts (20). 73 matched 73 in the sample |
| Waitlisted tile | Stat tile | Count on the Waitlist row | Same |
| Change requests tile | Stat tile | Count on its row; also in "Needs you" when any are open | Same |
| Events tile | Stat tile, no link | **Removed as duplicate** | The Events heading carries the count |
| Dates tile | Stat tile, no link | Line under the title | A fact, not a control |
| Entry fee, venue, address, courts at venue (link) | Details list | Venue under the title; the full list in Build | Building facts |
| Refund requests: Approve, Deny (owner/admin) | Below the details | "Needs you", every stage; Approve becomes outlined | Named on the first screen |
| Edit all | Events heading | Build tool row, **Edit all events**; Tools | |
| Merge | Events heading | Set up tool row, **Merge events**; Tools | Used when brackets come up short |
| + New event | Events heading, filled | Events heading in Build, outlined; Tools | One filled button |

### Event card

| Control | Today | New home | Why |
|---|---|---|---|
| Set up & start, Resume, Verify | Filled, first in the row | On the card, outlined, in Set up, Run and Wrap up; under More in Build and Sign-ups | The status decides the label, as now |
| Open → | In the row | On every card, always | The one label that never changes |
| Pause, Mark complete, Reopen, Unverify | In the row, by status | More | Correct but occasional; events normally complete themselves |
| Edit | In the row | On the card in Build and Sign-ups; under More elsewhere | |
| Copy | In the row | More | This is its only home, so it must survive |
| Delete | In the row, red | More, last, set apart; same confirmation | Destructive (2) |
| Court 1-4 chips | Always open, about 25px tall | **Kept**, behind "Courts: 1, 2, 3" on the card in Set up and Run, at 44px; plain text in other stages | They still work when the schedule is locked, and Schedule's do not, so removing them would take something away |

### Tool pages and other duplicate doors

**Every control below stays on its page, unchanged.** Only the way to reach the page is new.

| Page | Its controls | New way in |
|---|---|---|
| Setup wizard | Ten setup sections plus Review & publish; Back, Skip, Save & continue, Save, Done, Save & exit, Publish tournament; add and remove divisions; link to Edit all events; Stripe settings | Build primary; Tools |
| Edit all events | Add one, Save | Build; Tools |
| New event, Edit event | The event form | Events heading in Build, Tools; event card |
| Tournament contacts | Add, Edit, Remove, move up or down | Build; Tools |
| Coupons | New, Edit, Activate or Deactivate, Delete | Build; Tools |
| Attendees | Download list, By Player / By Event, filter, Manage, Edit, Pair with…, email and phone links; pending invites: Resend, Pair & clear, Remove, Clear, bulk selection | Sign-ups primary; Set up, Run, Wrap up; Tools |
| Waitlist | Add player, Add at a position, Offer spot, Resend offer, Take back offer, Edit, Remove, reorder, search | Sign-ups; Tools |
| Change requests | Open / All, Respond, Send, Cancel | Sign-ups; Needs you; Tools |
| Import | Preview, Import, View attendees | Sign-ups; Tools |
| Donations | List only | Sign-ups; Tools |
| Schedule | Auto-schedule, Clear, Lock or Unlock, Estimate at max teams, Print, Table / Calendar, move up or down, pin, start times, courts, Details & setup, Open console, Setup & start | Set up primary; Tools |
| Player briefing | Send me a test, Send to players, link to Schedule, Open History | Set up; Tools |
| Merge events | Merge one event into another, link to Attendees | Set up; Tools |
| Offline field | Download locked field, import a file | Set up; Tools |
| Check-in | Search, Check in, Undo, Show still missing, Print sheet | Run; Tools |
| Court manager | Court for, Load this match, Pick, Submit & free court, Cancel, Generate playoffs, Simulate round, links to consoles | Run primary; Tools |
| Event console, header and Games | Set up & start, Mark ready, Go to Court Manager, Generate or Reset matches, playoffs and bracket, Bracket / Table, Reset all scores, score entry | Event card, Open → |
| Event console, Teams | Add, Edit or Remove team; Pair teams; the event's waitlist; Seed by DUPR, Randomize seeds or remaining, Distribute alternate, Snake draft | Event card, Open → |
| Event console, Standings and Settings | Export results CSV, Print results, Print bracket; the event form | Event card, Open → |
| Score sheets, Pool sheets, Pairing board, one-event court manager | Print; Auto-match, pair, undo; score entry | Event console, as now |
| Summary report | Email to attendees, Download PDF, Print, Copy as text, Recap page, Copy recap link | Wrap up primary; Tools |

**Duplicate doors**

| Door | Decision | Why |
|---|---|---|
| "← tournament name" on each tool page | Replaced by the shared row (back link + Tools) | One implementation instead of about 15 |
| "← event" on event-level pages | Kept | It goes somewhere different |
| Contacts and Coupons as wizard steps | Kept | Part of first-time setup |
| Old tournament form (`/edit`) | Repoint its one link (the "no court count" notice) to the wizard's Basics step; keep the address | The wizard replaced it |
| Event edit page and the console's Settings tab | Both kept | One shared form already |
| Set up & start on the card, the console and Schedule | All kept | Each is where someone is standing when an event is due; all open the same setup |
| New event, Edit all events, and the wizard's Events step | All kept | One event, many events, and first-time setup are different jobs |
| Waitlist page and the console's Teams tab | Both kept | One shared queue: whole tournament, or one event |
| Courts on the card, on Schedule and in the start setup | All kept | Same records. Only the card's ignores the schedule lock |
| One-event court manager, from the console's Go to Court Manager | Kept | Overlaps the tournament-wide one; see section 7 |

## 5. Build brief: the home, stage by stage

### Shared frame

- **What this screen is for:** "Show me what this tournament needs from me now."
- **Order:** back link and Tools · title, status badge, dates and venue, public page · stage tabs · one-line purpose and the
  primary button · "Needs you", only when there is something · tool rows · Events · Tournament status.
- **Tool rows:** name, a short plain description, a count where there is one, and a chevron. The whole row is the link, 44px or
  taller.
- **Needs you:** the refund requests themselves, each with its own Approve and Deny (21), and a line for open change requests
  that links to their page. With more than two refunds, show two and "Show all 5". Staff without refund rights don't see refunds.
- **Why tabs here and a menu for Tools:** the stage tabs switch what this one page shows. Moving between pages is the
  menu's job (13).
- **Tournament status:** the same section at the foot of every stage. The badge reads "Published · Change" and jumps to it.
- **States:** loading keeps the frame and tabs still. A load failure says what failed and offers Try again. An action that
  fails shows its message beside the action and leaves the page standing; today any error replaces the whole page (3).
- **At phone width:** title, tabs and primary button are in the first screenful, followed by Needs you or the tool rows. Site chrome already takes
  145px, so the Tools button shares the back-link row instead of adding one.
- **Reuses:** `SectionTabs`, `PublicPageLink`, `ConfirmModal`, `PlayerLink`, the existing refund, cancel and start-check modals,
  `ctaPrimaryStyle`, `ctaSecondaryStyle`, `panelMutedStyle`, `sectionH2Style`, `useReturnPlace`.
- **New, once each:** `TournamentToolsMenu`, a tool row, and one list of tools that feeds both. A second copy of that list
  is a defect (10).
- **Checklist items most at risk:** 2, 7, 13, 16, 18, 20, 21.

**Tabs, measured.** In Anton uppercase, "Build · Sign-ups · Set up · Run · Wrap up" fits 390px and 360px on one line at
14px. At today's 15px a label wraps. The owner's longer words (Building, Registration, Setup, Running, Post) overflow at 360px.
Add a `compact` size to `SectionTabs`; do not fork it.

### Each stage

| | Build | Sign-ups | Set up | Run | Wrap up |
|---|---|---|---|---|---|
| **For** | "Get it ready to publish" | "Get everyone in, with a partner" | "Get ready for the day" | "Keep the courts full" | "Close it out" |
| **Primary** | **Continue setup**; **Review & publish** once it has a venue and an event; **Edit setup** after publishing | **Attendees** | **Schedule** | **Check-in** until an event is live, then **Court manager** | **Summary report** |
| **Tool rows** | Edit all events, Tournament contacts, Coupons | Waitlist, Change requests, Donations, Import | Attendees, Player briefing, Merge events, Offline field | The other of Check-in / Court manager, Attendees | Attendees |
| **Also here** | Details list; New event | | | | By start time, so a card stays put when it is verified |
| **Event order** | As created | As created | By start time | Live first, then by start time | By start time (changed while building: with unverified first, the view chased each card down the list) |
| **First screenful at 390** | Continue setup; the three tool rows | Attendees; any refund requests, otherwise the tool rows with counts | Schedule; Attendees, Player briefing | Check-in or Court manager; the other one; the first live event starts | Summary report; Attendees; the first event starts |
| **Most at risk** | 2, 13 (wizard on a phone) | 16, 21 (refunds push the tool rows down) | 13 (Schedule on a phone), 18 | 12, 16, 18 | 15, 20 |
| **Empty** | "No events yet" with Add event | "No one has registered yet" with Copy link | "No start times yet"; Schedule is the button | "Nothing is live. Start an event below" | "No scores recorded yet" |
| **Ends at** | Published, home opens on Sign-ups | Registration closed, home opens on Set up | First event started, home opens on Run | All events complete, home opens on Wrap up | Completed; the row names the recap page |

- **Run changes its primary on purpose.** With no live event, Court manager says only "No active events", which is a dead end
  (12). The runbook has check-in first, from 60 to 15 minutes before play.
- **Run is used on a laptop at a desk** and must also pass at 390. At 1280 the first live event should be visible without
  scrolling.
- **Cancelled:** Wrap up shows "This tournament is cancelled" with Reactivate, outlined, and "Reactivating returns it to
  draft." Attendees stays listed. There is no filled button.

## 6. Build brief: the event card

- **What it is for:** "Which event is this, where is it up to, and what do I do to it next?"
- **The primary action:** none filled. The status action leads, outlined, with Open → beside it.

| Event status | On the card in Set up, Run, Wrap up | Under More |
|---|---|---|
| Draft, ready | Set up & start · Open → | Edit, Copy, Delete |
| Active, medal round | Open → | Pause, Mark complete, Edit, Copy, Delete |
| On hold | Resume · Open → | Edit, Copy, Delete |
| Complete | Verify · Open → | Reopen, Edit, Copy, Delete |
| Verified | Open → | Unverify, Edit, Copy, Delete |

In Build and Sign-ups the card shows **Edit · Open →**, and the status action moves to the top of More.

- **What it shows:** name and status badge; teams against the maximum, format, start time and courts. Eligibility chips appear
  only in Build and Sign-ups.
- **More** opens inside the card, one level deep, and is labelled from what it holds at that moment (19): "More: edit, copy,
  delete", or on a live event "More: pause, mark complete, edit". **Courts** is a second row of the same kind in Set up and Run.
- **States:** with fewer than two teams, "Needs 2 teams to start" replaces the start button; today the reason is only in a
  hover tooltip, which a phone never shows. While an action runs, that button alone is busy. An error shows on the card. The
  "not everyone is checked in" warning is unchanged.
- **At phone width:** name, facts, two buttons and the closed rows, aiming for under 200px; today a card is about 245px. Every
  control is at least 44px.
- **Reuses:** the existing `EventCard`, its status badge and handlers. Do not write a second card for each stage; pass the stage in.
- **Checklist items most at risk:** 4, 7, 18, 19.

## 7. Build notes

- **Architecture check first.** The shared Tools row across the tournament pages is a new surface. Route it to daemon before
  building. It needs only the tournament's name, status and donations setting, plus the person's role.
- **Two pages need a phone fix with this change,** because a stage's primary button lands on each (13). At 390px the wizard
  puts its section list and form side by side and runs 452px too wide: stack them below 768px. Schedule's event table runs
  365px too wide: show each event as a stacked block below 768px. Layout only. If that makes the change too big, ship these
  two first, not after.
- **Tests.** `web/e2e/issue-860-reopen-registration.spec.ts` looks for Close registration and Reopen registration as visible
  buttons on the home. The Tournament status section keeps both visible with the same labels, so it should pass unchanged. No
  other browser test was found that names the home's buttons, and no unit test covers the home page.
- Add unit tests for the ten stage rules, including the reopened, dateless and no-events cases. A missing date skips the row
  that needs it.

**Left for later, on purpose**
- Joining the one-event court manager to the tournament-wide one. That changes a tool.
- "Simulate round" is the first button on the live Court manager and fills in random scores. It should not be there on the
  day, but removing it changes a tool. It deserves its own fix soon.
- Whether the card's courts should respect the schedule lock. Today they don't; changing that changes a tool.
- Telling the organizer when a spot opens for someone on the waitlist. The home doesn't load that today.
- Simplifying the event console, and button styles that differ from page to page.

## 8. Verified, assumed, not read

**Verified by reading the code:** (tool-page control lists were pulled from the source by script, then spot-checked on screen) routes, home controls and their conditions, event status actions, court records written by the card
and Schedule, that Schedule's court buttons obey the lock and the card's don't, both publish paths, and role limits on coupons and refunds.
**Verified on screen (local copy, 390 and 1280):** the figures in section 1, both sideways overflows, and tab fit. All five sample
tournaments fall to the expected stage when the rules are applied by hand. Table writes were blocked while shooting.
**Assumed:** the closed-card height; that Tools will fit beside the longest tournament name (truncate the name); that `useReturnPlace` keeps `?stage=`, which must be tested.
**Not seen working:** refunds and email, because server functions don't run locally; staff-role and cancelled views; a
tournament accepting registrations on its own playing day.
**Email not read:** about 160 of roughly 201 threads for the October tournament, including its building period; the 51-message
thread was read in shortened form; attachments and flyers were not opened; one other tournament surfaced only a flyer and one club only an
announcement; a second connected mailbox was not searched. No email shows the running stage.

## 9. Open question for the owner

1. **Should Publish always go through the review step?** The button on the home publishes at once. The wizard's review step
   first requires a venue and an event, and warns about a missing cancellation policy or payments. This design keeps both
   and makes the reviewed one the main button. Recommended: drop the unchecked one. It changes behaviour, so it is not
   assumed here.

## What the page does after a change
A change can switch the stage or re-sort the cards, and its reply can take seconds. The rule:

- **Nothing touched since the press:** bring what changed into view.
- **Touched, and what changed is still on screen:** it stays at the same height. The page moves around it, not the other way.
- **Touched, and it has been scrolled away (or it is new, like a copy):** the page stays where it is, and the result is said at the bottom of the screen, naming the item, with Show and Dismiss. This holds for successes and refusals alike, so no result is ever silent.
- **Confirmed in a dialog** (cancel, delete, approve, deny): the dialog stays open until the reply, so the organizer has not moved on. The result always comes into view. When the row is gone (a delete, an approved or denied refund) it is said at the bottom of the screen for ten seconds.
- **On the tournaments list**, where Archive has no confirmation, no row ever moves: an archived or deleted row keeps its place and says so until the list is opened again, and a refusal is said at the bottom of the screen until dismissed.
- **A refresh that fails after a save** never replaces a refusal. If the organizer has moved on, it waits at the end of the page.

## Who can change what
The database takes changes to a tournament, its events, courts, coupons and contacts from owners and admins only. It turns staff down by changing nothing, with no error. So:

- Staff see the stages, events and read-only tools, with no control that would be refused, and one line saying who can make changes. Schedule and the tournaments list are read-only for them, and Run's filled button is Check-in.
- Pages that only make those changes (new tournament, setup wizard, event forms, merge, court manager) turn staff away with the same line when reached by a shared link.
- Staff tools, checked against the database rules: Attendees, Waitlist, Change requests, Check-in, Import, Offline field and Player briefing take staff changes; Donations, Contacts, Schedule and Summary report change nothing for them. The event's own page still shows staff controls it should not; that is a separate story.
- Every save on the tournaments list, home, coupons and contacts asks for the row it changed. No row back is a refusal, and is said as one.

## Relation to the code-only brief
A shorter brief for the same work landed on `main` first (#1358), written from the code without the rendered stages or this branch. This file replaces it and keeps its structure: the same five stages, one filled button each, "Needs you", "All tools", and More / Courts on the event card. Where the two differ, this one describes what was built and graded:

- Waitlisted players show as a count beside the Waitlist tool, not under "Needs you": a full bracket is normal, not something waiting on the organizer.
- Status buttons live in the Tournament status section, reached from "Change it" beside the badge, rather than in "All tools".
- A cancelled tournament opens on Wrap up, where its refund result is, with Reactivate there.
