# AI usage log

## Contribution and review

The project author estimates that they wrote approximately **30% of the code** and reports manually reviewing the work phase by phase. This is a personal estimate. No line-count or Git authorship analysis was used to apportion the work. The author provided requirements, reviewed the UI and ordering behavior, supplied reproduction cases and previously checked Chrome microphone transcription and speech playback manually.

Codex assisted with implementation, debugging, automated tests, synthetic browser checks, live evaluation and documentation as described below. The live Gemini scorer used scripted follow-ups and approvals. The author’s manual review and the automated score are separate evidence.

## Phase 9 sign-off addendum

After the original audit, the author supplied the exact G1–G3 and bonus wording. Codex reconciled it in [SIGNOFF.md](SIGNOFF.md) and the README, added the architecture diagram and hosting guidance, and cleared the three prefilled defaults in the example environment file. Historical evaluation artifacts remain unchanged. The isolated d531297 clone rebuilt, seeded twice with the blank template and explicit isolated paths, and passed 115/115 tests with zero skips. This review reused the prior live Gemini and Chrome evidence. It did not rerun the model evaluation, deploy a service or change billing.

## Phase 7B · 2026-12-25

Codex reviewed the existing voice implementation and partial edits, extended Hindi and Hinglish parsing and the Gemini prompt, added regression tests, and prepared the documentation. The application keeps placement outside Gemini's function declarations. Consent is checked against the original message.

One live gemini-3.5-flash-lite smoke scenario used the supplied catalog, an in-memory database, loopback MCP and a fresh Delhi evaluator with nonveg profile, no saved exclusions and ₹1,500 budget. The evaluator meter paced starts at 8 RPM. Both model requests returned HTTP 200.

> Mujhe do plate veg paneer order kar do, 800 रुपये तक, bina moongfali. Sabse sasta matching dish chuno.

The observed MCP sequence was view_cart, search_restaurants, add_to_cart, preview_order, then view_cart on the conditional reply. Search used q paneer, diet veg, allergens [peanut] and max_price 400. The edit used returned ID D0802, mode set, quantity 2, max_total 800, diet veg and allergens [peanut]. Preview showed ₹368. The reply “haan agar kal aaye” yielded clarification. There were zero place_order calls and zero database orders. This was a targeted check of arguments and consent, with no full evaluation rerun or global cheapest-price audit.

The TypeScript build passed and 57/57 automated tests passed with no skips. Three simulated speech tests used browser API doubles. The user previously verified microphone transcription and speech playback manually in Chrome. Codex did not repeat the physical device check.

## Phase 7C · Shared group ordering

Codex implemented the group schema, authenticated routes, shared checkout integration, browser dialog, tests and documentation. Group operations use no Gemini calls. No external messaging, payments, deployment or M6 reevaluation took place.

The Node 24 TypeScript build passed. All 67 automated tests passed with zero skips, including the 61 existing tests and six group tests. Tests used isolated SQLite databases and loopback HTTP. Coverage includes protected invitations, membership, own-item edits, eligibility, budgets, ETA, cart separation, stale credentials, second consent, concurrent placement and transactional rollback.

Two real headless Chrome runs used separate browser contexts for a synthetic host and friend in each run, a local Express server and freshly seeded in-memory SQLite. Chrome copied the invite, the friend signed up through the link, joined and contributed, and the host refreshed, previewed and confirmed. The friend’s group dialog fit a 390-pixel viewport. The normal run placed one ₹343 order. The second run used six portions totaling ₹2,058. No order existed after the first confirmation and the second button was disabled until the amount was acknowledged. Each run ended with one intended order, 52 minutes ETA, zero personal cart rows and zero unintended orders. The checks exercised local Chrome only. Cross-device sharing and other browser engines were not tested.

## Browser session regression

Codex reproduced a hard reload returning to login with one valid SQLite session. Browser-specific signup, login and logout now use the existing session ledger and an HttpOnly cookie. The build and 72/72 tests passed with zero skips. Five new tests cover restoration, isolation, CSRF, credential lifecycle, HTTPS cookie flags and external bearer compatibility.

Headless Chrome on isolated loopback servers verified normal and cache-bypassing reloads, profile and personal cart restoration, regular versus incognito isolation, new and already signed-in invite recipients, logout, expiry and revocation. Zero orders were placed. An intermediate localhost:3000 check reached an existing server. The two synthetic accounts and unplaced group from that attempt were identified by UUID format, timestamps and exact contents, then removed transactionally. The signed-in invitation and revocation check was repeated on an isolated dynamic port. No live HTTPS deployment was tested.

