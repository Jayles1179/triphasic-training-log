# Prioritized improvement backlog

Generated from `backlog.json` by `ops/business-validation.mjs render`. Edit the JSON, not this file.
The linked issues stay authoritative. No item here authorizes billing, spending or a launch.

## By day 30

### BV-01 — Make the public catalog and joining story true

- **Evidence:** The live homepage on 2026-12-28 lists Forged Strength and Tone, which are not in MEMBER_PROGRAMS, and omits ALLOY and COBALT. The homepage says joining is in person while /learn and /subscription describe an Apple subscription.
- **Expected impact:** Removes a promise CGA cannot keep, before any traffic is paid for with founder time.
- **Effort:** Small (1 PR)
- **Acceptance criteria:**
  - Homepage and guides name only programs a member can be granted, checked by a test against MEMBER_PROGRAMS
  - Every public page tells the same joining story and offers no purchase that does not exist
  - Homepage links Privacy, Terms, Subscription and Support
- **Responsible:** Freebuff
- **Depends on:** A free release slot
- **Verification:** Claude exact-head audit, then a live read of /, /learn, all four guides and /subscription
- **Existing work:** #269

### BV-02 — Put the CGA name and a way back on the sign-in page

- **Evidence:** Live app.cgaathletics.fit/signin still shows the heading 'Triphasic Training Log'. #205 records no support, home or recovery link.
- **Expected impact:** A first impression that matches the brand, and fewer members locked out.
- **Effort:** Small (can join BV-01)
- **Acceptance criteria:**
  - Title and heading say CGA Athletics
  - Support and home links are present and tappable at 44 px
  - Both sign-in forms, cookies and rate limits are unchanged
- **Responsible:** Freebuff
- **Depends on:** BV-01 slot; shared Worker file
- **Verification:** Existing sign-in and isolation suites, then a live GET of /signin
- **Existing work:** #269, #205

### BV-03 — Get the risk acknowledgment approved and active

- **Evidence:** #216 is an owner-declared pre-launch blocker. The code is prepared and deliberately inactive.
- **Expected impact:** Clears critical gate G2.
- **Effort:** Owner and counsel time; small activation PR
- **Acceptance criteria:**
  - Counsel-reviewed text and owner approval date recorded
  - Activation follows the #216 checklist exactly
  - A member cannot start a new workout before acknowledging; history stays available
- **Responsible:** Freebuff (activation); Jason (approval)
- **Depends on:** Legal review. Any fee needs Jason's approval first.
- **Verification:** Claude audit, then the live check in #216
- **Existing work:** #216

### BV-04 — Prove purchase and device behavior on a real iPhone

- **Evidence:** No recorded evidence of a Sandbox purchase, renewal, cancellation, restore or refund, or of a physical-iPhone workout.
- **Expected impact:** Clears G1 and the device half of G3.
- **Effort:** Medium; Apple account steps are owner-only
- **Acceptance criteria:**
  - Every item in the RELEASE.md device checklist has a dated pass or fail
  - The App Store Connect price and trial read $7.99 and one week
  - One complete workout, including an offline stretch, is logged and still there after reconnecting
- **Responsible:** Freebuff (build and fixes); Jason (Apple account and iPhone)
- **Depends on:** Apple Developer membership, agreements and TestFlight
- **Verification:** Screenshots or recording linked on #122 and #205, without personal data
- **Existing work:** #122, #205

### BV-05 — Release the staged offline cache fix

- **Evidence:** On main, sw.js calls response.clone() after an async cache open. #122 records a reproduction with no cached copy and a fix with 5 of 5 tests passing. Competitor reviews also complain about lost workouts and weak offline use.
- **Expected impact:** Clears the code half of G3 and protects trust in logging.
- **Effort:** Small; fix already written
- **Acceptance criteria:**
  - The regression test fails on old code and passes on the new head
  - Existing PWA update suite stays green
  - The fix is live
- **Responsible:** Freebuff
- **Depends on:** A release slot after #169 work
- **Verification:** Claude audit and live byte check; the device check belongs to BV-04
- **Existing work:** #122

### BV-14 — Write down what CGA really costs

- **Evidence:** Only Apple's $99 a year is documented. Every other running cost in financial-assumptions.json is still unknown.
- **Expected impact:** Turns break-even from a range into a number.
- **Effort:** Small, about one hour
- **Acceptance criteria:**
  - Monthly cost of AI tools, domain, insurance and other software recorded privately
  - Small Business Program status confirmed
  - Model re-run privately; actual figures stay out of this public repository
- **Responsible:** Lloyd (worksheet); Jason (figures)
- **Depends on:** None
- **Verification:** Second read of each cost against its bill
- **Existing work:** #205

## By day 60

### BV-06 — Give the workout screen one clear next action

- **Evidence:** In emulation at 390 px, FINISH WORKOUT is a full-width orange button from set one and matches COMPLETE SET. Effort can be entered in two places around that button. A first-ever exercise says 'Maintain'.
- **Expected impact:** Less hesitation per set and fewer accidental finishes.
- **Effort:** Medium
- **Acceptance criteria:**
  - Finish is visually secondary until the last set is done or skipped
  - Effort is entered in one place, above COMPLETE SET
  - With no history the card says it is a starting set
  - Controls used during a workout are at least 44 px
