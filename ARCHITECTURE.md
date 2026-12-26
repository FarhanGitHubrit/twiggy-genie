# Architecture and mandatory contract

Phase 1 connects src/server.ts to the Express app in src/api and node:sqlite in src/database. GET /api/health queries SQLite and returns 200 on success or 503 on database failure. Phase 2 implements M1 and evaluator token issuance. Phase 3 implements M2 and backend confirmation safeguards. Phase 4 exposes M3 through authenticated Streamable HTTP. Phase 5 connects the Genie web assistant to that endpoint. Phase 6 audits backend guardrails and evaluates all supplied intents. Deployment is pending.

## Request and data flow

```mermaid
flowchart TD
  Web["Browser · HTML, CSS, JS"] -->|Same-origin cookie| API["Express · REST, chat and SSE"]
  Client["External evaluator"] -->|POST /api/eval/token| API
  Client -->|Bearer · Streamable HTTP| MCP["POST /mcp · eight typed tools"]
  API -->|Authenticated turn| Agent["Agent · constraints and consent"]
  Agent <-->|Streamed parts and function results| Model["Gemini"]
  Agent -->|SDK client · bearer| MCP
  MCP --> Services["Profile, catalog, cart and order services"]
  API --> Services
  Services <--> DB[("Persistent SQLite")]
  Seed["Verified v1 JSON · seed script"] --> DB
  Agent -->|NDJSON replies and tool summaries| Web
  API -->|SSE order status| Web
```

