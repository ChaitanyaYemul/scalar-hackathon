# Nearby Help

Nearby Help is a mobile-first marketplace for local services. Customers can ask for a tailor, cook, plumber, electrician or another service. Providers can list their work and respond to requests.

## Run locally

```sh
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). The directory includes 50 clearly marked fictional provider profiles in Pune. Explore them with **Browse 50 sample profiles**, or use **All services** to find shops and services such as bakeries, groceries, laundry, repair and tutoring. Use `MARKETPLACE_DEMO=0` to hide the sample profiles. Provider listings and service requests persist in SQLite.

Try “Find a tailor in Kothrud”, then “Which is cheaper?” or “Only show options under 200 rupees.” Choose a speaking language on the microphone panel. Use **Choose area** to enter a neighborhood or grant location access to rank listings by distance. Select a listing and confirm before sending a request. Demo requests stay in the demo.

Use **Offer a service** to publish or edit a listing and accept or decline incoming requests. Separate browser profiles can act as customer and provider during a local demo. Each browser keeps a randomly generated profile key. This local access model does not offer sign-in, account recovery or provider verification.

## Voice and optional cloud configuration

The app uses browser speech recognition and spoken playback. It remembers the service, area, budget and recent conversation. If you leave out an area, it can show listings across the directory and refine them when you provide a location. Hindi and Marathi voice support depends on the browser and installed voices. If a transcript stops partway through, you can edit the words in the text box. The headphone button can listen again after a spoken reply in browsers that allow it.

Set `GROQ_API_KEY` or `OPENAI_API_KEY` in the root `.env` to enable cloud transcription and general conversation. If both keys are configured, the app uses Groq. Cloud recordings are sent for transcription when the user selects the cloud recording button. Model requests can include the current message and recent turns so the assistant can answer follow-up questions. Marketplace listings, availability, prices and request confirmations use the directory under either model setting.

For general answers without a cloud key, start the optional local model and point the backend to it.

```sh
docker compose --profile local-ai up -d model
docker compose exec model ollama pull qwen2.5:1.5b
```

Set `MARKETPLACE_MODEL_URL=http://model:11434/v1/chat/completions` and `MARKETPLACE_LOCAL_MODEL=qwen2.5:1.5b` in the root `.env`, then restart the backend with `docker compose up -d --build backend`. A locally hosted larger model can be selected with the same settings. The small model is designed for low-memory computers and has limited knowledge. The browser still handles speech locally or through its speech service. Without a model connection, directory search and request management work, while general answers are limited.

## Deploy on Vercel

Import this repository with the project root set to the repository root. The root `vercel.json` builds the marketplace UI, and `app.py` serves it alongside the FastAPI routes. Connect a Supabase database through the [Vercel Marketplace integration](https://supabase.com/docs/guides/integrations/vercel-marketplace) and deploy after it adds `POSTGRES_URL` to the project. The app keeps marketplace tables in the `nearby_help` schema. For a different hosted Postgres setup, set `MARKETPLACE_POSTGRES_URL` in the Vercel project’s environment. The app creates its tables on startup and requires a durable database on Vercel.

For hosted general answers and cloud transcription, set `GROQ_API_KEY` as a sensitive Production variable in Vercel, then redeploy. Groq uses GPT-OSS 120B for replies and Whisper Large V3 Turbo for transcription. To change the Groq reply model, set `MARKETPLACE_GROQ_CHAT_MODEL`. If Groq is unconfigured, the app can use `OPENAI_API_KEY` instead. For general answers only, you can also set `MARKETPLACE_MODEL_URL` to a reachable OpenAI-compatible endpoint and `MARKETPLACE_LOCAL_MODEL` to its model name. A model running only in local Docker is unavailable to Vercel.

## Earlier irrigation project

Run `docker compose -p paanibaari-irrigation -f compose.irrigation.yml up --build` to open the irrigation prototype on port 3001. It uses the existing irrigation database volume. The original documentation is in [docs/IRRIGATION_README.md](docs/IRRIGATION_README.md).
