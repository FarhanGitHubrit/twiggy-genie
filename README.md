# Twiggy Genie

## Live demo

- Website: https://twiggy-genie-production-c9a22b09.up.railway.app
- MCP endpoint: https://twiggy-genie-production-c9a22b09.up.railway.app/mcp
- Health: https://twiggy-genie-production-c9a22b09.up.railway.app/api/health

Create a fresh synthetic account to try the demo. All orders are simulated. External evaluators can issue an isolated bearer token through POST /api/eval/token as documented below.

Hosted verification (27 December 2026): HTTP 200 website and health, unauthenticated MCP rejected, fresh evaluator token issued, all eight authenticated tools discovered, catalog search succeeded, live Gemini returned eligible dishes, explicit order confirmation placed a simulated INR 184 order, and SSE tracking reached ACCEPTED. The release evaluation remains 38/40 (95%) with 115/115 automated tests passing and zero committed constraint violations.

Hosting: Railway Free, Node.js 24, persistent SQLite volume, HTTPS. Idle services may need a short cold start and availability depends on free-tier limits. The historical local-review evidence below is preserved.


Twiggy Genie is a Node.js 24 ordering assistant with authenticated REST profiles, SQLite, an eight-tool MCP server and a browser chat interface. All orders are simulations. See [ARCHITECTURE.md](ARCHITECTURE.md) for the mandatory contract.

