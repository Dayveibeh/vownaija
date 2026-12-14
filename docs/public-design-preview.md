# Smitten design review preview

This branch preserves Smitten's current editorial homepage: its hero, Nigerian photography, wording, sections, navigation, illustrative wedding plan, marketplace and city discovery. The only homepage change is a moving service-category strip that keeps the original six services, icons and descriptions.

The branch is based on `payments/remove-escrow` (PR #23). Do not merge either branch into main without the owner's instruction. Payment logic, authentication and deployment configuration are unchanged. The workspace follow-up adds an idempotent `workspace_activity_reads` table through the existing database setup migration.

## Review

- `/`: existing homepage structure and editorial stylesheet retained.
- `/#categories`: continuously moving categories in the existing design. Each category still applies the existing marketplace filter. The strip pauses on mouse hover and resumes when the pointer leaves, without Play/Pause controls; keyboard browsing switches to a normal list.
- Motion starts through CSS as soon as the page displays, including before React hydration. There is no animation-frame scroll loop or carousel dependency.
- This deliberately moving service strip remains active when reduced-motion styles are enabled; the rest of the homepage retains its reduced-motion behaviour. Mouse hover and keyboard focus still stop this strip. Visual repeats are excluded from the keyboard and screen-reader sequence.
- `/#featured`: existing marketplace cards and search behaviour retained.
- `/vendor/<existing-id>`: the separate preview retains the earlier adaptive portfolio, readable packages/reviews, missing-media fallback and focused enquiry panel improvements. These do not restyle the homepage.
- Existing authenticated customer, vendor and admin workspace layouts are unchanged.

## Boundaries

Existing vendor, favourites and enquiry endpoints are reused. No new reviews, prices, availability or verification claims are introduced. Profile enquiries requiring sign-in retain a tab-local draft for up to one hour and clear it after successful submission. Normal server validation remains authoritative.

## Validation

Production TypeScript and Next.js builds are checked. The initial profile/public-page work passed the existing vendor and direct-settlement payment regressions against isolated PostgreSQL and mocked providers.

The restored homepage is compared with its original source; only the category import and category rendering differ. The full original homepage render is used to check CSS motion before hydration, and the interactive slider is checked with the original icons/descriptions in a local browser harness. Live Vercel interaction still requires Vercel sign-in. Authenticated enquiry submission and real payments are outside the visual checks.


## Customer workspace follow-up

- `/couples/vendors`: customer-only vendor discovery with keyword, service, location and maximum-price filters, persistent URL state, save/remove actions, loading/error/empty states and links to existing vendor profiles. The dashboard's Find vendors, search and marketplace links stay in this workspace route. The public homepage remains intact.
- Top navigation shows counts beside Quotes, Bookings, Payments and Messages, with an aggregate count on the collapsed mobile menu. Counts refresh every 30 seconds while visible, on focus and after read updates.
- Successfully displayed quote/booking/payment lists acknowledge only the versions available before their data load. Individual quote/booking details acknowledge only their own record. Read state persists per customer and record; a later record update is unread again. Message read state continues to use the existing per-conversation timestamps and clears after opening the conversation.
- Existing bookings and payments with no read receipt are initially unread. Quotes already viewed/responded to or expired do not count. No acceptance, payment, settlement or booking status is changed by acknowledging a badge.
- The header search now explicitly searches vendors, matching its actual behaviour. It does not advertise quote/message text search.
- The existing `db:setup` command creates the read-receipt table automatically during the usual deployment process. No new environment variables are required. This branch remains a preview and has not been deployed to Coolify or merged into main.

### Workspace validation and review

The customer regression suite covers unread counts, account isolation, write origin checks, invalid requests, persistent read receipts across repeated migrations, delayed acknowledgement versus a newer update, payment changes and incoming-message reads, using isolated PostgreSQL and mocked authentication. Browser QA uses the actual dashboard/search/navigation components with local fixture API responses; it verifies workspace navigation, keyword/filter URLs, shortlist changes, badge clearing and responsive layouts. Live signed-in review remains necessary in the protected preview.

Review while signed in as a customer: click Find vendors from Overview, submit a keyword using the top search, apply filters and save/remove a result. Generate a new quote/message from a separate vendor account; verify its badge appears within 30 seconds or after returning focus. Visit Quotes/Bookings/Payments to clear their visible activity and open the actual message conversation to clear message unread state. Reload or use another signed-in device to check persisted read state. Use Paystack test mode if testing a payment update.


The static-grid report was reproduced by activating the reduced-motion CSS branches in a local full-homepage fixture. Those rules previously disabled animation and changed categories to a three-column grid. The strip now retains its horizontal animation in that condition, with a scoped override for the homepage-wide animation reset. Hover pause uses the matching cascade priority; keyboard focus still switches to a stationary accessible list. The corrected motion and hover/resume behaviour are checked in both normal and forced reduced-motion CSS fixtures before publishing.