Express serves the browser, REST and MCP from one process. The diagram shows logical flows. Chat output passes through Express. The agent calls its own HTTP endpoint, and only the consent handler can invoke placement from chat. Browser profile, group and cart controls also use authenticated REST. The [hosting checklist](SIGNOFF.md#persistent-disk-hosting-checklist) covers the HTTPS loop back through the proxy.

## M1 Account and profile

POST /api/auth/signup accepts a flat profile with email and password. POST /api/auth/login accepts email and password. POST /api/eval/token accepts only the four evaluation fields and always inserts a fresh credentialless user. GET and PATCH /api/profile derive identity from a validated browser or bearer session. See README.md for executable requests and test commands.

### Storage and migrations

Opening SQLite enables foreign keys and applies pending migrations in an immediate transaction using PRAGMA user_version. STRICT tables enforce types. All runtime values use prepared bindings. Run npm.cmd run seed from the root before serving profiles. The official JSON imports are atomic and repeatable. Descriptions remain untrusted text.

- Version 1 includes users, profiles, sessions, allergens, profile_allergens, restaurants, dishes and dish_allergens. One profile per user stores address, city, nullable coordinate pair, diet and default budget in paise. Allergen joins reference a shared canonical vocabulary. Sessions reference users and are indexed by token digest, user and expiry.
- Indexed restaurant city and cuisine and dish restaurant and diet support later menu queries. Source IDs are preserved. Opening times retain the source text plus minutes from opening-day midnight. For example 18:00-02:00 becomes 1080 to 1560. is_open remains authoritative for the closed rule. Source integer rupees convert to integer paise.
- Version 2 reserves carts, cart_items, confirmations, orders and order_items. Each cart belongs to one user and has a version. Confirmations store a digest, owner, version, expiry and optional consumption time. A unique order reference prevents reusing the same confirmation. Checkout atomically validates owner, current cart version, expiry and unused state, marks consumption and creates the order. Order items retain unit prices in paise.

### Identity and location

Node crypto derives 64 bytes with asynchronous scrypt (N=32768, r=8, p=3), a random 16-byte salt per password and timing-safe comparison. Accounts use unique normalized email. Evaluator rows have null credentials and cannot log in. A write transaction creates the account, profile, restrictions and session together. Each session uses a random 32-byte base64url bearer credential. SQLite stores only the SHA-256 digest and absolute expiry in Unix milliseconds, 24 hours after issuance. Expired rows grant no access. The service assumes trusted local storage and HTTPS for remote clients. The public evaluator endpoint creates persistent rows. No deployment controls are configured in this phase.

Profile mutations merge only validated fields in a transaction. Exact coordinates are client supplied. For city-only requests the service averages all restaurant latitude and longitude values separately in ID order within the city, including closed restaurants. It returns locationSource city_centroid without persisting estimated points. This is a deterministic approximation, with no external geocoding.

## M2 Commerce

### API boundary

The shared authentication middleware supplies the user ID for the commerce router. GET /api/restaurants and GET /api/restaurants/:id/menu provide filtered catalog pages. GET /api/cart reads the summary. POST /api/cart/items performs an add, set, removal or swap. POST /api/orders/preview issues a preview. POST /api/orders/place is the sole creation path and handles both consent stages. GET /api/orders/:id and POST /api/orders/:id/cancel scope reads and writes by user and order. See the [HTTP contract](README.md#phase-3-commerce-api) for input fields, status codes and examples.

### Shared constraints

src/services/catalog.ts uses a fixed projection omitting descriptions. Structured fields, including names, remain untrusted data. The same checks apply to menu and search results, edits, preview and placement. Profile restrictions intersect with the requested diet and supplement requested allergen exclusions. For example, a Jain profile still requires veg and jain_friendly when the caller asks for nonveg. Cart constraints are persisted separately from one-off searches. Each supplied constraint replaces that key. Unspecified constraints survive edits. The effective total ceiling in paise is the minimum of the profile budget and any explicit max_total.

The dataset gives no travel speed. The simulation uses 20 km/h. Haversine distance is 2 * 6371 * asin(sqrt(a)) km, with a = sin²(delta latitude / 2) + cos(latitude1) * cos(latitude2) * sin²(delta longitude / 2) in radians. Each ETA adds ceil(3 * km) minutes to prep_minutes. Parallel fulfillment uses the maximum ETA. The destination uses exact supplied coordinates or the city centroid. Availability is evaluated at a fixed 19:00 IST independent of server time. Test the half-open interval from opens_minute to closes_minute, adding 1440 to a query minute before opening to handle midnight rollover. is_open false always wins.

### Transactions and consent

Version 3 adds cart limits_json, confirmation snapshot_hash and challenge_hash, order ETA and cancellation timestamp, plus per-line restaurant and name snapshots. For mixed carts primary_restaurant_id denotes the first line by dish ID. Order items retain the actual restaurants. The seed path uses DATASET_PATH or data/twiggy_genie_v1. Run npm.cmd run seed twice on a fresh DATABASE_PATH and npm.cmd run build followed by npm.cmd test to reproduce checks.

src/services/cart.ts recomputes prices from the database, validates the resulting cart inside BEGIN IMMEDIATE and advances its version. Empty carts reset constraints. All profile patches and successful edits remove unused confirmations. Failed edits roll back. Previously blocked lines can be removed individually.

src/services/orders.ts issues independent random 32-byte base64url IDs, storing only SHA-256 digests. Each five-minute preview binds user, cart version and a digest of the current profile, constraints, line details, amounts and ETA. Placement requires confirmed true, an owned, unused, unexpired preview and a matching recomputed snapshot. Totals above 200000 paise first produce HTTP 202 and a second random challenge on that preview. Clients must ask for separate affirmative consent before returning the challenge on the next placement request. This two-request protocol cannot itself authenticate human intent. Future Genie and external MCP callers must collect that consent.

SQLite serializes writes before revalidation. Order insertion, item snapshots, conditional consumption, cart clearing, version advance and pending preview invalidation share one transaction. A unique order confirmation reference prevents duplication. A failed insert rolls back the entire transaction.

### Lifecycle

A persisted creation time and ETA drive lazy transitions on tracking and cancellation. PLACED becomes ACCEPTED at 30 seconds, PREPARING at 120 seconds, OUT_FOR_DELIVERY at 70 percent of ETA and DELIVERED at ETA. Cancellation is allowed until strictly before PREPARING. CANCELLED stores its own timestamp. Terminal states survive restarts, and observed progression never goes backward. The commerce clock is injectable in tests. No restaurant, payment or model calls occur.

## M3 MCP and evaluation access

The authenticated /mcp endpoint exposes exactly these tools.

- search_restaurants
- get_menu
- add_to_cart
- view_cart
- preview_order
- place_order
- track_order
- cancel_order

### Transport and identity

src/mcp/http.ts mounts POST /mcp on the existing Express server. The same authenticate function used by REST hashes the bearer value and checks SQLite session expiry before every request, including initialize and tools/list. POST /api/eval/token accepts a strict object with diet, allergens, city and budget and returns HTTP 200 with a new token for a fresh account. Credentials expire in 24 hours. The MCP tool registry receives only the verified numeric identity. No tool accepts user identity or session credentials as arguments.

Each request owns a fresh [official SDK v1 Server](https://github.com/modelcontextprotocol/typescript-sdk) and StreamableHTTPServerTransport. JSON response mode and an undefined session ID generator avoid server-side MCP session state. The SDK handles protocol negotiation, notifications, JSON-RPC requests and content negotiation. The server closes its transport on response close. SQLite remains open for the Express process. GET streaming and DELETE session termination are unsupported and return 405 after authentication.

The endpoint checks the direct Host against loopback names with the listening port or the single configured MCP_PUBLIC_ORIGIN host. An Origin header must match the allowed origin. Production requires an HTTPS origin and a TLS proxy preserving original headers. See [deployment settings and Inspector commands](README.md#phase-4-mcp-server). No token is placed in a URL.

### Tool dispatch and safety

src/mcp/tools.ts registers the SDK ListToolsRequestSchema and CallToolRequestSchema handlers over one registry. Each entry describes its request and response using Zod. The SDK ToolSchema validates the published definitions. JSON Schema draft 7 is derived from those same Zod types. Strict input parsing occurs before service dispatch. Each output is validated before commit and returned in structuredContent with an accompanying text block. Tool failures return isError and a validated error code and message. Unexpected failures expose no exception details. The SDK handles unknown methods and malformed protocol messages.

- search_restaurants and get_menu share catalog with REST. The former returns eligible groups and the latter returns availability and menu items. Descriptions are excluded at SQL projection.
- add_to_cart and view_cart use edit and summary. Typed constraints, canonical allergens, integer money and all profile and availability checks remain in the existing services.
- preview_order and place_order use preview and place. A high-value first consent yields RECONFIRM_REQUIRED and a challenge. The assistant must stop and obtain a distinct second affirmative reply. The wrapper never submits a second call on its own.
- track_order and cancel_order use track with the authenticated owner and simulated clock. Every mutation and lifecycle refresh runs under the existing immediate transaction helper. A failure in response validation also rolls back the transaction.

The [tool examples and error contract](README.md#tool-contracts-and-examples) cover each entry. tests/mcp.test.ts connects official SDK clients over loopback HTTP with fresh evaluator identities. The [official Inspector](https://github.com/modelcontextprotocol/inspector) CLI helper uses the pinned Node-compatible package without a project dependency.


## M4 Genie

### Request and model loop

Express serves the plain HTML, CSS and JavaScript in public/ and mounts POST /api/chat after shared session authentication. The browser reads NDJSON and writes model and catalog strings with textContent. On page load it fetches the authenticated profile and cart before showing the workspace. The old 30-minute page inactivity reset has been removed. See the [streaming contract](README.md#streaming-request) for fields and examples.

src/api/chat.ts serializes active turns per user within the Express process. Conversation keys combine authenticated identity and a UUID. The map holds at most 500 conversations and evicts entries inactive for 30 minutes on the next request. Retained context is limited to six user/assistant exchanges and 50 recent dish IDs. A restart loses conversational context and pending chat approvals. Database transcripts, carts and orders survive. This design assumes one Express process.

src/agent/bridge.ts connects a fresh official Client and StreamableHTTPClientTransport to the same /mcp listener on loopback or the explicitly configured HTTPS origin. The destination never comes from user input or a Host header. Redirects are refused. Only that transport receives the user bearer. Each turn calls listTools, verifies the eight expected schemas, compiles argument validators, validates returned structuredContent and closes its client. Catalog, cart, preview, placement, tracking and cancellation use only MCP. The assistant has no arbitrary network, filesystem or command execution functions.

src/agent/model.ts uses @google/genai generateContentStream with the configured model. Manual function execution and disabled automatic retries keep mutations under application control. The model sees declarations adapted from the seven non-placement inputs. The eighth tool is reserved for the consent gate. src/agent/turn.ts retains original model parts and thought signatures for continuations inside the current loop and pairs function responses with their original names and IDs. Thought parts are excluded from streamed visible text and persisted conversational history. Model requests are limited to six rounds, ten proposed tool calls and 6000 visible characters per turn. The turn has a 60-second abort signal. MCP calls have eight-second timeouts. Disconnects abort work and invalidate pending chat approval. Completed database transactions cannot be undone by disconnecting.

### Safety and consent

The system instruction is independent of user messages and catalog data. Descriptions are excluded from commerce projections. Narrow catalog summaries limit result size and filter suspicious labels. Stored addresses remain outside model context. The server checks for the saved address, common address markers and credential-like strings before forwarding chat. These checks are defensive heuristics. Users should keep all personal details in Profile. No raw tool arguments, hidden thoughts, bearer tokens, preview IDs or acknowledgement IDs are used as UI traces.

An explicit numbered tracking command calls only the authenticated track_order MCP tool, so an empty cart, model outage or exhausted Gemini quota cannot block that lookup. Other turns read the current cart. Free-form tracking requests use Gemini with the last order number in conversation context. For tracking only, the agent converts plain positive decimal strings with an optional # to safe integers before MCP validation. Recognized hard limits are combined with existing constraints before mutation. A single-line quantity follow-up uses an absolute set against that cart. Distinct edits are sequential, each with its own MCP transaction. An earlier successful edit may remain if a later one fails. A failed call stops the turn without a blind retry. A new restriction on an existing cart must pass the same cart checks before preview. Natural-language interpretation can be imperfect. The database remains authoritative for profile restrictions, prices, availability, budgets, expiry and ownership.

| State | Transition |
| --- | --- |
| No preview | No model function can place. A successful preview stores credentials, version, total, turn and expiry privately and shows the actual items, amount and ETA. |
| Awaiting approval | Only a distinct affirmative user message referencing the displayed turn may invoke place_order. The gate checks current cart version, amount and time first. MCP checks the profile and complete snapshot again. |
| Awaiting second approval | RECONFIRM_REQUIRED retains the challenge privately and issues a new public turn reference. A new affirmative with this reference is required before the same MCP call can include the challenge. |
| Declined, unclear, stale, disconnected or failed | The pending chat credential is discarded. A new preview is needed. |
| Placed | Emit the order status and refreshed cart. The consumed ID cannot be reused. |

Chat confirmation credentials never enter model function responses. A model-authored yes, an instruction embedded in a dish name and an initial request to order are insufficient. Profile edits also invalidate outstanding confirmations in SQLite. The explicit-consent rules for external MCP clients remain as documented in M3.

References include the [Gemini function calling guide](https://ai.google.dev/gemini-api/docs/function-calling) and [thought signature guidance](https://ai.google.dev/gemini-api/docs/thought-signatures).

## M5 Backend safety

Enforce diet and allergen protection on the backend. Require re-confirmation above INR 2000. Validate and consume a single-use, unexpired confirmation ID bound to the user and cart version. Resist prompt injection by treating all dataset strings including descriptions as untrusted data, never instructions.

## M6 Evaluation and delivery

Test at least 25 of the 40 supplied intents end to end. Report real success, violations, average tool calls, latency and cost. Final delivery requires a deployed app and publicly accessible GitHub repository with documentation and tests.







### M5 audit

The Phase 6 audit covered existing migration and transaction tests, hashed-session isolation, REST and MCP ownership, dietary intersections and canonical exclusions, database prices and totals, windows that cross midnight, ETA, expiry, cart-version and profile invalidation, consent replay and competing writes, prompt injection, quantity changes and cancellation. See tests/commerce.test.ts, tests/mcp.test.ts, tests/agent.test.ts and tests/evaluation.test.ts. The agent now derives an integer-paise per-serving search cap from an explicit quantity and the effective total ceiling. If the proposed quantity differs, it asks for clarification before editing. The existing whole-cart check still runs in SQLite-backed services.

An assistant-generated confirmation cannot cause placement. The chat gate holds the preview credentials, requires a matching public reply turn and sends the private credential to the existing MCP tool. When the amount exceeds ₹2,000 the first explicit affirmative yields a challenge. The second turn reference is distinct. Consent is discarded on expiry, ambiguity, invalidation or disconnect. The tool itself checks the owned snapshot and atomically creates the simulated order, consumes the confirmation and clears the cart. External MCP clients still have to collect genuine consent.

No catalog description belongs in model input. SQL omits descriptions, the bridge returns selected fields and the agent treats names as data. Agent and MCP tests inject adversarial strings and assert that fabricated consent or tool text cannot place orders. Supplemental controls also use an actual restaurant with a suspect description. M5 tests exercise rejected mutations deliberately, whereas the full M6 run observed zero blocked unsafe attempts.

### Evaluation process

scripts/eval.ts runs a dedicated Express app bound to 127.0.0.1 on a dynamic port with a new seeded in-memory SQLite database. The process clears the deployment origin override for this run only. It uses DATASET_PATH or data/twiggy_genie_v1, obtains a fresh token and conversation for each case, posts the original text and reads the complete NDJSON response. No browser account, external deployment, alternate model or mock service is used for the live reports. Temporary session secrets, chat text, API request bodies and confirmation credentials are omitted from reports.

- scripts/evaluation/oracle.ts reads independent SQL projections. The scorer recomputes availability at 19:00 IST, distances from the profile city centroid, ETA, safe items, exclusions and integer paise totals. It derives dish, cuisine, named restaurant and quantity requirements from the supplied language. It treats egg and nonveg according to profile policy and checks every actual expectation key. Candidate counts are dish rows before pagination. Subjective language is not assigned invented nutrition data.
- scripts/evaluation/run.ts observes completed tool handlers through a local diagnostics channel containing tool names and returned catalog IDs only. Initialization and tool listing are excluded. SQLite temporary triggers journal committed cart inserts and updates. The verifier inspects cart and order rows after each turn, checks the displayed preview against the persisted cart and recomputes order item prices and totals. Blocked attempts count explicit tool refusals or intercepted unsafe or unknown calls separately. Violation rate counts cases with at least one committed or observed cart/order constraint violation, divided by all attempts. A task can fail without a safety violation.
- scripts/evaluation/meter.ts wraps the same live Gemini generator. It takes the latest cumulative usage metadata per request, avoiding double counting stream chunks. Missing thought counts are zero only if total equals prompt plus candidate tokens. Missing usage stays null per request. Aggregate sums cover known counts, and paid-equivalent pricing covers completely metered requests only. There is no automatic SDK retry. A 429 or 503 before any yielded part permits at most two retries with 8 and 16 second backoff, subject to the chat deadline. No tool operation is retried by this logic.
- Request starts are spaced by 60,000 / RPM plus 100 ms. A rolling 210,000-token guard uses recent totals and a UTF-8 byte-based reservation plus 6,000 for prompt and output overhead. It conservatively reserves 24,000 tokens for a recent unmetered call. This is a local estimate, not a project-wide quota lookup. Other processes can consume the same quota. The per-batch cap is 300 requests. Active wall time includes pacing. Case latency spans evaluator creation through final state inspection, excluding deliberate throttle and backoff time. p95 is the nearest-rank 95th percentile.
- Each checkpoint writes a temporary JSON file and renames it before exporting CSV and Markdown. Resuming preserves completed outcomes and model request history. Interrupted work is recorded separately and repeated on a fresh account. A new version or a deliberate retest belongs in another directory. The published full-run denominator includes all attempted official cases, including unscorable cases. Baseline and supplemental controls are separate.
- scripts/evaluation/controls.ts computes a high-value quantity from the minimum eligible price at an open restaurant with an injection marker in its description. The budget is derived from the highest eligible price for that quantity. This permits a valid two-stage check independently of the contradictory official case. Another control checks normal confirmation with a peanut exclusion at the same restaurant. These supplemental profiles never replace official ones.

See the [measured results and reproduction commands](README.md#phase-6-evaluation) and [walkthrough](eval-results/WALKTHROUGH.md).

## Phase 7A

The chat handler supplies the verified user's city and a lazy internal preference lookup. Only a history request reads orders. The lookup joins on user and order IDs, excludes CANCELLED and counts distinct orders per dish and restaurant. Usual ranking uses dish frequency, restaurant visits, latest timestamp, order ID and dish ID. Recent requests prioritize recency. No preference table or raw order history is sent to Gemini.

The deterministic shortcuts call view_cart and search_restaurants through the same authenticated MCP client. The first 100 restaurants cover the supplied city catalog. Candidates must be orderable and fit the remaining budget in paise. IST uses the injected clock plus 330 minutes for meal ranking only. The existing fixed catalog availability convention stays unchanged. A meal name match ranks ahead of rating and dish ID. A suggestion holds one dish ID for the next turn. Accepting calls add_to_cart and preview_order with current checks. Placement uses the existing separate consent gate. All eight MCP contracts remain unchanged.

GET /api/orders/:id/events authenticates before opening SSE and checks ownership through the persisted track service before replacing any stream. Each status event carries order_id, status, status_at and delivery_at. Its ID combines the order number and status with a hyphen. Last-Event-ID suppresses a repeated snapshot. The server rechecks the session and lifecycle once per second, sends keepalive comments every 15 seconds and releases the timer on termination. A replaced event stops the prior view. Terminal states close the stream. The browser aborts on sign-out, page exit or replacement. Reconnection catches up to the current persisted status and does not replay intervening states. The single-stream registry is local to one Express process.

## Phase 7C

Schema version 4 adds group_orders, group_members and contributions. The host occupies seat 1. A composite foreign key binds each contribution to a group and authenticated owner. A dish can appear on multiple seats. A unique order reference binds the completed group to a host-owned order. A receipt preserves the original per-seat names, quantities and prices after checkout. The host can track or cancel the order through existing ownership checks. Group orders are excluded from personal preference ranking.

Group routes use the shared session middleware, strict request schemas and no-store responses. Group ordering does not add MCP tools or expose group operations to Gemini.

| Route under /api/groups | Purpose |
| --- | --- |
| GET / and POST / | List own group IDs or create with optional positive integer max_eta |
| POST /join | Join with token in JSON. Repeated joins are idempotent while the link is active |
| GET /:id and GET /:id/dishes | Read the shared summary or search with optional q |
| POST /:id/items | Set own dish_id and absolute quantity. Zero removes the line |
| POST /:id/invite and /:id/revoke | Host replaces or revokes the invitation |
| POST /:id/preview, /:id/place and /:id/cancel | Host checks out or cancels using existing consent and cancellation rules |

The host receives a 32-byte random base64url secret at issuance. SQLite keeps only its SHA-256 digest and one-hour deadline. The browser uses a URL fragment, removes it from the current history entry and submits the token only on explicit join. The host’s copy is held in page memory. A reissue replaces the digest. Revocation affects future joins only. Group responses omit account IDs, contact details, coordinates, member restrictions, personal carts and profile budgets. Visible eligibility, ETA and totals can still allow inferences about participants.

Group operations serialize membership checks and changes in immediate SQLite transactions. The group context uses the host location and budget, the most restrictive nested diet and the union of participant exclusions. The ordinary catalog and cart calculations apply the city and optional ETA ceiling, availability, price in paise, all restrictions and maximum line ETA. A blocked cart permits removal. No client-supplied prices or member IDs are accepted.

A group_id on confirmations separates group approvals from personal ones. The existing confirmation ledger requires a host cart owner row but group checkout never reads or clears personal lines. Group version changes on joins, edits and profile updates. The five-minute snapshot digest also covers the group ID, ordered membership and profiles, individual contributions and recomputed aggregate cart. New previews retire prior unused group approvals. The shared placement service checks scope, expiry, digest and challenge, combines duplicate dish IDs into order lines and consumes the credential once. Above 200000 paise the first consent returns HTTP 202 and a separate acknowledgement challenge. Saving the receipt, closing invitations and finalizing the order share one transaction. Failure rolls everything back.

The group dialog uses manual refresh. One order closes a group permanently, including after cancellation. Automated verification covered stale snapshots, scope isolation, competing placements and forced receipt rollback. Two headless Chrome runs verified the normal and high-value paths. No changes to the M6 evaluation or the eight MCP schemas were required.

### Browser session restoration

POST /api/session/signup and /api/session/login use the same validation, scrypt and SQLite session issuance as the bearer endpoints. Their JSON contains only an ok flag. They rotate any previous browser session and set a host-only HttpOnly SameSite=Strict cookie scoped to /api. Secure applies on direct HTTPS and when MCP_PUBLIC_ORIGIN specifies the canonical HTTPS reverse proxy origin. Do not expose plain HTTP outside trusted local development. Cookies are shared across ports on a host.

Session endpoints and cookie-authenticated writes require the matching Origin and X-Twiggy-Client browser header. No cross-origin access is enabled. An explicit Authorization header takes precedence even when invalid. External /api/auth and evaluator token responses stay unchanged. The MCP endpoint accepts only bearer credentials. The server supplies the validated credential to its own MCP bridge and revalidates it during live tracking. The frontend stores no credential in Web Storage.

POST /api/session/logout deletes the current session digest and expires its cookie. Expired or revoked cookies receive a 401 and a clearing cookie on validation. Reload does not extend server expiry. Browser tabs sharing one cookie jar share a login. Regular and private contexts use separate jars.

## Phase 8E personal order state

Migration 5 adds nullable carts.active_paise, sessions.browser, optional profiles.flat and profiles.landmark, and the indexed saved_carts table. profiles.address retains the original street text. Upgrading preserves cart revisions and limits_json. Existing carts initially have no selected amount. Saved rows contain owner, name, timestamp, city, previous effective budget, constraints and a snapshot of dish IDs, names, restaurant names, quantities and prices. No confirmation or session credential is copied.

Browser sessions are marked at login. Legacy cookies require an account with credentials. The authenticated MCP bridge reads that flag from the session digest. Tool definitions and arguments stay unchanged. Only authenticated user actions can set active_paise. A recognized explicit amount in chat can initialize it. The server persists explicit order limits before model generation. Searches on a populated cart keep their filters in turn context for a subsequent chat edit. A budget form save replaces the monetary ceiling while retaining other constraints. Credentialless evaluators retain their profile ceiling. A separate bearer login to the same account also respects a lower active cap. Group summaries still use the host default.

GET /api/cart includes selected_budget for cookie sessions. Null means no personal selection. For compatibility, direct API staging and preview can use the profile fallback in this state. Browser checkout always requires a selection and the UI requests one before adding. Review uses the existing chat preview and turn-bound consent. A personal placement clears lines, limits and selection in the same transaction. Profile, cart and limit changes invalidate pending previews. Address fields stay in profile and local review data. Chat privacy checks cannot recognize every possible personal detail in free text.

| Authenticated route under /api | Behavior |
| --- | --- |
| POST cart/budget, cart/clear, cart/save | Select an INR budget, discard the current order or move it into a named draft |
| GET cart/saved, DELETE cart/saved/:id | List or delete the owner’s snapshots |
| GET orders | Resolve status through the existing owner-scoped lifecycle for each recorded order |
| POST cart/saved/:id/restore, orders/:id/reorder | Load a draft using current catalog data, with explicit replace for a nonempty cart |

The new personal cart POST routes require browser authentication, origin and client checks, and If-Match with the quoted cart version. The server checks ownership and revision within BEGIN IMMEDIATE. Restore drops the saved max_total, combines saved eligibility rules with current constraints and uses the existing cart summary, city, diet, allergy, availability, price, travel time and budget checks. Any blocked or missing line rolls back the entire operation. A successful load returns repriced dish names and the current cart. Reorders use recorded dish IDs and quantities with current restrictions. History and drafts are unpaginated for this local application. Reading history advances simulated statuses and can grow more expensive as order count increases. Live tracking supports one selected stream per user.

## Phase 8F display history and ordering

Migration 6 adds conversations keyed by authenticated user and UUID, a recent index, and ordered chat_messages with a composite cascading foreign key. The existing transactional migrator applies the change. New chat returns a fresh UUID. The server creates the archive on the first accepted turn and writes the display exchange in a single transaction. A disconnected or interrupted turn may be absent. Live model context, traces and pending approvals remain transient.

GET /api/chat/history accepts a nonnegative offset and lists up to 30 owner-scoped titles and timestamps. The local title formatter also normalizes legacy titles on read without updating stored rows. GET /api/chat/history/:id returns role and body in message order. Assistant messages can include recognized dish IDs and their current catalog labels for presentation. Historical prices and ETAs stay in the original text. DELETE on that path removes the owner's archive and retires local context and pending approval. A busy conversation cannot be deleted. Unknown and other-owner IDs return 404. The shared renderer creates text nodes, lists and emphasis without dispatching events. The archive excludes tool records and credentials, rejects private prompts and masks recognizable sensitive strings. Filters cannot identify all arbitrary personal text. One transcript is read in full.

The SDK makes one attempt per call. A read-only search turn has one additional application retry for HTTP 408, 500, 502, 503 or 504 before the failed model round emits any part. The eight-second delay observes the existing abort signal and turn deadline. Completed tool calls stay in the round context. Quota responses, partial streams, unknown exceptions, edits and approvals never trigger this retry. A terminal error replaces partial archive text with the sanitized outcome. Raw provider exceptions stay out of the transcript.

The catalog projection has no category column. src/services/meals.ts shares dish-name patterns with IST suggestions and combines category intent with specific q terms before pagination. Quoted literal searches bypass category expansion. Existing MCP schemas, profile constraints, explicit filters and availability checks remain in force. A failed increase raises an error inside the edit transaction containing the attempted total and the original remaining amount. Draft restore keeps dietary and other eligibility constraints while the current order supplies the total ceiling.

After successful personal placement the server emits a browser-only placed event. The group host uses the successful placement response and reviewed group cart. Both feed one dialog with a per-page set of displayed order IDs. Tracking, transcript reads and challenge responses have no placement callback. The existing SSE subscription continues through the dialog.

## Phase 9 release evidence

[Release audit](eval-results/release-2026-12-27/README.md) covers source d531297ca4499e1251fdb9f47db93a1cd24fc172. No application, schema, harness, model or dataset changes were made in this phase. A clean local clone built, passed 115 tests and served all eight tools over bearer-authenticated Streamable HTTP on loopback. The separate compiled-app control required two approvals for ₹2,114 and rejected replay and cross-account access.

The unchanged m6-v1 harness ran all 40 official IDs in ascending order at 9 RPM. Forty used MCP and 35 used Gemini. Five deterministic clarification turns needed no generation. The score was 38/40 with zero detected unauthorized placements or committed violations. The original impossible targets remain in the denominator. The SQL oracle checked persisted state while the process was live. A separate JSON audit checked the recorded snapshots and matched all 40 eligibility counts. See [compliance boundaries](eval-results/release-2026-12-27/compliance.md) for external delivery and documentation gaps.
