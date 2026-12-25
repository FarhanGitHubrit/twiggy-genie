# AI usage log

## Phase 7B · 2026-12-25

Codex reviewed the existing voice implementation and partial edits, extended Hindi and Hinglish parsing and the Gemini prompt, added regression tests, and prepared the documentation. The application keeps placement outside Gemini's function declarations. Consent is checked against the original message.

One live gemini-3.5-flash-lite smoke scenario used the supplied catalog, an in-memory database, loopback MCP and a fresh Delhi evaluator with nonveg profile, no saved exclusions and ₹1,500 budget. The evaluator meter paced starts at 8 RPM. Both model requests returned HTTP 200.

> Mujhe do plate veg paneer order kar do, 800 रुपये तक, bina moongfali. Sabse sasta matching dish chuno.

The observed MCP sequence was view_cart, search_restaurants, add_to_cart, preview_order, then view_cart on the conditional reply. Search used q paneer, diet veg, allergens [peanut] and max_price 400. The edit used returned ID D0802, mode set, quantity 2, max_total 800, diet veg and allergens [peanut]. Preview showed ₹368. The reply “haan agar kal aaye” yielded clarification. There were zero place_order calls and zero database orders. This was a targeted check of arguments and consent, with no full evaluation rerun or global cheapest-price audit.

The TypeScript build passed and 57/57 automated tests passed with no skips. Three simulated speech tests used browser API doubles. The user previously verified microphone transcription and speech playback manually in Chrome. Codex did not repeat the physical device check.
