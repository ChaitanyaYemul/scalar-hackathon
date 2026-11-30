# Nearby Help project rules

- Build around finding local services by voice and letting providers manage their listings and requests.
- Use real recorded speech and show the transcript when available. Preserve a text path for browsers with limited speech support.
- Ground answers about providers in stored records. Mark sample listings as fictional and avoid inventing availability or prices.
- Require a clear confirmation before sending a customer request. Validate ownership, retries and state transitions on the backend.
- Keep credentials optional for local use. Store credentials on the backend and never commit them.
- Preserve the earlier irrigation prototype and its data. Its separate Compose configuration serves port 3001.
- Keep the supported marketplace startup on port 3000 with `docker compose up --build`.
- Cover search interpretation and request transitions with tests, and report what was actually verified.
