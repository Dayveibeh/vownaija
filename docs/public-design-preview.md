# Smitten design review preview

This branch preserves Smitten's current editorial homepage: its hero, Nigerian photography, wording, sections, navigation, illustrative wedding plan, marketplace and city discovery. The only homepage change is a moving service-category strip that keeps the original six services, icons and descriptions.

The branch is based on `payments/remove-escrow` (PR #23). Do not merge either branch into main without the owner's instruction. Payment logic, database schema, authentication and deployment configuration are unchanged.

## Review

- `/`: existing homepage structure and editorial stylesheet retained.
- `/#categories`: continuously moving categories in the existing design. Each category still applies the existing marketplace filter. Pause/Play controls are available; keyboard browsing switches to a normal list.
- Motion starts through CSS as soon as the page displays, including before React hydration. There is no animation-frame scroll loop or carousel dependency.
- Reduced-motion preferences default to a static category list. A deliberate Play click can enable this slider without changing system preferences. Visual repeats are excluded from the keyboard and screen-reader sequence.
- `/#featured`: existing marketplace cards and search behaviour retained.
- `/vendor/<existing-id>`: the separate preview retains the earlier adaptive portfolio, readable packages/reviews, missing-media fallback and focused enquiry panel improvements. These do not restyle the homepage.
- Existing authenticated customer, vendor and admin workspace layouts are unchanged.

## Boundaries

Existing vendor, favourites and enquiry endpoints are reused. No new reviews, prices, availability or verification claims are introduced. Profile enquiries requiring sign-in retain a tab-local draft for up to one hour and clear it after successful submission. Normal server validation remains authoritative.

## Validation

Production TypeScript and Next.js builds are checked. The initial profile/public-page work passed the existing vendor and direct-settlement payment regressions against isolated PostgreSQL and mocked providers.

The restored homepage is compared with its original source; only the category import and category rendering differ. The full original homepage render is used to check CSS motion before hydration, and the interactive slider is checked with the original icons/descriptions in a local browser harness. Live Vercel interaction still requires Vercel sign-in. Authenticated enquiry submission and real payments are outside the visual checks.
