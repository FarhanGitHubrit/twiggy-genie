# Phase 9 sign-off · 27 December 2026

**Ready for hosting preparation. Public verification is pending.** This addendum supersedes the missing-wording qualification in the [original audit](eval-results/release-2026-12-27/compliance.md). The author supplied the official wording after the run. Evaluated source `d531297ca4499e1251fdb9f47db93a1cd24fc172` and [release evidence](eval-results/release-2026-12-27/README.md) at `9a98bc5e8cbff61e2f6b6d129da54ecf07c99c1e` remain unchanged.

## Challenge evidence

| Official requirement | Implementation and verification |
| --- | --- |
| G1 Streaming replies with a readable tool-call trace. | Chat streams NDJSON. The browser renders text incrementally and groups tool names and result summaries under **Order activity**. Automated agent tests cover streaming and trace boundaries. An earlier synthetic-account Chrome run with live Gemini showed search, cart and preview activity. Archives contain display text only. |
| G2 Preference memory from past orders ("your usual from Meghana's?"). | **My usual** ranks the signed-in user's non-cancelled personal purchases by frequency, venue visits and recency. It checks current availability, prices and restrictions. Agent tests cover isolation, ranking and changed eligibility. Earlier synthetic browser checks exercised history-based suggestions. The example restaurant is illustrative. |
| G3 Live order tracking pushed into the chat (SSE or WebSocket). | Authenticated SSE updates the order timeline and posts changed statuses into active chat when the welcome screen is hidden. Tests cover replacement, reconnect, ownership, expiry and terminal states. Earlier synthetic Chrome checks used an accelerated clock through delivery. One stream per user. |

**Bonus wording**

“voice ordering (speech in and out), Hinglish, group orders where friends add items from a shared link, suggestions based on time of day or weather.”

- **Voice** supports editable recognition drafts and on-demand playback. The user sends the draft explicitly. Browser availability varies. Speech tests used doubles. The author previously verified Chrome input and playback manually.
- **Hinglish** has automated language and consent tests plus an earlier live Gemini two-portion ₹368 preview. The 40-case release run was English.
- **Group orders** support private shared invitations, member contributions and host-only approval. Automated tests and separate synthetic host/friend browser contexts exercised this flow. Refresh the group view to see changes.
- **Suggestions** use IST meal windows and current eligibility. Boundary tests and synthetic browser checks cover the time-of-day option. Weather is not implemented.

### What the numbers establish

- **Automated** — 115/115 passed, zero skips. A separate compiled-app probe exercised eight typed MCP tools over authenticated loopback HTTP and a ₹2,114 two-consent control. See [transport evidence](eval-results/release-2026-12-27/transport.json).
- **Live Gemini evaluation** — 38/40 (95%), all 40 completed over MCP. 35 used Gemini and five clarified deterministically. Five approved simulated placements, zero unauthorized placements and zero recorded committed constraint violations. ID 5 had no matching Pune paneer biryani and a ₹400 ceiling incompatible with exceeding ₹2,000. ID 6 named an absent restaurant. Both stayed in the denominator. Separate safety controls did not change the score.
- **Browser and human** — the historical [verification log](AI_USAGE.md) separates scripted Chrome checks with synthetic accounts, live model calls and author-reported manual review. No new browser, physical device or live provider run was part of sign-off.

## Persistent disk hosting checklist

No provider manifest is included. Use a single long-running Node.js 24 process with a writable persistent filesystem. Run from the project root. The commands below use Windows PowerShell.

1. **Build** with `npm.cmd ci --include=dev` then `npm.cmd run build`. Keep the lockfile, public/, dist/, scripts/ and src/ in the runtime package. The seed command runs TypeScript directly. Run `npm.cmd test` with the extracted dataset before release.
2. **Storage** — mount a private persistent disk before seeding. Set DATABASE_PATH to an absolute writable file on it, for example `D:\persistent\twiggy.sqlite`. Create its parent directory first. SQLite needs adjacent journal files. Back up the database before upgrades and test restoration. The local fallback is `./twiggy.sqlite`. Avoid multiple replicas because pending approvals and SSE subscriptions use process memory.
3. **Catalog** — follow the [official ZIP and checksum procedure](README.md#clean-clone-and-official-archive). Set DATASET_PATH to the extracted directory containing the JSON files, default `data/twiggy_genie_v1`. Run `npm.cmd run seed` against the mounted DATABASE_PATH before first startup or a deliberate catalog refresh. The seed transaction refreshes catalog rows and links by ID and preserves accounts. Both verification runs returned 120 restaurants, 3,000 dishes, 3,133 allergen links and six cities. Startup migrates schema but does not seed. Never package a local user database.
4. **Configuration** — inject GEMINI_API_KEY through the host secret store. Use GEMINI_MODEL=`gemini-3.5-flash-lite` for evaluated behavior. The other four template entries are settings. No shared evaluator token or cookie secret is required. Keep .env, requests, credentials and invitation links out of logs and public assets.
5. **Network** — run `npm.cmd start` (Node loads `dist/src/server.js`). Express calls `listen(port)` without an explicit host. Node binds the unspecified IPv6 address where available or IPv4 otherwise. PORT comes from the host and defaults to 3000. Restrict direct access to the backend. Route the root, static assets, /api and /mcp through one HTTPS origin.
6. **Proxy and MCP** — set MCP_PUBLIC_ORIGIN to the canonical HTTPS origin without a path or trailing slash, for example `https://genie.example.org`. Preserve Host, Origin, Authorization, Cookie, Set-Cookie, Accept, Content-Type, MCP protocol headers, X-Twiggy-Client and Last-Event-ID. The agent calls the same public origin plus `/mcp` with bearer authentication. There is no independent internal URL variable. Verify DNS, TLS and outbound routing back through the proxy from the running service. Without the setting, chat uses HTTP loopback on the request's local port. The MCP host allowlist switches from loopback to the configured public host.
7. **Sessions and streams** — configuring the public origin forces Secure cookies behind TLS termination. Cookies are host-only, HttpOnly, SameSite=Strict and scoped to /api. Session endpoints and cookie-authenticated writes require the matching Origin and `X-Twiggy-Client: browser`. Forwarded host headers do not replace these checks. Disable response buffering and caching for NDJSON and SSE. Allow the 60-second chat deadline and long-lived order streams with 15-second keepalives.
8. **After hosting is authorized** — check `GET /api/health` for HTTP 200 and SQLite status. It returns 503 on database failure and does not test catalog contents or Gemini. Use [synthetic onboarding](README.md#try-a-synthetic-account) to verify login, refresh, trace, order consent, SSE and restart persistence. Test fresh evaluator issuance, missing-bearer rejection, authenticated MCP discovery and an eligible search from outside the host. Confirm proxy redaction and request limits before public access, especially for unauthenticated evaluator issuance and model usage.

## Publication review

The prior evaluation used a checksum-verified supplied ZIP and cached dependency installation in a fresh clone. Verify cold dependency installation and the download URL on the chosen host. The tracked template is blank. Publish only reviewed Git contents. Commit author and committer emails are part of Git history and can become public. A private relay address for future commits leaves old metadata intact. Review exposure before publication. No history was rewritten.

Public hosting, public repository access, external verification and final submission remain pending authorization.
