# Himalayan Kitchen — Design

## Direction
Warm, unfussy restaurant. Two surfaces: a public menu/checkout site and a staff dashboard
(Tables & Bills). The dashboard prioritises scanning: status colour first, numbers second.

## Palette (CSS variables in styles.css, mirrored as Tailwind tokens)
- Paper `#FBF6EE` — page background
- Ink `#2B1D14` — text, headings
- Ink muted `#6B5B4E` — secondary text
- Saffron `#C8702A` — primary accent, buttons, focus ring
- Chili `#9B2C2C` — destructive actions, errors
- Line `#E6DCCD` — borders, dividers
- Card `#FFFFFF`

Table status colours (fixed by the spec, used everywhere a table is shown):
- Available — green `#2F855A` (bg `#E6F4EC`)
- Occupied — red `#C53030` (bg `#FDECEC`)
- Reserved — orange `#DD6B20` (bg `#FDF0E4`)

## Typography
- Display: Fraunces (600/700) — page titles, restaurant name, bill header
- Body/UI: DM Sans (400/500/700) — everything else, tabular numerals for money
- Money and table numbers use `tabular-nums`.

## Layout and motion
- Public: generous spacing, max width 1100px, sticky top bar, cart bar at bottom.
- Admin: 240px fixed sidebar on desktop, collapses to a top bar on small screens.
- Tables grid: cards 2–5 columns by width. Card shows number, status pill, session number,
  start time, order count and running total.
- Motion: one staggered fade-up on the home page; no other animation except the polling
  indicator.

## Pages
Public: Home (`/`), Menu (`/menu`), Checkout (`/checkout`), Order placed (`/order/:id`).
Admin: Sign in (`/admin/login`), signup, password recovery, restaurant picker, My account, Overview, Orders, Tables & Bills (`/admin/tables`),
Table detail (`/admin/tables/:id`), Bill (`/admin/bills/:sessionId`), Menu management,
Sales reports, Settings.

## Rules
- Money is shown as `NPR 1,234.50`; stored as integer paisa.
- Reserved tables are disabled in the checkout picker.
- Closing a session requires a confirmation dialog.
- Anti-patterns avoided: purple gradients, identical rounded card grids, Inter/Roboto.
- Tables & Bills: compact add-table form above the grid; separated remove action with confirmation. Removed tables remain accessible for billing history.
- Sales reports: one-day collection is the default period, based on the Nepal calendar day.
- Sign-in opens the dashboard; the switcher lists memberships and links to full owner signup.
- Subscription access: a simple owner payment card shows the annual price, bank QR when configured, and review status. The separate platform review screen uses the existing saffron primary and chili destructive controls with explicit confirmations.