## Phase 8C workspace

Codex revised the existing HTML, CSS and browser JavaScript, including the pending full-width layout, and applied Segoe UI across the app. The server, cookie authentication and eight MCP tools were unchanged. The TypeScript build succeeded and all 75 existing tests plus three new tests passed. The new tests cover text-safe price and ETA formatting, second approval and expiry, and timeline transitions including cancellation.

Automated headless Chrome checks used synthetic accounts, temporary profiles and in-memory SQLite on isolated loopback ports. Screenshots were inspected locally under dist/workspace-shots. Login, signup and home were checked at 1920×1080, 1440×900, 768×1024, 390×844 and 320×568 with no horizontal overflow. Checks included keyboard access, incorrect credentials, refresh and hard reload, profile changes, rejection and a ₹1 budget block that invalidated a preview.

One live Gemini request from the browser used two successful model calls. The activity trace showed cart lookup, restaurant search (13 results), cart update and preview. The ₹184 order with a 49-minute estimate was placed only after explicit confirmation. Actual SSE updates reached Delivered with an accelerated test clock. In separate sessions a friend joined via invitation, signed up and contributed. The host refreshed and confirmed one ₹343 group order with the personal cart unchanged. A separate 320px run exercised expiry with a shifted clock, then a ₹2,058 order with two confirmations. Three intended simulated placements across these runs and zero unintended placements.

Speech APIs were disabled for the Chrome fallback check. Automated speech tests use simulations. No physical microphone check, full M6 reevaluation, deployment or push in this phase.

## Phase 8E verification

Starting at b9a1dde after the targeted snack regression, Codex implemented the order budget, navigation, saved drafts, history, review and migration changes. The chosen behavior requires a separate order selection, supports opting into the saved default and keeps a nonempty cart across New chat. Save for later moves a cart and restore copies it. History reads the existing simulation lifecycle. V5 keeps the existing street field, adds delivery details and stores cart selection and draft snapshots separately from approvals.

The initial run exposed extra null fields in an evaluator response after a city change. The corrected code reads the persisted profile to omit absent optional values. A keyboard check also caught Escape returning focus to the chat composer. The mobile menu now returns focus to its trigger. The final Node 24.22.0 build and JavaScript syntax checks passed. npm.cmd test reported 103 passes, zero failed and zero skipped. The eight new tests use synthetic in-memory SQLite fixtures. They include concurrent accounts, same-account bearer ceilings, ownership and revision errors, address and budget invalidation, price changes and rollback, host and member controls, chat/reset behavior and a v4 upgrade.

The final loopback Chrome run kept two isolated cookie contexts open together. The 1366×812 Pune vegetarian account excluded peanuts. The 375×812 Delhi Jain account excluded egg. Each had a synthetic ₹600 default. The run checked explicit chat selection, empty and nonempty resets, separate ₹700 and ₹2,500 order caps, browse, add, named save and restore, refresh, a chat quantity edit, review focus, a delivery edit, consent, history and live tracking on reload. The ₹2,199 order stayed unplaced after first consent. The final run recorded exactly two intended simulated orders, including the two-portion Pune order. It checked desktop collapse, mobile Tab and Escape, and 320×568 tracking/cart and group views. Captured layouts passed horizontal overflow assertions. Local screenshots and the temporary Chrome harness remain outside version control under dist.

These were emulated viewports and synthetic data. No physical device, screen reader, microphone, real location, Gemini request, full M6 rerun, deployment or push was used in this phase. Earlier evidence remains historical.

## Phase 8F verification

The user supplied the failing examples, workflow requirements and review criteria. Codex inspected the implementation, reproduced the defects, implemented the changes, wrote the tests and ran the checks below. Previous human contributions and evaluation evidence remain as recorded above.

The clean baf61ed baseline passed 103 tests. Sandbox loopback connections initially failed with EACCES, so HTTP tests ran with loopback access. Node 24.22.0 built successfully and all 110 tests passed with zero skips. The seven additions cover category aliases and alternatives, draft budgets and rejected increases, archive ownership and sign-in, chat amounts and populated-cart search, placement events, privacy and pagination, and duplicate receipt suppression. Existing snack tests were updated for classified results with suitable synthetic dishes. A quoted literal request retains the old no-match assertion. Concurrent cookie tests covered isolated carts, budgets, drafts, approvals, orders and tracking access. Separate concurrent chat tests covered read and delete ownership.

