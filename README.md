# Aktive

Aktive is a private task picker. Add tasks, give them weights from 0 to 999, then open a foil pack. Each slot is drawn independently, so the same task can appear more than once in a pack. Keep drawing until you select **End session**. Weight 0 leaves a task out of the draw. The task log records each card’s outcome without changing the task’s eligibility.

## Run locally

Use Node.js 22 or newer and run these commands from the repository.

```powershell
npm install
npm run cards:import -- "$env:USERPROFILE\Desktop\pmoncards"
npm run dev
```

Aktive opens in guest mode with data stored in the current browser. With Clerk configured, use **Sign in** in the sidebar to access an account. The guest deck stays on the current device. Both modes share the same task, pack, and completion rules.

Pass the original supplied card-back PNG as a second argument to `npm run cards:import` to include the face-down artwork. For example:

```powershell
npm run cards:import -- "$env:USERPROFILE\Desktop\pmoncards" "C:\path\to\card-back.png"
```

## Configure an authenticated Vercel preview

1. Create a Clerk application with email address and email verification code enabled. Disable password, email link, and other sign-in methods if the app should offer email-code sign-in exclusively.
2. Create a Neon database and apply `db/001_accounts.sql` in the Neon SQL Editor. Use a pooled connection string for `DATABASE_URL`.
3. Set the three variables in `.env.example` in Vercel’s Preview environment. For authenticated local development, use `.env.local`. Keep secrets in the environment.
4. Provide the imported `public/cards` directory to the approved preview build. The import verifies every source image against its SHA-256 checksum. The PNGs are ignored by Git because distribution clearance is still required for a production release.
5. Run `npm run typecheck`, `npm test`, and `npm run build`. Use the preview to verify the email code, signed-in add-to-done flow, and repeat it from two devices. Check a second account against the first account’s pack IDs and data.

The API takes the account owner from the Clerk session. PostgreSQL locks one row per account for each mutation so pack actions and their task changes commit together. Request IDs make retries safe. Completed packs keep the task name, draw weight, template, and outcome saved with each card.
