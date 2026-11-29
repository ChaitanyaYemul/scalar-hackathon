# Test report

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
