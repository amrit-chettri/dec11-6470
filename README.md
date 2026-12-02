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

### Dine-in table payments

- Owners can open **Add payment QR** beneath **Sales reports** to upload a restaurant bank or wallet QR and confirm the recipient name. This QR is separate from the platform subscription QR. Scan the saved preview to verify the recipient before directing customers to use it.
- Customers can submit multiple orders at one table, then use **Return to table bill** on the menu in the same browser tab. **Finalize table bill** combines all non-cancelled orders, discounts and tax, locks the amount, and reveals the QR (or **Pay at the counter** if none is set). Takeaway is unchanged.
- Staff still verify payment manually and close the session under **Tables & Bills**. Finalization blocks new orders, cancellations and discount changes for that session, but kitchen status updates can continue. Replacing or removing the active QR does not change a finalized bill. Bills store a tenant-scoped version reference, not a copy of the QR image. Saving the same recipient and image reuses the existing version.

### Data and deployment notes

- **Turso is the default.** `DATABASE_BACKEND=turso` (or leaving `DATABASE_BACKEND` unset) uses the existing `DATABASE_URL` and `DATABASE_AUTH_TOKEN`. A MongoDB URI alone has no effect.
- Apply migrations with `bun run db:migrate` from `packages/web`. Some migrations are hand-written and are newer than the Drizzle snapshot; reconcile the snapshot before using `db:generate`. Do not use `db:push` against the live database as a substitute for migrations.
- Legacy rows and administrator memberships were assigned to restaurant `1`. Some legacy tenant columns retain `DEFAULT 1` and lack database-level foreign keys because they were added in place. Always include the tenant ID in app queries and writes. Order lines additionally have a database trigger requiring their restaurant to match the parent order.
- In Turso mode, recovery, registration and sign-in rate limits are per-process. In MongoDB mode, they are shared via MongoDB. Phone sign-in uses a password, not ownership verification by SMS.

### Optional MongoDB backend

Switching the selector by itself does not copy data, and the app does not dual-write. Each server process uses one backend for all app records: users, credentials, sessions, recovery answers, restaurants, memberships, menus, settings, orders, tables, bills, subscriptions, reviewer enrollment, verification grants, payment QR/plan, and audit history. Selecting MongoDB starts a separate database with no restaurant, user, or reviewer accounts; only the default annual plan is initialized (NPR 10,000, QR and recipient unset). Existing Turso data stays in Turso.

1. Prepare a dedicated MongoDB database on Atlas or a replica set/sharded cluster with transactions. MongoDB 8.0 was used for verification. A standalone `mongod` is not supported. Give the app database-scoped privileges for initialization and runtime; do not expose the URI in browser variables, source control, or logs.
2. When you intentionally want to switch, add these to the **root `.env`**. Leave the existing Turso credentials in place. If `PUBLIC_RESTAURANT_ID` points at a legacy Turso tenant, unset it or change it to the intended MongoDB tenant after signup.

   ```dotenv
   DATABASE_BACKEND=mongodb
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/
   MONGODB_DATABASE=himalayan_kitchen
   ```

3. From `packages/web`, run `bun run db:mongo:init` once, then restart the web process. The command is idempotent and does not change the selected backend, existing records, or Turso. A bad config, failed connection, or missing MongoDB initialization causes startup to fail rather than fall back to Turso. The Drizzle migration and legacy seed commands are Turso-only. The current MongoDB runtime uses storage schema v2; a v1 database must be kept on its original application revision until migrated. Do not reinitialize a v1 source in place.
4. For a fresh installation, provision a new reviewer privately using the command below. To carry existing users, settings, and restaurant history over, follow the migration procedure instead. Don't run different backends across replicas serving the same site.

**One-time Turso migration to an initialized, unused MongoDB database:** Keep both connection configurations and the original `BETTER_AUTH_SECRET` in root `.env`. Stop all app processes writing to either database. From `packages/web`, run `bun run db:mongo:migrate-turso --source-quiesced`. It refuses to overwrite existing MongoDB app data and copies and verifies the snapshot in one MongoDB transaction. It preserves user IDs, password hashes, encrypted authenticator enrollment, plan settings, restaurant data, and payment history. Sessions, verification tokens, and MFA grants are not copied; users sign in again. Review the command output before setting `DATABASE_BACKEND=mongodb` and restarting. Leave Turso untouched as the pre-cutover snapshot. Switching back to Turso does not replay MongoDB activity; reconcile any new writes first.

#### Move a live MongoDB database to Turso

