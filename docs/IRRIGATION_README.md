# PaaniBaari

The Expo mobile app and production PWA use Supabase. Start with the [production setup and deployment guide](PRODUCTION.md) and [implementation plan](../PRODUCTION_PLAN.md). The Docker instructions below are for the standalone hackathon demo.

PaaniBaari is a voice-first irrigation handover and reconciliation prototype for farmers sharing a channel. It records three distinct events: **scheduled turn**, **reported water release**, and **recipient-confirmed receipt**. A release never implies that water reached the next field.

All people, schedules, messages, and activity seeded by the application are fictional demonstration data. Profile switching is provided for judges and is not authentication or production identity verification.

## Start the demo

Requirements: Docker Desktop with Docker Compose, a modern browser, and a microphone. No `.env` file, API key, external database, or account is required.

```sh
docker compose -p paanibaari-irrigation -f compose.irrigation.yml up --build
```

Open [http://localhost:3001](http://localhost:3001). The UI is served by the frontend container and forwards `/api` requests to FastAPI on the same origin. SQLite is stored in the named `paanibaari-data` volume. Stop with `Ctrl+C`; use `docker compose -p paanibaari-irrigation -f compose.irrigation.yml down` to remove containers while preserving saved records. `docker compose -p paanibaari-irrigation -f compose.irrigation.yml down -v` removes the demo database.

Optional: copy `.env.example` to `.env` to tune the accelerated escalation window (`ESCALATION_AFTER_SECONDS`, default 120 seconds). The coordinator dashboard checks overdue unresolved reports and records an escalation. This short window is for a live demonstration and is not an operational irrigation policy.

## Three-minute demonstration

See [docs/DEMO.md](DEMO.md) for the timed run. In brief: use Suresh’s microphone to report releasing water for Ramesh, approve the spoken read-back, switch to Ramesh and answer the clearly marked simulated incoming call, first report that water has **not** arrived, then confirm that negative report. Observe the unresolved report in the coordinator view, record Suresh’s separate flow report, and have Ramesh confirm receipt only when ready. Reset the fictional scenario with **Reset demo** after browser confirmation.

## Features

- Real browser microphone recognition through SpeechRecognition / webkitSpeechRecognition, with a separately labelled transcript tester for debugging.
- Spoken read-backs through browser speech synthesis; language selection follows the current demo profile.
- Marathi, Hindi, English, and common mixed-language phrase matching for status, release, positive receipt, negative receipt, and contextual yes/no.
- Backend confirmation contexts; no record mutation from silence, unclear input, or an unconfirmed release/receipt.
- Server-side sequence and actor checks, SQLite persistence, idempotent pending handover prevention, audit events, notifications, unresolved reports, and coordinator escalation.
- Separate farmer and coordinator views. The incoming “call” is a simulated in-app notification, while speech input and spoken output use browser capabilities.
- No LLM, paid API, or external service is required by the application backend.

## Architecture

- `frontend/`: React, TypeScript, Tailwind CSS, responsive farmer and coordinator interface, Vite build, and Nginx same-origin reverse proxy.
- `backend/`: FastAPI, custom deterministic intent matching, transactional SQLite operations, and demo API.
- `docker-compose.yml`: health-checked services and named persistent SQLite volume.

Primary API endpoints: `/api/health`, `/api/farmers`, `/api/schedules`, `/api/overview`, `/api/notifications`, `/api/history`, `/api/escalations`, `/api/voice` (including contextual spoken confirmations), `/api/handover/flow`, `/api/escalate`, and `/api/reset`.

## Run backend tests locally

```sh
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
pytest -q
```

The tests use a temporary SQLite file. They cover seeded initialization, release and receipt distinction, negative receipt, out-of-order recipient rejection, unauthorized receipt, duplicate prevention, multilingual and negated phrases, ambiguity, escalation, and resolution.

## Speech, browser, and privacy limitations

Speech recognition availability and language quality depend on the browser, operating system, connection, microphone permission, and installed speech service. Chromium-based browsers such as recent Chrome and Edge are the intended demo environment; Safari and Firefox may not expose the same recognition API. Recognition commonly needs an internet connection and may send audio to the browser vendor’s speech service. This prototype sends the resulting text to its own API and does not save raw audio. Browser speech synthesis uses available local/browser voices; a Marathi or Hindi voice might not be installed. The UI reports unsupported recognition, denied microphone access, missing voice support, and API errors instead of claiming a successful save. Accent coverage, noise cancellation, offline recognition, and regional-language accuracy are not guaranteed.

## Microphone troubleshooting

On the computer running Docker, open [http://localhost:3001](http://localhost:3001) in desktop Google Chrome. When prompted, allow microphone access for the site. Tap **Tap to speak**, wait for **Listening…**, and speak in the selected **Microphone language**. For a quick check, select English, ask “When is my turn?” and look for your words under **You said** and your time slot in the reply.

- If access is blocked, check the site permission in your browser and your operating system’s microphone permissions.
- If the browser cannot open a microphone, check the device connection and the input selected in your browser.
- If the speech service is unavailable, check your internet connection and try desktop Google Chrome.
- For a second device, serve PaaniBaari over HTTPS. Plain HTTP on a local network IP does not provide the secure context required by the microphone control.

## Public submission hygiene

The repository contains no credential requirement. `.env` and local database files are ignored; `.env.example` contains only a non-secret demo setting. Demo data is fictional. See [docs/IDEATION.md](IDEATION.md), [docs/DEPENDENCIES.md](DEPENDENCIES.md), [docs/PITCH.md](PITCH.md), and [docs/TEST_REPORT.md](TEST_REPORT.md).
