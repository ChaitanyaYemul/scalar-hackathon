# Dependencies, cost, and fallback

| Component | Use | Cost / availability risk | Fallback |
|---|---|---|---|
| Docker Compose | Local orchestration and SQLite volume | Docker Desktop/Engine must be installed; container image and package downloads need network during first build. | Install dependencies locally and run FastAPI/Vite during development. |
| Python, FastAPI, SQLite | API, business rules, and persistence | Open-source; SQLite is suitable for this single-process demo but does not establish multi-node production reliability. | Keep the API boundary and migrate storage only after deployment needs are known. |
| Node, React, TypeScript, Vite, Tailwind | Browser interface and build | Open-source; direct and transitive packages are pinned in `frontend/package-lock.json`; npm package download is required at image build. | Rebuild with `npm ci`; do not rely on CDN assets for core UI. |
| Browser SpeechRecognition | Live speech to text | Browser-specific, may be unavailable, online, or vendor-operated; recognition quality and language support vary. | Clear compatibility message and labelled transcript-testing interface for demo/debugging only. |
| Browser speechSynthesis | Spoken read-back | Available voice inventory varies; Marathi/Hindi voices may be absent. | Keep visible response text and disclose missing voice. |
| Nginx | Same-origin UI and `/api` reverse proxy | Open-source container image; first pull needs network. | Direct local Vite proxy in development. |

No paid LLM, SMS/telephony provider, weather service, sensor, or API credential is used. The incoming call is simulated and does not place a phone call. The app does not determine water movement physically.
