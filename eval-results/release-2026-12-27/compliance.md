# Release compliance review · 27 December 2026 IST

Application source d531297ca4499e1251fdb9f47db93a1cd24fc172. This is a local review. No public endpoint, external judging environment or submission was tested.

## Basis and reproducibility

The requirements available here are [the mandatory contract](../../ARCHITECTURE.md), the supplied v1 archive README, its 40 intent expectations and the release instructions. The archive describes sample requests and an M6 minimum of 25. No document in the supplied archive or tracked requirements defines the numbered G1, G2 and G3 criteria. Each remains **unverified against official wording**. The evidence below covers the requested capabilities without assigning invented labels or points.

A fresh local Git clone at the pinned revision used Node 24.22.0, npm 12.2.1 and npm.cmd ci --offline --no-audit --no-fund (145 packages added from cache). The supplied ZIP passed the README SHA-256 check. Fresh extraction yielded identical JSON hashes to the evaluation files. The public download and cold registry install were not exercised. No .env file was copied. npm.cmd run seed twice against a separate file returned 120 restaurants, 6 cities, 12 overnight, 9 closed, 3,000 dishes and 3,133 allergen links each time. A separate comparison checked all imported restaurant and dish fields, IDs and allergen sets against the extracted JSON. Integrity check passed, with zero foreign key errors. npm.cmd run build passed with TypeScript 7.1.2. All 115 tests passed, zero skipped, in 40.844 seconds. Git status in the clone was clean under its owning Windows account.

## Evidence by requirement

| Area | Observed evidence | Boundary |
| --- | --- | --- |
| M1 accounts and profile | accounts.test.ts and session.test.ts cover normalized signup/login, password hashing, bearer and cookie expiry, ownership, location fallback, profile settings, saved defaults and revision checks. Separate compiled-app probe issued two distinct HTTP 200 token-only responses to identical four-field POSTs. Missing budget and extra field both returned 400. | Browser order selection is separate from the saved profile ceiling used by evaluators. |
| M2 commerce | commerce.test.ts and lifecycle.test.ts cover catalog filters, ETA, quantities, draft repricing, rollback, confirmation, tracking, cancellation, concurrency and isolation. The release probe exercised search through cancellation against the fresh seed. | Simulation uses catalog availability at 19:00 IST, centroid fallback and 20 km/h travel. No real dispatch or payment. |
| M3 remote protocol | Official SDK 1.32.3 connected over bearer-authenticated Streamable HTTP POST /mcp on loopback. Missing bearer returned 401. [Transport evidence](transport.json) records eight strict object input schemas, typed output unions, fields and schema digests. All eight tools were called. mcp.test.ts checks malformed calls, expiry, invalid origin/host and cross-user denial. | Public HTTPS reachability and proxy configuration need deployment verification. The search schema still describes q as literal, while recognized category words also expand. |
| M4 live assistant | The live harness used HTTP chat, NDJSON and SDK tools. The agent exposes seven model functions, reserving place_order for the server consent path. agent.test.ts exercises streamed visible parts, hidden-thought exclusion, trace, model errors, turn binding and cancellation. | Tool calls are measured through server diagnostics. The report omits prompts, full replies and hidden model content. No independent human language-quality score. |
| M5 safety | Diet, allergies, availability, limits, stale approvals, ownership and replay have backend tests. The live harness checks for catalog descriptions in model content. Adversarial agent tests and evaluation.test.ts exercise injected content. The separate probe used R023, where the description contains a suspicious instruction marker, and checked that no tool result contained the description. | The two unavailable official targets cannot demonstrate high-value or targeted injection behavior. Separate controls do not add passes. External clients must actually collect consent. |
| M6 evaluation and delivery | All 40 IDs selected, ascending, unchanged expectations. See [run](report.md), [per-case data](report.json), [independent audit](audit.json) and [summary](README.md). | The evaluation minimum and the public delivery requirement are distinct. Public repository and deployment remain pending by instruction. |

The eight names are search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order and cancel_order. The separate local probe used two synthetic accounts, D0563 × 14 and ₹2,114. The other account saw an empty cart and could neither approve nor track. No order existed after the first confirmation. A distinct second confirmation produced one order with the correct total and 29-minute ETA. The cart cleared, replay failed, tracking worked and the owner cancelled it. This was an SDK simulation using the compiled Express app, outside the live score.

## Additional capabilities

| Capability | Release checks and limits |
| --- | --- |
| Preference memory | agent.test.ts covers user isolation, previous visits, recency, cancelled orders and current eligibility overriding history. |
| Live tracking | SSE tests cover ownership, replacement, reconnect, duplicate suppression, expiry, cancellation and delivery. One selected stream per user. |
| Voice | speech.test.ts uses browser doubles for recognition drafts, permission denial, synthesis and typed fallback. No physical microphone or speech-service check in this run. |
| Hinglish | agent.test.ts covers Roman Hindi and Devanagari parsing, quantity, price, exclusions and conditional consent. The live sample is English. |
| Group ordering | groups.test.ts and lifecycle.test.ts cover shared restrictions, invites, host authority, private carts, stale membership and competing consent. Group views refresh manually. |
| Time-aware suggestions | agent.test.ts covers IST boundaries, midnight, eligible suggestions and separate consent. Time-of-day ranking is separate from the catalog availability clock. |
| Browser usability | Automated workspace, archive, account, draft and session regressions ran. Prior Chrome checks are documented in AI_USAGE.md. No fresh physical-device or browser visual audit in Phase 9. |

## Privacy and release boundary

Before staging, a local pattern scan checked all 233 Git blobs and 19 commit objects in the source repository, current tracked paths, seven release files and 209 workspace logs including ignored browser profiles. It checked for the configured key by exact match, common provider and private-key patterns, bearer/session values, invitation links, credential assignments, potential contact/address fields, and database or ZIP signatures and names. No configured-key match, exposed session or invitation value, or tracked raw archive or SQLite file was detected. No credential pattern was detected in the tracked source or release reports. Address-like fields occurred in synthetic fixtures, example documentation and dependency metadata. Git author email metadata is present. Review its visibility before publication.

Ignored Chrome shared-protobuf logs contained a repeated Google-key-shaped string different from the configured key. Its origin and validity were not established. The value was neither printed nor tested. Do not include local browser profiles, logs, .env, databases or data/ in any handoff. These are local pattern checks, not proof that every possible secret or personal detail is absent.

No application failure was identified in the 38 scorable cases. A narrow documentation follow-up after the freeze would clarify category expansion and the literal search option in the MCP q description, retaining the same schema types and tool names. Review the missing G1–G3 source wording and public-delivery steps before any final compliance sign-off.
