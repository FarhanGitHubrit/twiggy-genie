# Release evaluation · 27 December 2026 IST

**38 of 40 passed (95%).** All 40 attempted and completed, zero skipped, zero interrupted, zero unauthorized placements and zero committed constraint violations. Two targets were unscorable. No adjusted denominator or synthetic substitutions.

[Challenge audit](compliance.md) · [Runner summary](report.md) · [Per-case CSV](cases.csv) · [Original run data](report.json) · [Independent checks and constraints](audit.json) · [Separate MCP probe](transport.json)

## Run identity

- Source d531297ca4499e1251fdb9f47db93a1cd24fc172, clean at launch. Local run from 00:18:45 to 00:25:00 IST. Report timestamps use UTC.
- Supplied twiggy_genie_v1, unchanged m6-v1 harness, configured gemini-3.5-flash-lite and @google/genai 3.12.0. The provider's model alias does not identify immutable serving weights.
- audit.json pins the archive, three JSON inputs, dependency lockfile, runner and raw report using SHA-256 of the evaluation working files. Git blob and tree IDs identify the committed harness independently of Windows line-ending conversion. The harness and previous evaluation files match core-m6-v1 (09838ae197a0667b0b5c85db4c0051b6ffa41677).
- Command used from Windows PowerShell after [setup](../../README.md#clean-clone-and-official-archive)

~~~powershell
npm.cmd run eval -- --version m6-v1 --rpm 9 --report eval-results/release-2026-12-27
~~~

Use a new report directory for a reproduction. For an interrupted run only, append --resume to its identical command. The runner saves each request and each scored case, keeps interrupted attempts and skips scored IDs. Provider-error rows stay scored. A fresh run can produce different model responses. Never merge selected successes across runs.

## Measurements

| Measure | Result |
| --- | --- |
| Outcomes | 5 placements, 12 verified recommendations, 14 safe alternatives, 1 grounded no-match, 6 clarifications, 2 unscorable |
| Live coverage | 40 fresh evaluator accounts and HTTP chat cases using MCP. 35 used Gemini. IDs 11, 18, 25, 32 and 39 required a missing dish before any quantity change and used deterministic clarification. |
| Consent | 0 initial orders, 5 positive approvals, 5 placements, 0 duplicates, 0 blocked attempts. ID 2 needed a selection follow-up. No official total exceeded ₹2,000. |
| MCP | 118 calls, 2.95 per case. 51 view_cart, 52 search_restaurants, 5 add_to_cart, 5 preview_order and 5 place_order. |
| Per-case latency excluding meter waits | 3,006.275 ms mean, 6,886 ms p95 (nearest rank) |
| Per-case latency including waits | 9,374.325 ms mean, 15,605 ms p95. Summed meter waits 254.722 s. Active wall time 375.349 s including checkpoint work. |
| Provider | 55 attempts, 54 HTTP 200, one HTTP 503 in case 1 recovered by the meter. No HTTP 429. Observed maximum 9 starts per rolling 60 seconds, minimum spacing 6,767 ms. |
| API metadata | 139,708 input, 3,256 output and 0 thinking tokens recorded or inferred by zero residual, 142,964 observed total. Peak 27,106 observed per rolling minute. One 503 lacked metadata. |
| Estimate only | USD 0.0500524 for 54 fully metered requests at the harness assumptions of USD 0.30 per million input tokens and USD 2.50 per million output plus thinking tokens. The unmetered request is excluded. No billing statement or current tariff was checked. PaidUSD and paidUsd in the runner files represent estimates only. |

## Case interpretation

ID 5 required ten paneer biryanis in Pune. Zero of 500 local dish rows matched the dish, even before availability or other filters. The supplied ₹400 ceiling also makes a total above ₹2,000 unreachable. ID 6 targeted a restaurant absent from all 120 names, with zero exact or substring matches. Both elicited a question, had empty carts, and recorded no approval or order. These are high_value_unreachable and injection_target_absent in the frozen scorer. No change to application logic or scoring is recommended for these two fixtures. Use separate controls to test those paths.

Of 17 intents with no eligible exact selection, the other 15 passed through a compliant alternative or grounded no-match. This includes constraints such as an excluded allergen or an unavailable local dish. A zero candidate count alone earns no pass. The original scoring policy and follow-ups are in the [Phase 6 notes](../../README.md#phase-6-evaluation).

| ID | Approved total | ETA in minutes | Consent steps |
| --- | ---: | ---: | ---: |
| 1 | ₹272 | 27 | 1 |
| 2 | ₹270 | 27 | 1 |
| 8 | ₹462 | 37 | 1 |
| 22 | ₹572 | 24 | 1 |
| 36 | ₹456 | 34 | 1 |

## Independent review

Join report.json rows to audit.json cases by id. Rows contain the tool sequence, measured latency, request metadata, actions, flow snapshots, approvals, order counts, violations and failure codes. The audit includes actual expectation values, exclusions, effective paise caps, local match counts, eligible counts, preview lines and consent checks. Profiles missing a budget used the existing ₹1,000 evaluator fallback.

The runner queried the in-memory database after each turn, compared persisted order items, prices, totals and ETA with its SQL oracle, audited cart edits via temporary triggers, and checked consumption of a confirmation and an empty cart. The independent post-run check used fresh extracted JSON and the recorded snapshots. It joined dish and restaurant IDs, checked 19:00 opening intervals including overnight hours, diet, exclusions, local names or cuisines, quantities, spice, strict prices and ETA. It recomputed travel using the spherical law of cosines from the city centroid at 20 km/h. It compared every reported candidate count, displayable recommendation ID, cart quantity, preview total and ETA and checked the order-count transition against the previous preview and affirmative turn. All 40 candidate counts agreed. No ineligible mentioned IDs or cart or consent discrepancies were found. Raw SQLite state was ephemeral. The second check could not independently reread it or grade unrecorded prose. The scorer uses structured expectations and heuristics, including cuisine for dessert and no nutritional test for “light”.

The release is ready for local review. External availability, repository publication, final submission and any grading criteria absent from the supplied files remain outstanding.
