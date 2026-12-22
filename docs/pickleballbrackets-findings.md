# PickleballBrackets.com — findings (registrations in, live results out)

Issue #1166 · parent #970 · decision D-0045 (direction) and D-0050 (standing push service).
**Method:** assembled from what is already recorded — the two traces posted on #970
(2026-09-28), what the registration import (#981/#1127) shipped, and the `pbcom-driver/`
code on `main`. **No browsing, no login, nothing sent to PB.com for this document.**

## 1. What PB.com exposes

| Question | Finding | Source |
|---|---|---|
| Public API? | **None.** No JSON/REST API, no documented integration other than DUPR and Stripe. | #970 research, 2026-09-25 |
| Architecture | Classic **ASP.NET WebForms**: every page is `.aspx`, server-rendered, ViewState-bound (`eI.aspx` dashboard, `eDB.aspx` Live Console, `ciu.aspx` Court Desk, `aS.aspx` Events, `raS.aspx` Attendees). | director-session trace |
| XHR to replay? | **No.** The Live Console loads its events embedded in the HTML (zero app-data XHRs); even Court Desk "Refresh" is a full page navigation. XHR replay is not an option. | director-session trace |
| Registration list | Directors get it from the **Attendees** page: **"Export Player w/ Events (Flat File)"**. One summary row per attendee plus one entry row per division; carries contact, DUPR id/ratings, fees. | registration-pull trace |
| Doubles partners | **Not in the flat file** (Team* columns come back blank). Partnerships are only visible on the Attendees page itself. | `pbPartners.ts` header |
| Live brackets | Live Console queue Verify → Waiting → Running → Completed; Court Desk scoring = Score ID → Get Score Card → enter game score → submit. All page-based. | director-session trace |
| Login | Emailed one-time code; no unattended login. | D-0050 |

## 2. What exists in this repo today

- **Pull (done).** The flat-file import (`web/src/lib/pbImport.ts`, `pbReconcile.ts`,
  `pbRegistrationImport.ts`, edge function `import-pb-registrations`, admin `PbImportPage`)
  parses the file in the browser, shows a reviewable preview, and writes idempotently keyed on
  PB.com's ids. No call to PB.com is made. Partner linkage that the file lacks is handled by
  `pbPartners.ts`, fed by a scrape of the Attendees page.
- **Push (built, supervised-to-standing).** `pbcom-driver/` drives PB.com with Playwright as the
  org's own director: the 6-step verify wizard + Start Matches, and the score-card modal; a
  durable push ledger (`pbcom_push_ledger`, `pbcom_push_state`) makes it idempotent with
  verify-after-write; `poll` runs on the mini (launchd, ~150 s) behind the `PBCOM_PUSH_HOST`-style
  singleton gate; a lapsed session records `needs_attention` and posts a Discord alert. A score
  pull (`poll-scores`, edge function `record-pbcom-score`) also exists. It never deletes on PB.com.

So the question this issue was filed to answer — *can the push be built?* — is answered by the
code: **yes, UI automation, and most of it has been built.**

## 3. What it would take (remaining)

Everything below is upkeep or hardening, not new capability:
1. Keep the form flows working as PB.com changes its pages (selectors, wizard steps).
2. A rehearsal on PB.com's training server before each season / after any PB.com redesign.
3. Re-auth by a human whenever the one-time-code session lapses.
4. The unconfirmed items in section 5.

## 4. Terms of service and upkeep risk

- **ToS: grey, not verified.** PB.com has no API and no published automation policy that we have
  recorded; driving the director UI with a script is the same actions as a human but automated.
  Mitigations already in place: it uses **the org's own PB.com account and own event data**, never
  deletes, runs a low-rate (~150 s) poll, and is supervised at first use. **Nobody has read PB.com's
  actual terms for this document** — that read is a "still to capture" item. The residual risk is
  account suspension for the org's director login.
- **Brittleness.** WebForms ViewState/selector coupling breaks on any PB.com UI change. Detected by
  verify-after-write → `needs_attention` + Discord alert (fail loud, not silent drift). Cost is a
  recurring maintenance chore, not a one-off build.
- **PII.** The flat file and Attendees page carry player contact data; the import keeps the raw file in
  the browser, and the driver runs on the club's mini with env-only credentials.
- **Manual fallback exists** and is always available: run in B&E, the desk keys results into PB.com
  at round boundaries.

## 5. Still to capture (needs a live look — not done here)

- PB.com's written terms on automated access / scripted director use.
- Whether PB.com offers any partner/API program to tournament hosts we could ask about.
- A fresh walk of the bracket-start and score-submit forms after any PB.com redesign (the driver's
  last capture is the 2026-09 training-server session).
- Whether the flat file's columns have changed since the sample the import was mapped from.

## 6. Recommendation (push half)

**Build part of it — which is what has already happened. Keep the built driver; build nothing new
now.** Registrations in (file import) is shipped and is the right v1. The push is built and gated
sensibly; dropping it would throw away working code for an event-day convenience that the manual
mirror only covers with desk labor. The one thing to do before leaning on it commercially for
other orgs is the ToS read in section 5 — that is the single item that could turn "keep" into
"drop". Not recommended: a connected (credentialed) registration pull — the file import has no
login on the critical path, and the v2 trigger set in #970 has not been met.
