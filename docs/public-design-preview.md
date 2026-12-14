# Public design review preview

This branch refines the homepage/results and vendor profile before extending the design into authenticated workspaces. It is based on `payments/remove-escrow` (PR #23); the design changes do not modify payment, database, authentication or deployment configuration. Do not merge either branch into main without the owner's instruction.

## Review

- `/`: shorter homepage, existing Nigerian photography, shared wine/cream identity, explicit service/location/budget search.
- The service categories form a continuous horizontal slider. Hover, keyboard focus and manual browsing pause motion; an explicit Pause/Play control is available. Reduced-motion preferences show a static grid. Repeated visual items are excluded from the screen-reader and keyboard sequence.
- `/?location=Lagos#featured`: vendor results with removable applied filters, keyword search, shareable URL and browser Back support.
- `/vendor/<existing-id>`: adaptive one/two/three-file preview, readable packages/reviews, genuine media fallback, and focused enquiry panel.
- At narrow widths, the public navigation becomes a menu; vendor profiles get a bottom enquiry action and the form occupies the screen. Toasts clear that action.
- Unconnected showcase profiles explain their status instead of promising an enquiry can be delivered.
- No fabricated reviews, availability or portfolio work were added. Repeated sample vendor images and incomplete vendor biographies need owner/vendor content review.

## Functional boundaries

Existing vendor, favourite and enquiry endpoints are reused. Search only filters data returned by the current marketplace API; no new sort, availability or verification claims are introduced. A failed image produces a labelled neutral fallback, never another vendor's photograph.

An enquiry that requires sign-in retains its fields in tab-local session storage for up to one hour, reopens the correct vendor/package after sign-in, and removes its draft after successful submission. Normal authentication, access checks and server validation remain authoritative.

## Checks

- Production TypeScript and Next.js production build.
- Existing vendor API and direct-settlement payment regression suites against isolated PostgreSQL and mocked providers.
- Browser layout review of static renders from the implemented components at desktop and mobile widths, covering homepage/search, portfolio counts and enquiry fields. These use labelled fixtures with mocked account navigation; they do not verify hydrated search, saving or enquiry submission.
- The Vercel preview builds successfully and retains normal Vercel sign-in protection. Live browser interaction requires an authenticated Vercel session. Authenticated enquiry submission and real payments remain unverified.

The shared styles are scoped to `.smitten-public`; approved customer, vendor and admin workspace layouts retain their existing styles. The previous homepage-only stylesheet remains available in the repository but is no longer loaded by the redesigned homepage.

Category slider validation: the actual interactive component was bundled into an isolated local harness and checked in the browser for automatic movement, Pause/Play state, category selection and mobile layout. No third-party carousel dependency was added.
