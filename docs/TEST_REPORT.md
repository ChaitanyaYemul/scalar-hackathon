# Test report

## Nearby Help

- The TypeScript check and Docker build passed. The running API returned 50 fictional provider profiles.
- Nine backend tests passed, covering search context, regional phrases, pricing, request permissions and retries, demo visibility, and the general conversation branch with a simulated model response.
- Chrome checks at 360px and 1440px verified the redesign, location mark, all 50 sample profiles and category search. The microphone and spoken playback still require a device check.

## Expo and Supabase production code

| Check | Result |
|---|---|
| Expo web export and PWA patch | Passed. The manifest, service worker and both icon dimensions were checked. |
| Expo Android and iOS bundle export | Passed for both platforms. Native installation and device permissions still require device checks. |
| Browser smoke test | Sign-in, signup, no horizontal overflow and offline app shell passed at 360×740, 390×844, 768×1024 and 1440×900 in headless Chrome. The smoke test uses the unsigned-in screens. |
| Deno type checking and tests | Passed. 23 tests covered multilingual intent recognition, role checks and JWT rejection. |
| PostgreSQL migration and workflow | Passed in a clean PGlite database with Supabase-style roles and the `btree_gist` extension. Checks covered empty initial accounts, overlap protection, release, duplicate confirmation, stale and unauthorized confirmation, negative receipt, classification, escalation, resolution, positive receipt, OTP cooldown and reset, and public access restrictions. |
| Local Expo and Supabase | Passed. Supabase applied the migration, Chrome rendered the Expo app and reached the local API, and a disposable account completed signup, email verification through the local Mailpit inbox, login and the farmer dashboard. |
| Hosted app, live email OTP, phone calls and physical microphone | Pending. These checks need a Supabase project, a Vercel deployment, configured providers and real devices. |

## Docker hackathon demo

## Automated checks

This report records checks run in the development environment and distinguishes completed checks from blocked runtime verification.

| Check | Result |
|---|---|
| `docker compose config` | Passed; Compose configuration parses and resolves services, volume, port, and health checks. |
| `npm ci` from the committed lockfile | Passed after allowing the package download. |
| `npm run build` | Passed after adding React type declarations and fixing strict TypeScript errors; Vite generated the production bundle. |
| Pytest backend workflow suite | Passed: `14 passed` in the backend container. |
| Docker Compose build / service startup | Passed: both images built and services started with health checks. |
| Frontend HTTP response on localhost:3000 | Passed: HTTP 200; served page title is “PaaniBaari — Irrigation handover”. |
| Same-origin API health and seeded profiles | Passed through port 3000: health `ok`, 4 demo profiles returned. |
| Browser rendering | Passed: Suresh’s farmer dashboard and the shared turn sequence rendered in Brave. |
| Real microphone and spoken response | Not manually tested; requires a supported browser, working microphone, permission, and suitable installed voices. |

## Acceptance coverage in the test suite

The executed suite covers clean fictional data seeding, valid release, independent receipt, negative receipt, out-of-order/invalid recipient, unauthorized receipt, duplicate prevention, spoken correction/cancellation, Marathi/Hindi/mixed phrases, negation, unclear input, confirmation timeout, timed escalation, resolution after escalation, reset, health, and persistence across API client restarts.

## Known limits

The phrase matcher is intentionally small and deterministic; it is not a full speech or language model and has not been field-validated. Browser recognition and voice inventory are not under application control. No physical water sensor or telephone network is connected. Profile switching is not authentication. SQLite and the demo channel are not production multi-tenant infrastructure.