1. Provision a **new, empty, dedicated Turso database** and a write-capable token. Put these in the private root `.env` as `MIGRATION_TURSO_URL` and `MIGRATION_TURSO_AUTH_TOKEN`. Keep the original `BETTER_AUTH_SECRET`, `HK_PLATFORM_AUTH_SECRET` (if set), live Mongo connection, and existing Turso config unchanged. `.env` is ignored; only `.env.template` is tracked. Never put live values into the template or into transcripts.
2. Rehearse on disposable databases. Take a source backup, verify the migration host can access MongoDB and Turso, and stop **every** app or job writing to the source or target before the final migration. Keep MongoDB frozen until the new release is ready. Do not configure the app to use the target before verification.
3. From `packages/web`, run `bun run db:turso:migrate-mongo --source-quiesced` using the new release. The command accepts MongoDB v1 and v2, refuses a nonempty target, copies in bounded batches, and verifies per-table contents, IDs and sequence high-water marks, tenant relationships, and reviewer MFA against the existing secret. It does not modify MongoDB. Unexpected source collections or fields block cutover rather than being silently discarded. Transient sign-in sessions, short-lived verification records, MFA grants, and rate-limit buckets are intentionally excluded: people sign in again, then reviewers verify MFA again. Customer details live with orders; the app has no standalone inventory collection in its schema, and preserves menu availability. Legacy QR images are deduplicated in Turso without changing finalized bills. While both sides are still quiesced, add `--verify-only` to repeat the comparison without writing anything.
4. On any error, do **not** switch backends or serve the partially populated target. Retry with a new empty target after fixing the issue. On success, save the existing configuration privately for rollback, promote the new Turso credentials to `DATABASE_URL` and `DATABASE_AUTH_TOKEN`, set `DATABASE_BACKEND=turso`, and deploy the new release to **all** app processes. Check public restaurant/menu access, phone sign-in for owners and staff, reviewer login plus MFA, and the restaurant directory before ending maintenance.
5. Keep MongoDB as an untouched rollback snapshot. Before any live Turso writes, rollback means running the **old app revision** with the **old configuration**. After Turso writes begin, simply switching back to MongoDB would lose those writes; reconcile the data first. Routine SQL migrations must never be pointed at the old Turso snapshot.

From `packages/web`, use a **disposable** replica set to run the integration tests. The test creates and removes a randomly named test database:

```sh
MONGO_TEST_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' bun test src/api/database/mongo.integration.test.ts
```

MongoDB writes use transactions and a shared write fence to give cross-collection updates the same ordering as the existing SQLite writer. Benchmark write throughput for your deployment rather than assuming it matches Turso. Browser carts remain local to the browser by design, not stored server-side.

### Annual access and bank QR review

- Migration `0006_manual_billing` preserves access for restaurants already in the database. New restaurants are locked until approval. Their owners can sign in, switch restaurants, and open `/admin/billing`; staff cannot see or submit payment details. Public menu and checkout are also locked if the selected public restaurant is unpaid, expired, or terminated.
- The initial annual price is **NPR 10,000**. The QR and recipient are deliberately unset at installation. The reviewer can set the price and upload or replace a bank QR (PNG/JPEG) and its recipient name at `/platform/review`. Until then, owners have no payment instructions and cannot submit transaction IDs. After saving a QR, scan the displayed image to verify the bank recipient before directing owners to pay.
- Confirm the actual incoming credit in the receiving bank account, then enter the bank's transaction ID and amount in the review panel. Do not approve from a message, screenshot, or receipt alone. Each verified transaction ID can be credited only once. Rejections require an owner-visible reason. Termination immediately blocks access and closes any pending request without deleting restaurant data or issuing a refund.
- The annual term starts at approval, or at the end of the current paid term for early renewals. Price and QR edits apply to new submissions; pending requests keep their submitted price. Coordinate changes with owners who may already have paid but not submitted. If their page was stale, resolve the bank credit with them before asking for any new payment. This is a manual workflow; there is no bank integration, automatic refund, recurring debit, or separate bank transfer instruction.
- Submission, approval, rejection, termination, and plan changes are recorded in `billing_audit`. Restrict database access and backup access to trusted operators. Do not disclose bank references, reviewer credentials, or authenticator keys in support messages or logs.

**Reviewer enrollment:** After applying Turso migrations or initializing MongoDB, run the command privately from `packages/web` on a trusted terminal with the intended environment configured. No reviewer is created by migration or public signup.