- **Responsible:** Kilo
- **Depends on:** Lloyd's written spec; no overlap with open #169 work
- **Verification:** Screenshots at 320, 390 and 430 px, dock tests, then a physical-iPhone check
- **Existing work:** #169

### BV-07 — Replace the weakest demonstrations people see first

- **Evidence:** 286 of 394 named guides are illustrations, not photo-style guides.
- **Expected impact:** Better form confidence for beginners and a more premium first week.
- **Effort:** Medium, continuous
- **Acceptance criteria:**
  - List the exercises in week one of the three beginner-friendly programs
  - Every one has an approved photo-style guide or video
  - No movement is substituted for another
- **Responsible:** Ren (assets); Freebuff (integration)
- **Depends on:** The existing #111 pipeline and queue
- **Verification:** Claude safety verdict per asset and live hash check
- **Existing work:** #111, #250

### BV-08 — Talk to ten real people

- **Evidence:** All panel results are simulated. No outcome or usability evidence from customers exists.
- **Expected impact:** Replaces the largest set of guesses in this assessment.
- **Effort:** Small in cost, 10-15 founder hours
- **Acceptance criteria:**
  - Ten adults outside the family, at least five in the primary buyer group and two on Android
  - Each tries the first workout and answers the same questions
  - Findings are recorded without names, and at least three panel rules are confirmed or changed
- **Responsible:** Lloyd (plan and synthesis); Jason (recruiting)
- **Depends on:** Risk acknowledgment or supervised sessions; consent
- **Verification:** Notes reviewed against the panel rules next month
- **Existing work:** #205

### BV-09 — Measure the first week

- **Evidence:** Trial, first-workout and retention counts exist on the owner's Business page, but no target or decision rule does.
- **Expected impact:** Shows whether people reach value before a trial ends.
- **Effort:** Small
- **Acceptance criteria:**
  - Define activation as the first finished workout within 48 hours and a second within 7 days
  - Show both by weekly cohort on the owner-only page
  - Suppress rates when a cohort has fewer than 20 people
- **Responsible:** Freebuff
- **Depends on:** BV-04; the attribution contract in #205
- **Verification:** Synthetic cohort tests; no invented production events
- **Existing work:** #205

### BV-10 — Choose one sharp promise and test it

- **Evidence:** Boostcamp gives away more than 14,000 programs, so a program library is not a reason to pay. JuggernautAI charges $34.99 for readiness-based training.
- **Expected impact:** A reason to choose CGA that is hard to compare with a free logger.
- **Effort:** Small
- **Acceptance criteria:**
  - One sentence for time-constrained working adults and parents: strength that adjusts to your day, with safety checks built in
  - Two versions tested through the existing Monday contract
  - Result reported with its sample size, or 'not enough data'
- **Responsible:** Lloyd
- **Depends on:** BV-01; existing Growth Agent slots
- **Verification:** Monday packet, compared by registered campaign
- **Existing work:** #205

## By day 90

### BV-11 — Decide on a yearly plan and a no-card trial

- **Evidence:** CGA has one monthly price. Adapty reports that yearly plans make 60.6% of Health & Fitness subscription revenue and retain better. Ladder's trial takes no payment details.
- **Expected impact:** Could raise lifetime value; could also lower cash per month.
- **Effort:** Decision memo only
- **Acceptance criteria:**
  - Memo compares keep, add yearly, and change trial using the scenario model
  - Uses at least 30 ended trials, or says the data is not there yet
  - Jason records the decision. No billing change without it
- **Responsible:** Lloyd (memo); Jason (decision)
- **Depends on:** BV-04 and BV-09
- **Verification:** Model re-run with observed conversion and churn
- **Existing work:** #205

### BV-12 — Decide who CGA will not serve yet

- **Evidence:** Buying is planned for iPhone only. The panel assumes 26 of 100 people use Android and all are blocked. Several expect their equipment to sync.
- **Expected impact:** Stops wasted marketing, or makes the case for a second channel.
- **Effort:** Decision memo only
- **Acceptance criteria:**
  - Memo states iPhone-only, web membership or Android, with cost and rules for each
  - Public pages state device requirements plainly
  - No build starts from this memo
- **Responsible:** Lloyd (memo); Jason (decision)
- **Depends on:** BV-08 interviews; provider and platform rules
- **Verification:** Claude checks factual claims against sources
- **Existing work:** #187, #205

### BV-13 — Collect honest proof

- **Evidence:** No public review, case study or outcome evidence was found. 'Who has got results?' is a leading objection in the simulated panel.
- **Expected impact:** Strengthens trust and gives CGA something harder to copy.
- **Effort:** Medium
- **Acceptance criteria:**
  - Three members complete an eight-week program and agree in writing to share results
  - Each story states starting point, sessions completed and measured change
  - No guarantee, medical claim, reward for praise or edited wording
- **Responsible:** Lloyd (stories); Ren (production)
- **Depends on:** A real cohort from BV-04; consent wording
- **Verification:** Claude checks each claim against the member's agreed record
- **Existing work:** #205
