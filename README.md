# App template

Runable copies this Bun and Turborepo project into each new sandbox.

The root package commands are the external contract:

- `bun run dev` starts the web app.
- `bun run dev:desktop` and `bun run dev:mobile` start platform clients.
- `bun run build` builds every package.
- `bun run start` starts or restarts the production server.
- `bun run stop` stops the production server.
- `bun run lint` and `bun run typecheck` validate the project.
- The `db:generate`, `db:migrate`, and `db:push` commands manage the database.

Deployment tools depend on these command names. Their implementations may change, but the names must remain stable.

The web package owns the API, database, and shared web interface. The mobile package is an Expo client. The desktop package is an Electron shell around the web app. Services use the fixed ports defined in `__ports.cjs`, and the web health endpoint is `/api/health`.

Secrets belong in the root `.env` file. Browser values must use the `VITE_` prefix. Commands prefixed with `internal:` are for template maintenance.

## Himalayan Kitchen

- Staff sign in at `/admin/login` with a phone number and password. Existing email-only admins can select **Use email instead** and add a phone and both recovery answers from **My account**.
- `/admin/signup` creates an owner account and its restaurant. New restaurants require a separate owner account created through this full form. Sign-in opens the last selected restaurant (or defaults to an owned restaurant, then another membership). `/admin/restaurants` switches between existing memberships only.
- Admin requests use the active restaurant stored in the server session and recheck membership. Switching the active restaurant reloads the dashboard to discard old cached data. An already-open tab cannot submit changes against a different restaurant.
- The public site serves one restaurant: set `PUBLIC_RESTAURANT_ID` in the root `.env` to select it, or leave it unset to serve the oldest restaurant. Switching the admin dashboard does not change the public restaurant.
- **Tables & Bills** can add or remove table numbers per restaurant. Occupied tables must be closed first. Removed tables disappear from checkout but keep their billing history; adding the same number restores the table.
- **Today’s collection** in Sales Reports uses the Nepal calendar day and shows non-cancelled gross item sales, not payments received.
- Menu items do not have an image field. Prices are stored as integer paisa; past orders retain their original prices.

### Data and deployment notes

- Turso is the only implemented database backend. `MONGODB_URI` is not used. A MongoDB backend needs its own data access and authentication adapters, plus equivalent transaction and isolation tests.
- Apply migrations with `bun run db:migrate` from `packages/web`. Some migrations are hand-written and are newer than the Drizzle snapshot; reconcile the snapshot before using `db:generate`. Do not use `db:push` against the live database as a substitute for migrations.
- Legacy rows and administrator memberships were assigned to restaurant `1`. Some legacy tenant columns retain `DEFAULT 1` and lack database-level foreign keys because they were added in place. Always include the tenant ID in app queries and writes. Order lines additionally have a database trigger requiring their restaurant to match the parent order.
- Recovery and registration limits are per-process. In a multi-instance deployment, put shared limits at the ingress or use a shared rate-limit store. Phone sign-in uses a password, not ownership verification by SMS.

### Annual access and bank QR review

- Migration `0006_manual_billing` preserves access for restaurants already in the database. New restaurants are locked until approval. Their owners can sign in, switch restaurants, and open `/admin/billing`; staff cannot see or submit payment details. Public menu and checkout are also locked if the selected public restaurant is unpaid, expired, or terminated.
- The initial annual price is **NPR 10,000**. The QR and recipient are deliberately unset at installation. The reviewer can set the price and upload or replace a bank QR (PNG/JPEG) and its recipient name at `/platform/review`. Until then, owners have no payment instructions and cannot submit transaction IDs. After saving a QR, scan the displayed image to verify the bank recipient before directing owners to pay.
- Confirm the actual incoming credit in the receiving bank account, then enter the bank's transaction ID and amount in the review panel. Do not approve from a message, screenshot, or receipt alone. Each verified transaction ID can be credited only once. Rejections require an owner-visible reason. Termination immediately blocks access and closes any pending request without deleting restaurant data or issuing a refund.
- The annual term starts at approval, or at the end of the current paid term for early renewals. Price and QR edits apply to new submissions; pending requests keep their submitted price. Coordinate changes with owners who may already have paid but not submitted. If their page was stale, resolve the bank credit with them before asking for any new payment. This is a manual workflow; there is no bank integration, automatic refund, recurring debit, or separate bank transfer instruction.
- Submission, approval, rejection, termination, and plan changes are recorded in `billing_audit`. Restrict database access and backup access to trusted operators. Do not disclose bank references, reviewer credentials, or authenticator keys in support messages or logs.

**Reviewer enrollment:** After applying migrations, run the command privately from `packages/web` on a trusted terminal with the intended environment configured. No reviewer is created by migration or public signup.

```sh
bun run provision:reviewer reviewer@example.com
bun run provision:reviewer --disable reviewer@example.com
```

Use a dedicated, previously unused email address and a unique password (at least 16 characters). Add the displayed setup key to a TOTP authenticator (6 digits, 30 seconds) and confirm the current code. The reviewer signs in at `/platform/review` and completes MFA; review access is linked to that login session and expires after ten minutes. Use HTTPS outside local development. Keep the authenticator on a separate trusted device. The CLI's `--disable` command revokes review access and sessions. If the authenticator is lost or compromised, disable the account and provision a replacement with a new email. Plan re-enrollment when rotating `BETTER_AUTH_SECRET`, which also protects stored authenticator seeds. Password and authenticator checks reduce risk, but do not eliminate phishing, device compromise, or mistakes in manual bank reconciliation.