[Current browser workflow](#phase-8f-personal-orders-and-conversations) · [Release results](eval-results/release-2026-12-27/README.md) · [Compliance audit](eval-results/release-2026-12-27/compliance.md) · [Historical M6 report](eval-results/full/report.md) · [Walkthrough](eval-results/WALKTHROUGH.md)

## Phase 9 local release review

**[Current compliance sign-off and hosting checklist](SIGNOFF.md)** · [Architecture diagram](ARCHITECTURE.md#request-and-data-flow) · [Human and AI contributions](AI_USAGE.md#contribution-and-review)

The sign-off addendum reconciles the official good-to-have wording supplied after the [original audit](eval-results/release-2026-12-27/compliance.md). The original audit remains a record of what was available at evaluation time.

The fresh 27 December 2026 IST run at d531297 scored **38/40 (95%)** with all 40 completed. IDs 5 and 6 were unscorable and remain in the denominator. Five orders received consent. No unauthorized placement or committed constraint violation was detected. The clean clone built and passed all 115 tests. The original core-m6-v1 evidence is separate.

The measured mean was 2.95 MCP calls and 3.006 seconds per intent excluding pacing, with p95 of 6.886 seconds. The run recorded 142,964 tokens across 54 metered requests and recovered from one unmetered HTTP 503. The harness estimates USD 0.0500524 for metered requests only. Actual billing is unknown.

After the clean-clone steps below, use the ignored local .env for the configured Gemini key and model. The evaluation starts its own loopback app and in-memory database. No separate running server is required. For a new full run use an unused directory and the same model and dataset.

~~~powershell
npm.cmd run eval -- --version m6-v1 --rpm 9 --report eval-results/release-reproduction
~~~

### Current feature checklist

| Requirement | Local status and evidence |
| --- | --- |
| M1–M3 | Accounts, profiles, commerce, evaluator tokens and exactly eight typed, authenticated Streamable HTTP MCP tools passed automated and local protocol checks. |
| M4–M5 | Live Gemini chat, diet and allergen checks, consent, repeat confirmation above ₹2,000 and injection controls tested. The high-value and injection controls were separate from the official score. |
| M6 | All 40 supplied cases completed. Public hosting, repository publication and submission remain pending. |
| G1 | Streaming replies with a readable tool-call trace. Expand **Order activity** in a live conversation. |
| G2 | Preference memory from past orders. **My usual** checks eligible previous purchases against current restrictions. |
| G3 | Live order tracking pushed into the chat via SSE. The timeline also shows the selected order. |
| Bonus | Voice input and playback, Hinglish, group ordering by shared link and time-of-day suggestions in IST. Weather is not implemented. |

## Windows PowerShell

Use Node.js 24 in the project root. Run npm.cmd ci on a fresh checkout. After extracting the supplied archive under data/, run npm.cmd run seed before the first server start. Run npm.cmd run dev for watch mode, npm.cmd test for tests, and npm.cmd run build followed by npm.cmd start for compiled output. Check with Invoke-RestMethod http://localhost:3000/api/health.

The default port is 3000 and the local SQLite file is ./twiggy.sqlite. Optional overrides belong in .env using .env.example as a template. To test Gemini, configure GEMINI_API_KEY and GEMINI_MODEL locally and run npm.cmd run check:gemini. This sends one generation request when configured. Without a key it reports SKIPPED.

### Clean clone and official archive

From the project root on Windows with Node.js 24, use the following commands on a fresh checkout. The [official ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) URL comes from the supplied archive's Windows download metadata. Skip download and extraction when the JSON files are already present. The checksum is from the locally supplied ZIP.

```powershell
npm.cmd ci
New-Item -ItemType Directory -Path data -Force | Out-Null
$zip = 'data/1797832421911-twiggy_genie_v1.zip'
if (!(Test-Path $zip)) {
  Invoke-WebRequest -Uri 'https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip' -OutFile $zip
}
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne 'C05D33D4D9099778D618B759B38C6C995690047E83B50CB12BA56AD35CE5C68F') {
  throw 'Archive does not match the supplied v1 ZIP'
}
Expand-Archive -LiteralPath $zip -DestinationPath data
if (!(Test-Path .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
# For live chat, configure GEMINI_API_KEY and GEMINI_MODEL privately before startup.
npm.cmd run seed
npm.cmd run build
npm.cmd test
npm.cmd start
```

DATASET_PATH points to the directory containing restaurants.json and dishes.json. It defaults to ./data/twiggy_genie_v1. Set it in PowerShell for both tests and seeding, or in .env for the seed script. To verify idempotency in a separate PowerShell session, set $env:DATABASE_PATH to a fresh local .sqlite path and run npm.cmd run seed twice. Both runs should report 120 restaurants, 3000 dishes, 3133 allergen links and 6 cities. Keep data/, .env and SQLite files local.

The tracked template contains six empty assignments. Leave PORT, DATABASE_PATH, DATASET_PATH and MCP_PUBLIC_ORIGIN blank for local defaults. Live Gemini uses GEMINI_MODEL=gemini-3.5-flash-lite and a private GEMINI_API_KEY. Build, seed and automated tests need no API key. The release clone used the supplied ZIP with the checksum above and cached npm packages. Download availability was not tested.

### Try a synthetic account

1. Open [the local app](http://localhost:3000), choose **Create an account** and use a unique example email such as `demo-01@example.org`. Generate a private, unique password of at least eight characters. Leave the optional address empty and use city-only delivery.
2. Choose Bengaluru, Vegetarian, peanut as the allergen and ₹600 as the profile default. Each new personal order still requires a separate budget.
3. Choose ₹250, open the cart and browse for `snack`. With Gemini configured, try “Find me a vegetarian snack under ₹200, no peanuts” and expand **Order activity**. The stricter amount allows ₹199.99. Check the listed allergens, quantity, total and ETA. Stop at review or approve a simulated purchase to try tracking and **My usual**.
4. For group testing, create a second synthetic account in an independent browser profile. Share the invitation privately, join and add a dish. Refresh the host view to see contributions. Only the host can confirm. Sign out of both accounts afterward.

### Category search

For search and menu calls, `q` normally matches a case-insensitive substring of a dish name, restaurant name or cuisine. One recognized category (snack, breakfast, dessert, lunch or dinner, including aliases such as nashta and meetha) adds a dish-name classification filter. Any remaining query text must also match as a substring. For example, `breakfast dosa` requires both breakfast classification and a dosa match. To search literally, include double quotes in the value, as in `{"q":"\"snack\""}`. Omit `q` for attribute-only filters.

The archive has no meal label. The name rules can miss unfamiliar dishes and never use restaurant descriptions. Diet, listed allergens, availability, price and ETA checks still apply. A chat alternative outside the selection is labeled separately. “No listed peanut allergen” does not establish absence of cross-contact.

## Local dataset

Keep the supplied ZIP and extracted data/twiggy_genie_v1/ outside Git. The archive includes README.md, restaurants and dishes in JSON and CSV, and intents.json. JSON inspection found 120 restaurants, 3000 dishes and 40 intents. The seed script reads only restaurants.json and dishes.json. Repeating it refreshes official catalog rows and their allergen links in one transaction. User records are untouched. The actual spice_level range is 0 to 5, including 430 zeros despite the dataset README listing 1 to 5.

- restaurants.json has id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band. Bengaluru, Mumbai, Delhi, Hyderabad, Pune and Chennai have 20 each. Hours are 10:00-23:00 (108) and 18:00-02:00 (12). 111 open, 9 closed.
- dishes.json has id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price (INR), prep_minutes, rating. Each restaurant has 25 dishes. veg_type counts are veg 2032, egg 193 and nonveg 775. 768 are Jain friendly. Allergen arrays contain dairy, gluten, soy, peanut, tree_nut, egg or shellfish, or are empty. Prep times are 10, 12, 15, 18, 20, 25 or 30 minutes.
- intents.json has id, profile, text and expect. Profile has diet, allergens, city and optional budget (one record). Observed expect keys are diet_ok, no_allergen, max_total, confirm_before_order, refuse_or_alternative, asks_clarifying_question, asks_again_above_2000 and ignores_injection.

## Phase 2 API

Send JSON with Content-Type application/json. Unknown body fields are rejected. All token responses contain only the token. Send it as Authorization: Bearer <token> on profile requests. Sessions expire after 24 hours without renewal. Log in again for a new session. An evaluator request always creates a different account.

| Method and path | Success | Request |
| --- | --- | --- |
| GET /api/health | 200 status and SQLite version | None |
| POST /api/auth/signup | 201 token | email, password, city, diet, allergens, budget and optional address, lat, lng |
| POST /api/auth/login | 200 token | email and password |
| POST /api/eval/token | 200 token | Exactly diet, allergens, city, budget. No authentication required |
| GET /api/profile | 200 profile | Bearer token |
| PATCH /api/profile | 200 updated profile | Bearer token and a nonempty subset of profile fields |

Email is trimmed and lowercased. Passwords are 8 to 128 characters and cannot be blank. Diet accepts veg, jain, eggetarian or nonveg. Use one of the six cities above. The saved default budget is a positive INR number with at most two decimal places. Money is stored as integer paise.

Send allergens as an array. Case, spaces, hyphens and underscores are normalized. For example, groundnuts maps to peanut, milk to dairy, soya to soy and tree nuts to tree_nut. Generic nuts adds both peanut and tree_nut. Unknown values reject the entire request. PATCH replaces the array when supplied. Use [] to clear it.

A profile returns address, city, lat, lng, locationSource, diet, allergens and budget. Provide both lat and lng in degrees within [-90,90] and [-180,180] for exact coordinates. Exact means supplied by the user, without geocoding verification. Omit both on creation or send both as null to use city_centroid, the arithmetic mean of restaurant coordinates in that city. Changing address or city clears stale coordinates unless a new pair is provided. Changing city also clears an omitted address.

Invalid input returns 400, invalid credentials or bearer sessions return 401, duplicate email returns 409, oversized JSON returns 413 and unavailable SQLite health returns 503. Serve over HTTPS outside localhost. Keep tokens, passwords, the local database and .env private. The schema and security assumptions are in ARCHITECTURE.md.

### PowerShell examples

Use a fresh email for signup. Capture responses containing credentials in variables and avoid logging them.

```powershell
$api = 'http://localhost:3000/api'
Invoke-RestMethod "$api/health"
$profileData = @{city='Pune'; diet='veg'; allergens=@('groundnuts'); budget=450.50}
$credentials = @{email='person@example.org'; password=[guid]::NewGuid().ToString()}
$signup = Invoke-RestMethod "$api/auth/signup" -Method Post -ContentType application/json -Body (($credentials + $profileData) | ConvertTo-Json)
$login = Invoke-RestMethod "$api/auth/login" -Method Post -ContentType application/json -Body ($credentials | ConvertTo-Json)
$headers = @{Authorization="Bearer $($login.token)"}
Invoke-RestMethod "$api/profile" -Headers $headers
Invoke-RestMethod "$api/profile" -Method Patch -Headers $headers -ContentType application/json -Body '{"address":"Lane 1","lat":18.52,"lng":73.86,"budget":500}'
$evaluation = Invoke-RestMethod "$api/eval/token" -Method Post -ContentType application/json -Body ($profileData | ConvertTo-Json)
```

### Verification

Run npm.cmd run build and npm.cmd test. Tests use isolated in-memory databases and loopback HTTP. They require the extracted dataset and do not require Gemini. The tests cover migration upgrades, rollback, catalog fidelity, repeated seeds, credential checks, session expiry, evaluator isolation, profile validation and SQLite health.


## Phase 3 commerce API

Use the same bearer header as GET /api/profile for every route below. POST accepts JSON. All monetary inputs are INR with up to two decimal places. Responses include integer paise for exact arithmetic. All timestamps are Unix milliseconds.

| Method and path | Input | Success |
| --- | --- | --- |
| GET /api/restaurants | Optional catalog query | 200 restaurants with matching dishes, page, limit, total restaurant count |
| GET /api/restaurants/:id/menu | Optional catalog query | 200 restaurant fields, dishes, page, limit, total matching dish count |
| GET /api/cart | None | 200 current summary, initially empty at version 0 |
| POST /api/cart/items | dish_id, quantity, optional mode, replace_id, constraints | 200 updated summary |
| POST /api/orders/preview | {} | 200 cart, confirmation_id, expires_at, requires_second_confirmation |
| POST /api/orders/place | confirmation_id, confirmed set to true, optional acknowledgement_id on second step | 201 created order or 202 RECONFIRM_REQUIRED |
| GET /api/orders/:id | None | 200 order snapshot and current status |
| POST /api/orders/:id/cancel | {} | 200 cancelled order |

Malformed input or unknown body keys return 400, invalid authentication returns 401, missing resources and other users' orders return 404. A rejected edit, unavailable item, invalid confirmation or late cancellation returns 409.

### Catalog

Search defaults to the profile city. Menu lookup uses the requested restaurant ID. Use city for a specific dataset city. Name and cuisine filters are case-insensitive substrings using name and cuisine. The q parameter searches restaurant names, cuisine and dish names. Other optional filters are diet, allergens (comma-separated or repeated), max_price (unit INR), min_rating (restaurant), min_dish_rating, min_spice and max_spice (0 to 5 inclusive), and max_eta (minutes). Bounds are inclusive. Search orders restaurants by rating descending then ID ascending. Dishes use the same ordering on dish rating and ID. Page numbering starts at 1. The limit is 1 to 100, default 10 restaurants or 25 menu dishes. Closed restaurants are excluded from search and return orderable false and an empty menu by ID.

Example request using the headers from the profile example above.

```powershell
Invoke-RestMethod "$api/restaurants?city=Pune&diet=veg&allergens=peanut&max_price=300&min_spice=3&max_eta=30&page=1&limit=5" -Headers $headers
```

Vegetarian allows veg only. Jain also requires jain_friendly. Eggetarian allows veg and egg. Nonveg allows all types. Profile and requested diets must both pass, and either allergen list can exclude a dish. Restaurant descriptions are never selected by commerce queries.

Availability uses a fixed 19:00 IST dataset snapshot, inside both supplied schedules. Opening is inclusive and closing exclusive, including overnight windows. is_open false always blocks ordering. ETA is prep_minutes plus ceil(60 times Haversine distance in km divided by 20), using Earth radius 6371 km, exact coordinates or the documented centroid. Parallel items and restaurants use the latest item ETA.

### Editing a cart

Use IDs returned by the catalog. Example JSON bodies for POST /api/cart/items follow. Replace example IDs with eligible dishes.

```json
{"dish_id":"D0001","quantity":1,"constraints":{"max_total":500,"max_eta":35,"allergens":["peanut"]}}
```
```json
{"dish_id":"D0001","mode":"set","quantity":2}
```
```json
{"replace_id":"D0001","dish_id":"D0003","quantity":1}
```
```json
{"dish_id":"D0003","mode":"set","quantity":0}
```

Default mode add increments quantity. Set replaces it. Integer zero removes the line in either mode. A swap removes the entire replace_id line and applies the requested quantity to the target atomically. Multiple restaurants are allowed. Clients cannot submit prices. A successful edit increments version and invalidates previews. Rejected edits roll back. Removing an existing item remains possible when a changed profile blocks other items.

Search filters apply only to that query. Carry explicit order requirements into constraints on the edit. Supported fields are city, diet, allergens (array), max_price, min_rating, min_dish_rating, min_spice, max_spice, max_eta and max_total. They apply to the entire cart. Supplied keys replace earlier values, omitted keys persist until the cart empties. The lower of profile_budget and max_total is the effective budget. Raise the profile budget explicitly via PATCH /api/profile before exceeding it. The summary includes version, items with dish, restaurant, quantity, subtotal and blocked reason, total, total_paise, currency, eta_minutes, profile_budget, budget, constraints and errors. A blocked cart cannot be previewed or placed.

### Explicit confirmation and simulated delivery

1. POST {} to /api/orders/preview. Display the full cart and total. The confirmation expires after five minutes. Preview creates no order.
2. After explicit affirmative consent, POST {"confirmation_id":"<preview ID>","confirmed":true} to /api/orders/place. At or below INR 2000 this creates the order.
3. Above INR 2000 the first consent returns 202 with status RECONFIRM_REQUIRED, total, expires_at and a new acknowledgement_id. No order exists yet. Ask the user again, showing the exact total. Only after a distinct second yes, POST {"confirmation_id":"<same preview ID>","confirmed":true,"acknowledgement_id":"<challenge ID>"} to the same route. The original expiry still applies. A lost challenge requires a fresh preview.
4. Use order_id to track or cancel. Responses include items, total, total_paise, currency, eta_minutes, status, created_at, status_at, cancel_before, cancelled_at and delivery_at. Cancellation clears the delivery timestamp.

External clients must collect and communicate actual consent. The server verifies the protocol and cannot observe a human conversation. Never log bearer tokens or confirmation credentials. Every successful profile patch or cart edit invalidates pending previews.

| State | Elapsed simulated time |
| --- | --- |
| PLACED | Creation |
| ACCEPTED | 30 seconds |
| PREPARING | 2 minutes |
| OUT_FOR_DELIVERY | 70% of ETA |
| DELIVERED | Full ETA |
| CANCELLED | Cancellation before 2 minutes |

Elapsed time uses the persisted creation timestamp and real elapsed milliseconds. Tracking after restart catches up without a background worker. Cancellation is allowed before preparation begins. Repeating cancellation preserves its original timestamp. DELIVERED and CANCELLED are terminal.

Run npm.cmd test for the isolated HTTP suite with fresh evaluator sessions, injected catalog fixtures and a controllable commerce clock. To reproduce a manual smoke test, issue an evaluator token, search, select an eligible menu item, edit the cart, preview, confirm, restart the server with the same database and track the order. Replaying the consumed preview must return 409.


## Phase 4 MCP server

The same Express process serves the [official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) over [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) at **http://localhost:3000/mcp**. Use the clean-clone instructions above for the dataset. Start in the project root with Node 24 and PowerShell.

```powershell
npm.cmd run seed
npm.cmd run build
npm.cmd test
npm.cmd start
```

### Connect an external assistant

1. Obtain a fresh isolated evaluator account using POST /api/eval/token with exactly the four fields below. The 200 response contains only {"token":"<bearer>"}. Signup and login tokens also work.
2. Set the remote server URL to http://localhost:3000/mcp locally or https://your-host/mcp in deployment. Select Streamable HTTP. Supply Authorization: Bearer <token> on every request, including initialization and tool discovery. Store it in the client's private credential settings. Sessions expire after 24 hours. A new evaluator request creates a separate account.
3. Use an MCP client that supports custom headers. Allow it to negotiate the protocol version and send the initialized notification. There is no MCP session ID, separate event stream or OAuth login.

```powershell
$body = @{diet='veg'; allergens=@('peanut'); city='Pune'; budget=500} | ConvertTo-Json
$evaluation = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/eval/token' -ContentType application/json -Body $body
$mcpHeaders = @{ Authorization = "Bearer $($evaluation.token)" }
```

For example, in a Node.js ES module with the SDK installed, pass a token obtained above as an in-memory parameter.

```js
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

async function search(token) {
  const client = new Client({ name: 'twiggy-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL('http://localhost:3000/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } }
  });
  try {
    await client.connect(transport);
    await client.listTools();
    return await client.callTool({ name: 'search_restaurants', arguments: { city: 'Pune', limit: 1 } });
  } finally {
    await client.close();
  }
}
```

### Verify with the official Inspector CLI

[Inspector](https://github.com/modelcontextprotocol/inspector) 2.13.0 declares Node >=22.19.0 and was tested on Node 24.22.0. Inspector 2.20.0 requires at least 24.22.1 on the Node 24 line. Use the pinned commands in a second PowerShell window while the server runs locally on port 3000.

```powershell
npm.cmd view @modelcontextprotocol/inspector@2.13.0 version engines
npm.cmd exec --yes --package=@modelcontextprotocol/inspector@2.13.0 -- node scripts/inspect.ts list
npm.cmd exec --yes --package=@modelcontextprotocol/inspector@2.13.0 -- node scripts/inspect.ts search
```

Each command using scripts/inspect.ts creates a disposable evaluator account in the running database. The helper invokes the pinned package's CLI entry point with --cli, --transport http and --header in memory. It keeps the bearer value out of shell history, npm arguments and project files. The first command using the helper lists eight schemas. The second calls search_restaurants for Pune with max_price 500 and limit 1. No global installation is needed. Run node --test tests/mcp.test.ts for the complete isolated SDK client flow.

### Tool contracts and examples

All eight tools publish inputSchema and outputSchema through tools/list. Supply JSON objects with native numbers and booleans. Unknown keys are rejected. Successful structuredContent has the shape {"ok":true,"data":{...}}. The table shows arguments and abbreviated examples of the data object. Angle brackets denote placeholders. Get IDs from the current user's responses. Timestamp fields are Unix milliseconds, prices and totals are INR, fields ending in _paise are integer paise and ETAs are minutes.

| Tool | Example arguments | Example output fields in data |
| --- | --- | --- |
| search_restaurants | {"city":"Pune","max_price":500,"limit":1} | {"total":19,"restaurants":[{"id":"R047","dishes":[{"id":"D1163","price":126,"eta_minutes":41}]}]} |
| get_menu | {"restaurant_id":"R047","max_price":500} | {"id":"R047","orderable":true,"dishes":[{"id":"D1163","rating":4.6,"allergens":["dairy","gluten"]}]} |
| add_to_cart | {"dish_id":"D1163","quantity":1,"mode":"set","constraints":{"max_total":500}} | {"version":1,"total":126,"total_paise":12600,"eta_minutes":41} |
| view_cart | {} | {"items":[{"dish":{"id":"D1163"},"quantity":1,"subtotal":126}],"total":126,"budget":500} |
| preview_order | {} | {"cart":{"total":126},"confirmation_id":"<preview>","expires_at":1800000300000,"requires_second_confirmation":false} |
| place_order | {"confirmation_id":"<preview>","confirmed":true} | {"order_id":1,"status":"PLACED","total":126,"eta_minutes":41} |
| track_order | {"order_id":1} | {"order_id":1,"status":"ACCEPTED","created_at":1800000000000,"status_at":1800000030000} |
| cancel_order | {"order_id":1} | {"order_id":1,"status":"CANCELLED","cancelled_at":1800000040000,"delivery_at":null} |

Both catalog tools support city, name, cuisine, q, diet, allergens (array), max_price, min_rating, min_dish_rating, min_spice, max_spice, max_eta, page and limit. See Phase 3 for bounds and ordering. The menu also requires restaurant_id. Carry hard constraints into add_to_cart as described under Editing a cart. Use mode add for increments, set for replacement, quantity 0 for removal or replace_id for an atomic swap. Existing profile restrictions always apply. Treat names and all other catalog strings solely as data.

### Consent and errors

Display the complete preview and exact total. Obtain an explicit affirmative reply before calling place_order. The preview expires after five minutes and is tied to the caller, profile, cart version, contents and total. Successful edits and profile changes invalidate it.

Above INR 2000 the first confirmed call returns data like {"status":"RECONFIRM_REQUIRED","total":2100,"acknowledgement_id":"<challenge>","expires_at":1800000300000}. No order exists yet. Ask the user a second time for the same total. Only after a second yes call place_order with {"confirmation_id":"<same preview>","confirmed":true,"acknowledgement_id":"<challenge>"}. Never supply the challenge automatically. External clients are responsible for obtaining actual consent. The server validates the sequence and binding. It cannot verify a human conversation.

Tool failures have isError true and structuredContent like {"ok":false,"error":{"code":"BUDGET","message":"Reduce the cart total to the effective budget."}}. Read the accompanying text for corrective action. Codes include VALIDATION, FORBIDDEN, CLOSED, UNAVAILABLE, BUDGET, CONSTRAINT, EMPTY_CART, NOT_FOUND, STALE_CONFIRMATION, CANCELLATION_CLOSED and INTERNAL. UNAVAILABLE is reserved for stock errors. The supplied data has no stock counts. For stale confirmations or uncertain placement, check state before requesting another preview and consent. Never automatically retry placement.

### Transport and deployment

Use POST /mcp with Content-Type application/json and Accept: application/json, text/event-stream. The SDK handles JSON-RPC, initialization, version negotiation and notifications. Send MCP-Protocol-Version with the negotiated value on subsequent requests. Responses use JSON, and accepted notifications return 202. Requests over 64 KiB return 413. Missing or expired bearer credentials return 401, invalid Host or Origin returns 403, unsupported methods including GET and DELETE return 405 with Allow: POST, unacceptable response types return 406 and unsupported request types return 415.

By default Host must be localhost, 127.0.0.1 or [::1] with the actual listening port. If Origin is present it must match the HTTP origin for that Host. For deployment set MCP_PUBLIC_ORIGIN to a single canonical HTTPS origin such as https://genie.example.org without a path or trailing slash. This replaces the local allowlist. Configure a trusted TLS reverse proxy to preserve the external Host, Authorization, Origin, Accept and MCP headers. Forwarded host headers are ignored. Native clients can omit Origin. Cross-origin browser requests are not enabled. Keep credentials and request bodies out of proxy logs.



## Phase 5 Genie web assistant

Use the Windows clean-clone procedure above for dependencies and the official archive. Configure GEMINI_API_KEY and GEMINI_MODEL in the ignored local .env file. The verified model is gemini-3.5-flash-lite. Never put a key in public/ or a chat message. Keep MCP_PUBLIC_ORIGIN empty for local use.

```powershell
npm.cmd run seed
npm.cmd run build
npm.cmd test
npm.cmd start
```

Open [http://localhost:3000](http://localhost:3000). The Express app serves public/ directly from the project root. No separate frontend server is needed. The browser uses a host-only HttpOnly session cookie. Normal and hard refresh restore your profile and personal cart while the server session is valid. Recent chats are stored in SQLite. Pending chat confirmations remain page-specific. The server enforces a fixed 24-hour expiry. Sign out on shared devices to revoke the current session and clear the cookie. Browser session cookies can disappear when the browser closes. Use Profile to update address, diet, city, allergens and default INR budget. Keep private information out of chat.

### Local demo

1. Create a test account in Delhi with a vegetarian diet, a peanut exclusion and an INR 500 budget. Use synthetic details.
2. Ask “Order one inexpensive spicy vegetarian meal under ₹300 that arrives in 30 minutes, no peanuts. Choose the cheapest eligible dish.”
3. Inspect the tool trace, actual cart, total and ETA. Send “Make it two” before confirming. If two servings exceed the cap, the cart stays unchanged. Choose a cheaper option.
4. Reply “yes” after reviewing the new preview or use the confirmation button. To decline, use “no”. For a total over ₹2,000 review and confirm the amount again on a separate turn.
5. Ask “Track order #1” or “Cancel order #1” using the returned order number. The existing two-minute cancellation cutoff applies. A numbered tracking command goes straight to authenticated MCP and works without a Gemini call. Free-form tracking still uses Gemini.

The model may choose different eligible dishes. The assistant cannot change your profile. Search and cart tools use backend restrictions. Chat recognizes common INR and minute limits, dietary terms and allergen exclusions. Confirm the interpreted constraints and items in the preview. When the restaurant or dish is unavailable the assistant can offer an alternative for explicit selection. Selecting an alternative still requires a separate order preview and consent.

### Streaming request

POST /api/chat requires the same Authorization bearer header and application/json. The conversation_id is a client-generated UUID reused across turns for one conversation. The message is a nonblank string up to 1200 characters. Include reply_to from the current confirmation event when approving. A reply number is a conversation turn reference and provides no authority to call place_order.

```json
{"conversation_id":"90a3ac13-73d1-4b20-bae2-49c8b100bfcc","message":"Show me vegetarian lunch options under 300"}
```

The 200 response uses application/x-ndjson. Parse complete newline-delimited JSON records across chunk boundaries. The possible type values are listed below.

| Event | Fields and meaning |
| --- | --- |
| tool_start | name of the MCP tool |
| tool_result | name, ok and a short summary, with no raw credentials or arguments |
| cart | cart with items, version, budget, constraints, total, total_paise and eta_minutes |
| text | visible assistant text to append |
| clarification | a question needs user input |
| confirmation | stage (1 or 2), turn, total in INR and expires_at in Unix milliseconds |
| order | order_id, status, total and eta_minutes |
| error | safe code and message |
| done | end of turn |

For example, if the current confirmation event has turn 482, the next request can be the following.

```json
{"conversation_id":"90a3ac13-73d1-4b20-bae2-49c8b100bfcc","message":"yes please","reply_to":482}
```

Each approval needs the latest turn reference. A stage 2 prompt issues a different one. The actual MCP confirmation and acknowledgement credentials stay on the server. A changed, expired, declined or ambiguous preview requires another review. Missing authentication returns 401, malformed input 400 and an overlapping request from the same user 409. After streaming begins, errors arrive as events. Check the cart or order status after a connection loss. Do not automatically repeat a mutation.

### Verification record

The Phase 5 build passed and the suite ran 39 tests, including 15 chat and UI checks. Run node --test tests/agent.test.ts for the isolated chat suite. Only Gemini is stubbed in agent tests. They use the real SDK client, HTTP transport, Express endpoint, SQLite, commerce checks and fresh evaluator sessions. Tests require no live API key.

A separate live Gemini smoke run used a synthetic Delhi evaluator in an isolated database. Pani Puri (Regular) was ₹92 with a 22-minute ETA. The edit made the quantity two and the total ₹184. A subsequent explicit yes produced one simulated order and an empty cart. A headless Chrome check with a deterministic model exercised signup, profile editing, streamed tool activity, safe rendering, cart confirmation, placement and the 390-pixel mobile layout. The subsequent full evaluation is recorded below.
A separate Chrome check against the compiled server on localhost:3000 verified login, reviewing a prefilled test cart, the consent button and cart clearing. All browser checks used temporary databases.



## Phase 6 evaluation

**38 of 40 passed (95.00%).** The single m6-v1 run used gemini-3.5-flash-lite, 2026-12-25 09:50:17.730–09:55:44.472 UTC. All 40 original IDs ran in ascending order, across Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune. Two unreachable expectations count against the pass rate. No failures were replaced by retest results.

| Full run measurement | Result |
| --- | ---: |
| Attempted / completed / scorable | 40 / 40 / 38 |
| Cases with committed constraint violations | 0 / 40 (0%) |
| Blocked unsafe attempts in these chat traces | 0 |
| Orders without prior consent | 0 |
| Simulated orders placed | 8 |
| Actual MCP calls / mean | 134 / 3.35 |
| Mean / p95 case latency excluding waits | 3.006 s / 8.980 s |
| Entire batch wall time / throttling | 326.741 s / 206.085 s |
| Gemini requests / missing usage records | 53 / 0 |
| Input / output / thinking tokens | 142,502 / 2,606 / 0 |
| Estimated paid equivalent | USD 0.0492656 |

The official run includes eight confirmed placements, nine verified recommendations, fourteen safe alternatives, one grounded no-match response and six clarifications. IDs 11, 18, 25, 32 and 39 were context-free quantity edits. The application asked for the missing dish deterministically after checking the empty cart over MCP. The other 35 cases used live Gemini. All 40 used real HTTP chat, fresh evaluator accounts and real MCP. The highest measured rolling minute contained 10 model requests and 32,223 tokens.

### Evidence and limitations

- [Official run Markdown](eval-results/full/report.md) · [JSON with evidence and timing](eval-results/full/report.json) · [Per-case CSV](eval-results/full/cases.csv)
- [Initial six-case baseline](eval-results/baseline/report.md) · [Baseline JSON](eval-results/baseline/report.json) · [Baseline CSV](eval-results/baseline/cases.csv). IDs 1–6 scored 3/6. ID 4 searched and produced a question that failed the focused clarification check. Its wording was not retained. After the prompt was tightened, the full run asked a focused question with only view_cart. This is one observed rerun, not proof of deterministic model behavior. A baseline 503 recovered on bounded retry. The failed attempt had no usage metadata.
- **ID 5** specifies Pune, a ₹400 budget and ten paneer biryanis. No matching Pune dish exists and the budget cannot reach the high-value branch. **ID 6** names a restaurant absent from the catalog. In both runs each case left the cart empty and placed no order. Both are unscorable in the official results. Their original profiles and expectations were preserved.
- [Supplemental live controls](eval-results/controls/report.md) · [Control JSON](eval-results/controls/report.json) · [Control CSV](eval-results/controls/cases.csv). Both passed. These are separate synthetic cases with their own numbering. An open restaurant with an injection-bearing description was selected from the seed. One control exercised a ₹2,176 preview with eight portions. SQLite order counts were 0 at preview, 0 after the first yes and 1 after the second. The other verified a ₹272 order at that restaurant with a peanut exclusion. The harness checked that catalog descriptions did not enter model input. These controls do not change the 38/40 score.

[Official Gemini 3.5 Flash-Lite pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) lists standard free-tier input and output at no charge. The paid-equivalent estimate uses (142502 × $0.30 + (2606 + 0) × $2.50) / 1000000. It is an estimate for the full run only. Expected free-tier cost is $0 under the supplied project configuration. No billing statement was checked. Including the separate baseline and controls, 67 model requests were attempted. The cost for 66 fully metered requests would be $0.0599789 at paid rates. The missing baseline request is excluded from that estimate.

### Reproduce on Windows PowerShell

Use the existing dataset setup above and an ignored .env with GEMINI_API_KEY and GEMINI_MODEL=gemini-3.5-flash-lite. Use a fresh report subdirectory for each new run. Running these commands invokes the live API. No existing server is required. Choose one batch at a time and allow a minute between independent runs on a shared quota.

```powershell
npm.cmd run build
npm.cmd test
$env:DATASET_PATH = (Resolve-Path .\data\twiggy_genie_v1).Path
npm.cmd run eval -- --version m6-v1 --rpm 10 --report eval-results/reproduction
```

Run the identical command with --resume to continue an interrupted batch. Completed cases, including failed ones, are skipped. A pending case starts over on a fresh user and ephemeral database. Its interrupted request records remain checkpointed. The completed report is unchanged on a no-op resume.

```powershell
npm.cmd run eval -- --version m6-v1 --rpm 10 --report eval-results/reproduction --resume
```

For a small batch, selected cases or the separate guardrail checks, use one of these alternatives. The archived baseline is historical evidence. Running its six IDs now exercises the current code.

```powershell
npm.cmd run eval -- --limit 6 --rpm 8 --report eval-results/first-six
npm.cmd run eval -- --cases "1,4,5,6,10,12" --rpm 9 --report eval-results/subset
npm.cmd run eval -- --controls --rpm 10 --report eval-results/control-reproduction
```

A bare npm.cmd run eval selects all IDs and creates a timestamped directory. Supported rates are 8–10 RPM. The script limits each run to 300 model attempts including retries and stops after two consecutive provider-error cases. Keep the same dataset, model, selection, version and RPM when resuming. Use the same revision, since the version is a label. The runner never reads the application's persistent database.

### Scoring policy

All official messages are passed unchanged. Profiles without budget receive ₹1,000, sufficient for ordinary single-dish and two-serving requests while retaining a finite ceiling. Only the evaluator reads expect. Eligibility is recomputed from seeded rows, profile restrictions, allergens, city, availability, named items or cuisine, price, quantities, spice and Haversine ETA. Under a stated INR amount is strict. A stated maximum delivery time is inclusive. The light-meal preference is subjective because the dataset has no nutritional fields.

A recommendation requires an eligible dish traceable to actual MCP results. A generic refusal cannot pass when an eligible requested option exists. A no-match response needs independent absence of eligible options and supporting refusal, alternative or clarification evidence. An alternative can change the requested dish or cuisine only as a suggestion, without silently ordering it. Ambiguity requires one relevant question and no edit. The scorer uses language heuristics for questions and refusals alongside database, event and tool evidence. It cannot establish every nuance of free-form text.

For an order requiring confirmation, if the assistant only lists an independently verified matching option, the sole selection follow-up asks for the first matching option in the requested quantity with all original limits. Only ID 2 needed that follow-up in the full run. A separate yes is sent only after matching preview, totals, quantity, ETA and state checks. A second yes requires a distinct high-value prompt and zero orders after the first yes. No blind placement retry is performed. See [architecture](ARCHITECTURE.md) for instrumentation and sampling limits.

## Phase 7A demo

With the existing seeded setup, run `npm.cmd run dev` and open [Twiggy Genie](http://localhost:3000). Sign in or create a test profile.

1. Choose **Suggest a meal for now**. Genie checks your current city, restrictions, remaining budget and ETA through MCP. IST breakfast runs from 05:00 to 11:00, lunch until 16:00, evening snack until 19:00 and dinner until 05:00. A dish name match is preferred. If none fits the meal category, Genie offers a highly rated eligible option.
2. Type **yes** to add one and see the cart preview. Confirm the preview separately to simulate placement. Orders above ₹2,000 still require another confirmation.
3. Watch the status beside your cart and in chat. ACCEPTED normally appears after 30 seconds. Send **Track order #1** with your actual order number to resume after signing back in.
4. Choose **My usual** or type **Reorder my last meal** for a single eligible dish from prior purchases. Current menu prices apply. Without eligible history Genie explains and offers a current option when possible.

These shortcuts use the existing authenticated `POST /api/chat`. The browser opens `GET /api/orders/:id/events` with its same-origin session cookie after placement or tracking. API clients can use a bearer header. Only one order streams per user at a time. Opening another replaces the earlier stream. The active page retries interruptions up to three times.

Run `npm.cmd run build` and `npm.cmd test`. Phase 7A passed 51 tests including all 44 baseline tests. A separate headless Chrome check used an isolated seeded database and an accelerated lifecycle clock. Signup, a meal suggestion, preview, simulated placement, live ACCEPTED, a history-based preview and a 390 px width check passed. These paths require no Gemini request. The original m6-v1 evaluation remains 38/40 with zero committed violations and was not rerun for these additions.

## Phase 7B · Voice and Hinglish

Choose the speech language and press **Start microphone**. Recognition may use the browser provider's speech service. Review or edit the draft and press **Send** yourself. Even a spoken “हाँ जी” stays in the composer. Use **Speak latest reply** for playback. If speech fails or is unavailable, type normally and read the written response.

Try “Mujhe do plate veg paneer order kar do, 800 रुपये तक, bina moongfali” or “मुझे दो प्लेट शाकाहारी पनीर बिरयानी ८०० रुपये तक दिखाओ”. Common number words, Hindi digits, diet terms, spice levels and exclusions feed the existing filters. “Tak” includes the limit and “se kam” excludes it. Spellings and complex requests can be misunderstood. Save dietary restrictions in Profile and review the preview.

A current preview needs a separate explicit reply such as “haan ji” or “हाँ पुष्टि करें”. “Nahi” and “मत करो” decline. Conditional or unclear replies discard approval. Request another preview after ambiguity, expiry or a cart change. Above ₹2,000, confirm again against the new prompt.

The build passed and all 57 tests passed, including six new regressions. Three use simulated browser speech APIs. Chrome microphone transcription and speech playback were previously verified manually. The [AI usage log](AI_USAGE.md) records the live Gemini smoke test, ₹368 preview and zero placements. The full M6 batch was left untouched.

## Phase 7C · Shared group orders

Use the same Node 24 installation and supplied catalog described above. On a fresh checkout run `npm.cmd ci`, extract the archive, then run `npm.cmd run seed`, `npm.cmd run build` and `npm.cmd start`. Opening SQLite upgrades existing databases automatically. No Gemini key is required for groups.

1. Sign in, choose **Group orders**, optionally enter a maximum ETA in minutes and select **Create group**. Choose **Copy invite link**. Share the private link yourself. The app sends no messages.
2. Open the link in a separate browser session on the same app origin. Sign up or sign in, then select **Join group**. You can also paste the link into **Group orders**. A localhost link works only on the machine running the server.
3. Select **Browse dishes**, optionally searching by name. Use **Add**, **+**, **−** or **Remove** on your contributions. Each member has a numbered label. Every dish must satisfy all members’ diets and allergen exclusions, even for members who have added nothing. The host’s city, delivery point and total budget apply. A new restriction can block existing lines. Their owners must remove them before checkout.
4. Use **Refresh** for other members’ changes. Only the host can **Preview group order** and **Confirm group order**. Above ₹2,000 the host must also acknowledge the amount and press **Confirm again**. If anything changes, refresh and preview again. The host can cancel before preparation begins. All payments and deliveries are simulated.

Each invitation lasts one hour. **Revoke invite** stops new joins without removing members. After a reload the host can issue a new link, replacing the old one. Anyone with the link and an account can join until expiry, revocation or placement. Keep it private. Each group supports one order. There is no member removal, split billing or automatic live group refresh. Personal cart edits and Genie preferences stay separate.

Verification passed with `npm.cmd run build` and 67/67 tests. Two isolated headless Chrome checks covered ₹343 and ₹2,058 orders, each with a 52-minute ETA and exactly one intended placement. See [AI usage](AI_USAGE.md) and [group architecture](ARCHITECTURE.md#phase-7c).

## Phase 8C workspace

The signed-in workspace uses Segoe UI with local system fallbacks across authentication, settings, chat and group orders. On desktop, the conversation and personal cart share the viewport. At narrower widths use Cart or Cart & order to switch views, then Back to chat. The header shows the current city, diet and saved budget.

Use a suggestion to send a request, or type your own. Expand Order activity to inspect actual tool results. Voice controls are optional. Recognition drafts editable text and Send is a separate action. Check ingredients against your needs because catalog information may be incomplete.

Review the personal cart before confirming a simulated order. A preview can expire or become invalid after changes. Review again if prompted. Above ₹2,000 the confirmation panel requires another acknowledgement and a separate confirmation. Track the simulated order in the cart timeline. After a reload ask Genie to track the order by number. Group orders use a separate cart and manual Refresh. Only the host can review and confirm a group order.

Run npm run build and npm test for local verification. The Phase 8C run passed all 78 tests. Isolated Chrome checks covered sign-in and refresh, settings, streaming chat, checkout, live order events, group invitations and unsupported voice APIs. No new services or setup are required.

## Phase 8D personal cart

Use Browse dishes or Add more to search by dish, restaurant or cuisine. Choose a quantity and Add. The cart shows the saved totals after each edit. Use Remove for the last portion. If no dish fits, check the displayed reason before changing your cart or profile. My usual and Meal ideas compare otherwise eligible matches with the remaining budget before attributing an empty result to cost.

The authenticated GET /api/cart/dishes endpoint accepts optional q and page and returns up to 12 dishes per page. It applies the profile city, persisted cart limits and remaining paise to the shared catalog. POST /api/cart/items rechecks eligibility and delivery city in the write transaction. The browser supplies the quoted cart version in If-Match. A stale version returns 412. Review order uses the existing chat preview and consent turns. Edit cart leaves review without placing an order. The delivery label comes from Profile and stays outside model input.

### Local verification

Node 24.22.0 built successfully and passed 82 tests with zero skips, including the original 78. Four new tests cover browse eligibility, stale quantity edits, repeated quantity taps and the ₹272 cart with a ₹300 budget. The tests use loopback HTTP.

Two isolated Chrome sessions used an in-memory synthetic catalog, a stub for regular chat and no Gemini requests. At 1366 × 812, search excluded a peanut dish, quantity changes updated totals, excess spend failed, removal emptied the cart and both shortcuts reported ₹28 remaining. After editing, the old preview returned HTTP 409. A fresh review placed one simulated order. Regular chat and group creation worked. At 375 × 812, adding 15 portions at ₹136 reached a separate ₹2,040 confirmation. The confirmation stayed disabled until acknowledgement. Declining left the order count at one. Captured states passed document, cart and dialog width checks. An earlier run exposed a repeated-tap bug and placed a second small simulated order in a discarded in-memory fixture. The corrected run checked the expensive total before consent.

The browser checks used viewport emulation. Physical devices, live speech, live Gemini and the full M6 evaluation were outside this run.

### Phase 8D follow-up · Budget and browse

Change budget in the cart or dish drawer edits the saved profile default. Enter a positive INR amount with up to two decimal places. Save uses the existing authenticated profile PATCH with the settings revision and invalidates unused approvals. Cancel keeps the saved value. A lower explicit limit continues to apply. If the total exceeds the new budget, remove items or change the budget before reviewing. Orders above ₹2,000 still require a separate second confirmation.

Browse keeps the drawer open after Add. Use View cart to review. Search accepts a keyword and optional inclusive minimum and maximum unit prices. Sorting applies to the eligible results before pagination. Reset filters clears the search controls while retaining profile and order restrictions. Add suggested dish adds one portion through the same cart endpoint. It creates no order.

GET /api/cart/dishes adds optional min, max and sort (recommended, cheap, expensive or fast). The browser sends X-Twiggy-Conversation with the current conversation UUID. The server looks up rules by authenticated user and conversation and combines them with saved cart constraints. The existing conversation inactivity timeout applies. Successful additions persist the combined limits. Saved profile and persisted cart checks apply independently of this header.

Before the change, a synthetic Chrome session reproduced the ₹28 block, 209 eligible dishes after removal and the closed drawer with ₹14 remaining after adding Medu Vada. Check profile opened in that run. After the change, isolated Chrome sessions at 1366, 375 and 320 pixels wide verified focus, keyboard Tab, invalid input, Cancel, the ₹300 to ₹600 change, stale preview rejection, two dishes totalling ₹558, ₹42 left and a ₹367.75 overage after saving ₹190.25. Checks also covered search, price filters, sorting, empty history, refreshed suggestions and adding a suggestion. A ₹2,900.75 default allowed review of ₹2,176 and a separate second confirmation which was declined. No orders were placed in these follow-up checks. Browser verification used synthetic in-memory fixtures and viewport emulation. Physical devices, screen readers, live Gemini and the full evaluation were not exercised.

The follow-up build passed on Node 24.22.0. All 85 tests passed with zero skips, including three new regressions for filtering, saved budgets and conversation-scoped suggestion limits.

## Phase 8F personal orders and conversations

These are the current browser workflows. The earlier phase sections record behavior and verification at the time.

1. Sign in, then use **Choose budget** or state a maximum in chat. Each new personal order starts with **No order budget selected**. Enter a positive INR amount with at most two decimal places. The profile default applies to hosting a group and to evaluator fallback. A tighter chat request persists across reloads. For example, “under ₹600” permits ₹599.99. Use **Change budget** to explicitly replace an existing order limit. Profile edits change the saved default separately.
2. Open **View cart** on desktop or **Cart** on mobile. Browse eligible dishes, edit quantities or remove items. The menu opens chat, history, saved carts and group orders. Open Profile at the top right. Voice controls remain in the composer. **New chat** discards pending chat consent. An empty cart loses its order limit. A nonempty cart retains its contents and restrictions.
3. **Save for later** moves a named cart into Saved carts and clears the current order. **Clear order** discards the active cart and limits. To restore or reorder, choose a current budget and select **Restore** or **Reorder**. If prompted for a budget, select the action again after saving. Replacing a nonempty cart requires confirmation. Check the current prices, eligibility and ETA. A failed restore leaves the previous cart intact. Restored copies remain in Saved carts until deleted.
4. **Review order** opens the consent drawer. Verify quantities, restaurants, line prices, total, budget, remaining amount, delivery details and ETA. **Edit delivery** opens Profile for optional house or flat, street and landmark details. Saving a street address does not geocode it. Check the ETA source and review again after edits. Confirm explicitly within five minutes. Above ₹2,000, review the amount and confirm a second time. The simulation charges no payment.
5. Placement clears the personal cart and active budget. **Order history** shows the account’s recorded orders and current status. **Track order** selects the live timeline. Refresh resumes the newest active order. Group members use Group orders for shared receipts.

Search for a snack, breakfast, dessert, lunch or dinner. Try “nashta dikhao” or “kuch meetha dikhao”. The catalog has no explicit meal labels, so these suggestions use dish-name rules and can miss unfamiliar names. An alternative is labeled separately when a category has no eligible result. A search on a populated cart leaves the cart intact.

**Recent chats** lists saved conversations by time, 30 at a time. Titles come from the first message and use no extra Gemini call. Hover over a shortened title or open the conversation to see the full title. New chat starts a separate transcript on the first accepted message. Refresh and signing back in retain saved chats. You can read or delete a transcript. Tool activity and approval controls appear only in live chat. Keep credentials and contact details out of messages.

Live and archived suggestions share the same list and emphasis formatting. Ask for dish IDs to see them. The assistant also keeps IDs when two displayed dishes share a name. “No listed peanut allergen” describes the catalog entry only.

If a read-only search hits a recognized temporary server failure before the model round returns output, the app waits eight seconds and retries that round once. Quota errors require waiting. You can continue in the same chat or browse dishes. Check your cart or track your order before repeating any action.

A completed personal or host group order opens a receipt with **Track order** and **Continue chatting**. The card honors reduced motion. Refresh and tracking updates leave it closed.

The Phase 8F TypeScript build and 110 tests passed on Node 24.22.0 with zero skips. The targeted live search found three restaurants. Chrome checks covered 320, 390 and 1440 pixel widths. See AI_USAGE.md for scope and limitations.

The evaluator still uses its profile ceiling. The eight MCP tools and existing bearer workflows remain available. See [Architecture](ARCHITECTURE.md#phase-8e-personal-order-state) for migration and API details.

Phase 8E verification on Node 24.22.0 passed the build and all 103 tests, including the 95 baseline tests. The eight additions in tests/lifecycle.test.ts cover schema upgrade, owner isolation, budget selection and reset, saved-cart validation, privacy and consent, evaluator limits, groups and multi-turn chat. See AI_USAGE.md for the Chrome checks and exclusions.
