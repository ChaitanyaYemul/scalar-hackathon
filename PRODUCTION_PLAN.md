# PaaniBaari production implementation

The shared brief adds an Expo universal app under `mobile/` and one Supabase Edge Function with a PostgreSQL migration under `supabase/`. The root Compose configuration serves the original fictional hackathon demo on localhost:3000. Deploy the Expo export and Supabase function as the production application.

1. Install the Expo project and create its native and PWA entry points.
2. Add a private database schema for authentication, channel membership, schedules, handovers, incidents, notifications and audit records. Put rate limits and state transitions in database transactions.
3. Connect signup, email verification, login, password reset and profile management. Use live Brevo or Resend credentials when available.
4. Implement role and channel scope checks for farmers, coordinators and administrators. Connect the three role interfaces to the API.
5. Connect spoken input to explicit confirmation, then save and notify the next participant. Integrate an optional telephone provider and authenticate its callbacks.
6. Build the PWA, check the migration and workflow, and document the deployment steps and remaining live checks.

Supabase, Vercel and email/telephone provider credentials are needed to verify hosted behavior. The production migration includes no seeded accounts or irrigation records.