The supplied catalog was seeded in memory. Before the change, a fresh Bengaluru vegetarian evaluator with ₹600 and no saved exclusions got zero restaurants for snack, then nine in the broader fallback. It offered ₹92 Pani Puri while reporting no literal match. Two subsequent live Gemini runs each found three matching restaurants. Follow-up model calls were delayed by 16 seconds. In the final run Gemini supplied Bengaluru, veg, snack and max_price 199.99. The local MCP client also sent the explicit peanut exclusion. The reply included Pani Puri (Special) at ₹92 and Pav Bhaji at ₹92 and ₹136. All three runs ended with zero cart lines and zero orders.

The failing restore test measured ₹199.99 after selecting ₹250. The corrected draft totaled ₹184 with ₹66 left. Insufficient replacement preserved both snapshots. The attempted third portion showed ₹276 and retained ₹184 with ₹15.99 left.

Headless Chrome used temporary workspace profiles, a synthetic account, in-memory SQLite and a stub for ordinary model output. In the final run, browse added two portions, refresh preserved them, the rejected increase kept the cart valid, and saving and restoring used a fresh budget. The ₹184 personal order, ₹2,116 personal order and ₹343 host group order each opened one receipt. First high-value consent did not open it. Reduced motion showed zero animations or confetti. Tracking, refresh and viewing a transcript did not replay placement. The run also deleted a transcript and saved a delivery edit without a budget claim. Document widths matched 1440×920, 390×844 and 320×720 emulations. Local screenshots are under ignored data/. An earlier harness shutdown callback failed after assertions and was fixed before rerunning.

No physical device, screen reader, microphone, real location, full M6 evaluation, deployment or push was used for this phase. No demo-account data was used.

### Phase 8F manual-review follow-up

The user reported a first-attempt Gemini failure and requested the title, formatting and recovery changes. Codex implemented and tested the follow-up from b5f871f. The available local test logs contained no incident status. The earlier generic error covered multiple exception types, so the original cause remains unknown.

A fresh Bengaluru vegetarian evaluator in memory completed the reported live snack search on the first attempt. The paced Gemini and MCP trace showed a ₹199.99 maximum, peanut exclusion and three restaurants. The reply used “no listed peanut allergen”. Cart items and orders both remained at zero.

A separate headless Chrome run with a synthetic browser account injected HTTP 429, followed by a manually repeated search in the same chat with HTTP 503 and successful automatic recovery. Two submissions produced four stored messages, a ₹199.99 active budget and zero orders. The first browser check exposed an unnecessary ID caused by duplicate names among undisplayed results. The corrected run checked the formatted live list at 1440×920, then the title and read-only archive after refresh at 390×844. The sanitized quota outcome remained visible. Screenshots are in ignored data/review-live.png, data/review-titles.png and data/review-archive.png.

The TypeScript build passed and 115 tests passed with zero skips, including the previous 110. Five new tests cover title compatibility, archived budget rejection, safe model retry without tool replay, same-chat recovery and cancellation or partial streams. The existing renderer test also covers duplicate names and peanut wording. No full M6 rerun, physical device check, push or deployment.

## Phase 9 · 27 December 2026 IST

The user specified the release freeze, evaluation scope, safety limits and review gate. Codex inspected the supplied requirements and existing harness, ran the evaluation and isolated checks, prepared supplemental evidence, and wrote the documentation. The existing application and harness are unchanged. The five simulated affirmative replies came from the evaluator. No human approval of actual purchases or manual grading of the 40 replies is implied.

Starting from clean d531297, a separate local clone installed the locked dependencies offline and used the checksum-verified supplied archive. Both seed runs matched. TypeScript built and all 115 tests passed with zero skips. The compiled-app MCP probe tested strict token issuance, eight schemas, owner isolation, a second approval over ₹2,000, replay and cancellation. Its one cancelled simulated purchase is separate from the official results.

The [new live report](eval-results/release-2026-12-27/README.md) records 38/40, five confirmed placements, zero unauthorized placements and zero committed violations. Source, dataset, model, meter and latency details are in that folder. The single HTTP 503 recovered during case 1. Usage was available on 54 of 55 requests. USD 0.0500524 is the harness estimate for those 54 requests only. No bill was inspected. The local independent review found no catalog-count or cart/consent discrepancies. No official G1–G3 definitions were found in the supplied requirements. No public deployment, push, external judging or submission was performed.
