# PaaniBaari Project Rules

## Product purpose
PaaniBaari is a voice-first irrigation handover verification and reconciliation prototype for small-scale farmers sharing a channel in Maharashtra. Preserve the distinction between a scheduled turn, a reported release, and confirmed receipt. Do not turn it into a generic agriculture chatbot, weather app, or crop advice product.

## Product and engineering rules
- Prioritize the spoken, two-sided handover and failed-delivery reconciliation workflow.
- Persist authoritative schedule, release, receipt, notification, dispute, and audit data on the backend.
- Require explicit confirmation before recording a release or receipt. Negative receipt must never become success.
- Validate actor, recipient, sequence, state transitions, stale requests, and duplicates server-side.
- Identify all seeded people, schedules, notifications, and activity as fictional demonstration data.
- Profile switching is a demo convenience, not authentication.
- Keep the default app free of mandatory credentials, paid APIs, and external database services.
- Use React, TypeScript, Tailwind CSS, FastAPI, SQLite, Docker Compose, and pytest unless a concrete repository constraint requires a documented adjustment.
- Treat browser speech recognition limitations honestly; never substitute a canned transcript for microphone input.
- Use clear, high-contrast Marathi and Hindi labels, accessible controls, and large mobile touch targets.
- Never claim user research, market sizing, adoption, impact, or test results that have not been verified.

## Development workflow
- Keep original application code in this repository and avoid copying complete third-party projects or templates.
- Add tests for state transitions and intent handling; report actual executions and limitations accurately.
- The supported clean startup is `docker compose up --build` with the app on `http://localhost:3000`.
- Keep documentation in sync with implemented behavior, limitations, and demo steps.