```sh
bun run provision:reviewer --invite reviewer@example.com
bun run provision:reviewer reviewer@example.com # Terminal enrollment alternative
bun run provision:reviewer --disable reviewer@example.com
```

For browser enrollment, share the setup code privately with the intended owner. It expires after 24 hours and is single-use; running `--invite` again replaces any outstanding code for that email. Enter it at `/platform/setup`, choose a password and add the displayed key to an authenticator. Use a dedicated, previously unused email address and a unique password (at least 16 characters). Add the displayed setup key to a TOTP authenticator (6 digits, 30 seconds) and confirm the current code. The reviewer signs in at `/platform/restaurants` and completes MFA; review access is linked to that login session and expires after ten minutes. Use HTTPS outside local development. Keep the authenticator on a separate trusted device. The CLI's `--disable` command revokes review access and sessions. If the authenticator is lost or compromised, disable the account and provision a replacement with a new email. Plan re-enrollment when rotating `BETTER_AUTH_SECRET`, which also protects stored authenticator seeds. Password and authenticator checks reduce risk, but do not eliminate phishing, device compromise, or mistakes in manual bank reconciliation.

### Platform console and customer links

- **Platform owner sign-in** on the staff login page opens `/platform/restaurants`. A dedicated, enrolled reviewer account with MFA is required; restaurant owners and staff cannot read platform data. After MFA, the **Account settings** tab lets the owner change their sign-in email or password by confirming their current password. Saving revokes all sessions and leaves the authenticator unchanged. The directory lists every restaurant, including signups with no payment yet. `/platform/payments` lists payment requests, with status filters and restaurant-specific history linked from the directory. Approve or reject pending payments there; a signup never unlocks without a verified bank credit.
- In a restaurant dashboard, **Customer menu** opens `/r/:restaurantId/menu`. Share that link with customers. Its menu, checkout, tables, orders and cart use that restaurant only, and server checks block unpaid, expired and terminated restaurants. The original `/menu` and `/checkout` still serve the configured default restaurant. A customer link is public, not a staff or reviewer login.

### Two-origin deployment and cutover

Build and run **the same source** independently at two HTTPS origins. Use each project's assigned web port. Runable supports only one managed app preview per chat; create the console app in a separate chat. Preserve the destination project's managed files, ports and application ID when transferring the shared source. Don't publish .env files or send secrets in chat.

| Setting | Customer and staff site | Owner console |
|---|---|---|
| `HK_WEB_SURFACE` | `restaurant` | `platform` |
| `WEBSITE_URL` | Exact restaurant HTTPS origin | Exact console HTTPS origin |
| Database configuration | Selected live backend and connection settings | Same selected backend and connection settings |
| `BETTER_AUTH_SECRET` | Existing key | The **same** existing key (for invite/TOTP encryption) |
| `HK_PLATFORM_AUTH_SECRET` | Unset | A **different** cryptographically random key (at least 32 characters) |

1. Configure each deployment's private root `.env`. Build (`bun run build`) and restart using the same surface setting. Don't reuse a frontend build from the other surface. For local integration tests, loopback HTTP is allowed. The proxy must preserve the external request authority; the API rejects mismatched hosts and cross-origin credential requests. Do not expose the internal origin directly.
2. Bring up the new console **before** switching the restaurant. Open the console directly in a top-level browser tab at `/platform/restaurants`; strict host-only console cookies may not work embedded in another site. For new enrollment, use `/platform/setup` at the **new** address and the same unused, unexpired code. Moving to the new console does not invalidate the code or change an enrolled password or authenticator, but platform owners must sign in and verify MFA there again.
3. Once console access is verified, switch the old site from temporary `combined` to `restaurant`, rebuild and restart. Staff cookies retain their existing name and signing key. Verify the staff login has no owner option, `/platform/*` shows no owner pages, and restaurant `/api/rpc/review/*` returns 404. On the console origin restaurant dashboards and APIs are absent; protected owner data still requires an enrolled account and current authenticator grant. No schema changes are required. Do not leave a separate combined deployment running after successful cutover.
4. An unlisted URL is not a network access restriction. Add a separate identity-aware access policy at the console HTTPS edge if the sign-in page itself must be private. Keep the app's role validation and MFA even behind that edge.

Split-origin regression tests: `bun test tests/surface.test.ts` from `packages/web`. Tests start independent processes against one disposable SQLite database and exercise invite/MFA, wrong-role sign-ins, origin and cookie isolation, the route boundaries, and payment approval across both sites.
