# Himalayan Kitchen — Design

## Visual system
Airy blue and white throughout the web experience: customer storefront, staff dashboards, and platform owner screens. Use a powder-blue canvas (`#edf5ff`), near-white raised surfaces, deep navy ink (`#132841`), slate secondary text (`#4b607a`), and a strong blue primary (`#2052ad`). Burgundy/red is reserved for errors and destructive actions. Green, amber, and red status indicators remain recognizable and include text.

Soft neumorphism: cool lower shadows, white upper highlights, and lightly inset fields and selected navigation. Use visible borders, high-contrast text, and a blue keyboard focus outline; affordances must not depend on shadows alone. Print bills on flat white with no decorative shadows.

## Typography
Self-hosted Inter Variable, with a system fallback. 400 for descriptions, 550–600 for controls and labels, 650–750 for headings and totals. Large headings use tighter tracking; money remains tabular.

## Layout
- Public: spacious hero with an abstract Himalayan mountain illustration, raised menu sections and checkout cards; responsive sticky header and cart bar.
- Staff: raised, icon-led sidebar on desktop; horizontal navigation on mobile. Group metrics, forms and data in reusable surfaces.
- Platform: separate owner sign-in/setup and authenticator steps, a high-contrast console header, and a recessed navigation rail. Keep All restaurants first and Account settings separate.
- Shared sign-in screens: raised cards, inset fields, clear primary action. Honor reduced motion.

## Behavioral invariants
This redesign is frontend-only. Keep URLs, role gates, MFA, data, prices, cart/checkout behavior, billing/payment review, and printable receipts intact. Keep responsive layouts and meaningful table availability colors.
## Dine-in payment QR
Use the established blue/white card and button patterns. Restaurants manage their own QR in the owner workspace below Sales reports. The customer confirmation card offers a return to menu and an explicit finalization action; only the finalized bill displays payment instructions. Payment stays manual and is not part of the platform subscription workflow.

## Customer menu QR
Place the owner-only QR action beside the existing Customer menu link. Use the dashboard dialog and buttons around the preview, but keep the downloaded QR itself plain black on white with a full quiet zone and no logo, text or watermark.
