# Dashboard revision
- Add/remove restaurant-scoped tables without deleting billing history; block removal while occupied.
- Add one-day Nepal-time sales reporting.
- Start sessions in a valid restaurant; retain membership switching, remove shortcut restaurant creation.
- Verify with temporary database and browser before applying additive live migration.

Verified: 21 API tests pass; typecheck, build, and lint pass. Isolated browser QA verified table management, one-day boundaries, membership switching, signup and direct sign-in. Live migration 0005 applied; direct sign-in and anonymous endpoint guards verified on the live preview.

## Manual bank QR subscription
- Backfill existing tenants as grandfathered; new tenants have no dashboard access until verified approval.
- Owner-only payment submission and status; separate password + TOTP platform reviewer workspace.
- Version plan settings, snapshot price when submitting, and prevent duplicate verified bank references at the database layer.
- Audit approvals, rejections, access terminations, and plan changes. Verify on SQLite before live migration.

Verified: isolated browser flow covered owner signup/lock, reviewer role plus enrollment and MFA, QR upload/price change, bank reference approval, and termination with immediate API denial. Service tests covered reference replay, annual renewal/expiry, authenticator replay/session isolation/rate limit and QR validation. TTY provisioning and disable passed against an isolated database. Live migration 0006 applied: both existing restaurants grandfathered, initial NPR 10,000 with no QR or recipient, no production reviewer enrolled. Legacy login, public read endpoints, protected endpoint access and origin/body-size guards verified on live preview.

## Platform directory and storefront separation
- Private reviewer-only directory of every signup; separate payments and status history, plus links from each restaurant to its own payment history.
- Per-restaurant customer menu, checkout and cart. Keep signups locked until existing verified-payment approval; maintain MFA and the legacy storefront.

Verified: live route and anonymous access checks, live legacy sign-in, 25 API tests, typecheck, lint, and build. Isolated browser verified all-signup directory, owner denial, payment approvals/rejections and filtered history, scoped customer menus/carts/checkout, rejection of cross-tenant orders, and termination blocking customer/admin access without affecting other restaurants.

## Optional MongoDB backend (implemented, not enabled)
- Turso remains selected by default. No root configuration change, production migration, dual writes, or data copy.
- Native MongoDB collections and Better Auth adapter use the selected database, with idempotent index/plan initialization, transactional updates, snapshot preservation, tenant checks, and durable form/auth rate limits.
- Documented manual opt-in, fresh signup/reviewer setup, switching back, and disposable replica-set tests in README.

Verified: 30 database and service tests passed against SQLite and a disposable MongoDB 8.0 replica set. Isolated browser flows exercised signup, access controls, MFA, payment approval and immediate access termination on both backends. Typecheck, lint, and build passed. The live Turso preview returned 401 for all 40 protected procedures and 200 for its five public read procedures and health endpoint.

## Platform owner setup and account settings
- Use an expiring, single-use browser invitation for the requested owner email, without writing a reusable password or elevating an existing restaurant account.
- Keep authenticator MFA, make the post-sign-in landing explicit, and allow credential changes after MFA and current-password confirmation.

Verified: isolated browser runs on SQLite and MongoDB completed single-use setup, MFA, landing on All restaurants, credential rotation and revocation across sessions. Lint, build, typecheck, and regression tests passed. Live Turso returned 401 for all 41 protected procedures and 403 for an invalid invitation. Requested email is already a restaurant owner with two memberships; no live invitation was issued or account changed for that email.

## Sitewide visual refresh
- Apply Inter, a light blue/white palette, and accessible raised/inset treatments to the public site, restaurant dashboard, and platform owner area. No auth or data changes.

Verified: lint, typecheck, and production build passed. Chrome checks at 1440px and 360px confirmed the Inter font loaded, raised panels rendered, and tested pages had no horizontal overflow. Exercised storefront cart and checkout without placing an order; exercised staff navigation and platform sign-in, MFA, and account navigation on isolated SQLite. The preview health endpoint returned 200, and all 41 protected RPC procedures returned 401 without a session.

## Dedicated owner site (staged)
- Build and mount restaurant and platform surfaces by deployment config, not request input. Keep existing live `combined` mode until the independent console origin can be set up.
- Share the existing database and reviewer enrollment key; use a separate console cookie namespace and signing key. Keep invite enrollment and MFA. Never deploy a password from chat.
- Runable rejected a second managed site in this chat. Next: provision the console preview in a separate chat, verify it against the shared backend, then rebuild/restart the current preview in `restaurant` mode.

Verified: both production bundles built with only their corresponding route chunk. Isolated Chromium exercised both sites in the same browser, including owner MFA and console tabs, staff sign-in, and wrong-site pages. The automated split-origin test verified cookie and role isolation, single-use enrollment and payment approval across sites on one database. Lint, typecheck, build and all 32 tests passed including the disposable MongoDB regression suite. The existing combined HTTPS preview serves health and setup; reviewer APIs still require a session. No production data was written for the split.
