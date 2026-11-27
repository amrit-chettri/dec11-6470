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
