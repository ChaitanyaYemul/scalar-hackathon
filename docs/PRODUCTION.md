# PaaniBaari production app

The production app uses one Expo codebase for Android, iOS and web. Its public API is a single Deno function in Supabase. Supabase Cloud PostgreSQL stores accounts, schedules, releases, confirmations, incidents and audit events. The production database begins empty.

## Run the app locally

1. Install Node and run `npm ci` from `mobile/`.
2. Copy `mobile/.env.example` to `mobile/.env` and set `EXPO_PUBLIC_API_URL` to the public function URL.
3. Run `npm run web`. Add the web development URL shown by Expo to `ALLOWED_ORIGINS` on the function.
4. For native voice recognition, build and run with `npx expo run:android` or `npx expo run:ios`. The speech recognition module needs a native build. It is unavailable in Expo Go. Test iOS on macOS with Xcode and a real device.

On web, open the app over HTTPS or localhost. Web speech depends on browser support, microphone permission and the browser recognition service. Native recognition and spoken playback depend on device language support. Spoken confirmations have accessible touch alternatives.

### Run the backend locally

Start Docker, then run `supabase start` from the repository root. The local CLI applies the PostgreSQL migration and serves the function at `http://localhost:54321/functions/v1/paanibaari-api`. Set that URL in `mobile/.env` before starting Expo.

For local signup and password reset, create the ignored file `supabase/functions/.env` before starting Supabase. Set `JWT_SECRET` to a randomly generated secret of at least 32 bytes, set `ALLOWED_ORIGINS=http://localhost:8081,http://127.0.0.1:8081`, and set `PAANIBAARI_LOCAL_MAIL=1`. Open the captured messages at [http://localhost:54324](http://localhost:54324). The local mail option sends OTPs only to the Mailpit container and requires a local Supabase gateway URL. Leave it unset when deploying.

## Set up Supabase and email

Create a Supabase project, then run these commands from the repository root with the Supabase CLI signed in.

```sh
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase secrets set --env-file /path/to/private/paanibaari.env
supabase functions deploy paanibaari-api
```

The function config disables the gateway’s Supabase JWT verification because the function validates its own signed JWT and checks the stored session and role on each authenticated request. Keep the standard Supabase service-role environment variables available to the function and set these function secrets in a private file outside the repository.

| Variable | Value |
| --- | --- |
| `JWT_SECRET` | Random secret with at least 32 bytes. Rotating it invalidates current sessions and outstanding codes. |
| `ALLOWED_ORIGINS` | Comma-separated exact web origins, including the deployed Vercel domain. |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` | Brevo credentials and a verified sender address. |
| `RESEND_API_KEY`, `RESEND_SENDER_EMAIL` | Resend credentials and a verified sender address. |
| `SCHEDULER_SECRET` | Separate random secret with at least 32 bytes for the scheduled job. |
| `ESCALATION_SECONDS` | Delay after a negative receipt report. Defaults to 1800 seconds. |
| `VOICE_PROVIDER` | Set to `twilio` for phone calls. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Twilio account, webhook signing credential and enabled phone number. |
| `VOICE_WEBHOOK_BASE` | Exact public function URL, ending in `/functions/v1/paanibaari-api`. |
| `TWILIO_MARATHI_VOICE` | Optional voice identifier verified with the provider for Marathi. Hindi is used for Marathi phone accounts when no Marathi voice is configured. |

Configure at least one email provider. Signup, resend and password reset fail when email is unavailable. Accounts require an actual uploaded JPEG and the original signup password when redeeming the email code. Codes expire in ten minutes and are never returned in API responses.

## Create the first administrator

Register the intended administrator through the app and verify their email. In the Supabase SQL editor, run the following with that exact email address.

```sql
update public.users
set role = 'ADMIN'
where email = 'replace-with-your-verified-email'
  and verified_at is not null
  and suspended_at is null
returning id;
```

Expect one returned row. Sign in again, promote a verified account to coordinator, then have that coordinator create a group, a channel, and consecutive turns for two enrolled farmers.

## Schedule escalation and calls

Configure Supabase Cron with an HTTP job every minute. Store the URL and scheduler secret in Vault, then send a POST request to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/paanibaari-api/internal/tick`, with header `X-Scheduler-Secret` set to the secret from Vault. The same job escalates overdue incidents and processes queued calls. Escalation and app notifications work with the phone provider disabled.

For Twilio, set the number’s incoming call webhook to POST to `VOICE_WEBHOOK_BASE/voice/twilio/inbound`. Confirm that the account and number can place calls to the intended destinations. The inbound leg gives a generic response and calls the ownership-verified number back before discussing records. Administrators record phone ownership verification after checking the farmer’s control of the number. Editing the number clears that verification. Outgoing calls offer spoken and keypad confirmation, and callbacks must carry a valid provider signature. The function keeps separate timestamps for release and receipt. Resolving an incident cannot mark water as received.

If the provider rejects a call, the scheduler can try it again. A timeout leaves the notification in `SENDING` so a later job does not place a second call automatically. Check the provider call logs before retrying a notification in this state.

## Deploy the web app

Set the Vercel project root to `mobile/` and configure `EXPO_PUBLIC_API_URL` for the Production environment. Add the resulting HTTPS origin to the Supabase function’s allowed origins.

```sh
cd mobile
npm ci
npm run build:web
vercel deploy --prod --yes
```

The build emits `mobile/dist-web` with a manifest, icons and an application-shell service worker. The service worker does not cache account records or queue handover mutations. Keep internet access available for live voice services and server confirmations.

## Verify the hosted release

- Open the hosted app at 360×740, 390×844, 768×1024 and 1440×900. Check navigation, the install prompt and horizontal overflow.
- Register real pilot accounts. Verify live code delivery, invalid and expired code handling, reset, logout and denied admin access from a farmer account.
- Schedule two consecutive turns. Start the first, confirm a release, confirm a negative receipt, and record the releasing farmer’s separate flow report. Confirm that the cron job escalates the incident. Verify a later receipt through the recipient’s account.
- Call through the configured provider in every supported language. Verify the callback, keypad confirmation, spoken readback and signed webhook. Confirm phone ownership before enabling calls for real farmers.
- Use the Supabase and Vercel logs to check the preceding flows for provider, API and client errors.

## Local checks

Run the function type check and multilingual voice intent tests with Deno.

```sh
deno check supabase/functions/paanibaari-api/index.ts
deno test --allow-env supabase/functions/paanibaari-api
```

The web export smoke test is in `mobile/scripts/verify-export.cjs`. Build first, then make `playwright-core` available to the script and set `CHROME_EXECUTABLE` to the path of a local Chrome installation. Set `PLAYWRIGHT_MODULE` to the absolute module path if it is installed outside `mobile/node_modules`. The smoke test uses a disposable browser profile and serves the export over loopback. It checks the manifest and icon sizes, the sign-in and signup layouts and the offline shell.

After applying the migration to a local Supabase database, run the transactional workflow tests against it. Fixtures roll back.

```sh
psql 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -v ON_ERROR_STOP=1 -f supabase/tests/workflow.sql
```
