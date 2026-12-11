# Changelog

## 2026-12-11 — Interactive 3D products on every catalogue card

- All 28 products now carry a real binary glTF model, drawn on the product card itself by a single
  shared WebGL renderer that scissors one viewport per card, and in a larger viewer opened from the
  card's 3D badge. Dragging turns a model through a full circle, two fingers pinch to zoom, `R`
  resets, Escape closes. Add to cart, search, category filters, cart totals and checkout are the
  existing ones, untouched.
- Ported from `melodexs/Freshmart` PR #39 and adapted to this app: the badge is anchored in `.thumb`,
  the loader re-marks after every HTMX catalogue swap, and `asset_v` now hashes the new CSS and loader
  so a deploy cannot serve a stale file. No product, price, stock, cart, checkout, payment, database or
  environment change.
- Tests: `apps/web/tests/product3d.test.mjs` (28) checks the manifest against this app's own
  `products.py`, every model file's glTF header and geometry, the card viewport maths, the slot
  budget and the rotation/zoom policy.

## Store polish and real SMS

### Storefront
- The hero reads "Groceries and snacks, brought to your door step".
- The delivery-fee card is gone from the info strip; the fee still applies at checkout.

### Cart
- Clearing the cart opens an in-app confirmation sheet instead of the browser's own dialog: item count, "Keep my items" beside the destructive action, Escape or tap-outside to cancel, a bottom sheet on phones.

### Delivery and caching
- Asset URLs carry a content hash (`main.js?v=…`), so a deploy always reaches the browser. Versioned files are cached for good, unversioned ones always revalidate.

### Store SMS
- New orders compose the shop text exactly as before, and the message is stored in the staff feed.
- Set `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID` and `STORE_PHONE` to have the server text it to the shop through Termii or Africa's Talking. Each stored message records whether it was sent, or why it was not.
- A gateway that is slow or down never blocks an order.

## Premium polish

### Shopping
- Sort products by price or name. The chosen sort is kept when you switch category or search.
- A result count beside the product heading.
- Back-to-top button after scrolling.
- Clear cart button in the cart drawer.
- An info strip explaining the delivery fee, payment options and order tracking.
- Copy button for the order reference on the confirmation screen.

### Orders
- Delivery phone numbers are checked and stored in one format. `0801 234 5678`, `+234 801 234 5678` and `2348012345678` are all accepted; anything that is not a Nigerian mobile number is rejected with a clear message.
- Staff see a count of orders per status above the order list.

### Accessibility
- Skip-to-content link and visible keyboard focus outlines.
- Every dialog is announced as a labelled dialog. Focus moves into a dialog when it opens and returns to the button that opened it.
- Animations are reduced for people who ask for that in their system settings.

### Security
- A Content-Security-Policy: scripts may only load from this site, and inline scripts are blocked.
- `Permissions-Policy` and `Cross-Origin-Opener-Policy` headers.
- In production the app refuses to start with a `JWT_SECRET` shorter than 32 characters.
- Rate-limited responses include `Retry-After`, and the limiter frees memory for clients that go quiet.
- Unexpected errors return a safe message (JSON for the API, a branded page for browsers) and never show internal details.

### Performance and operations
- Static files are cached for a day and revalidated; pages and the API are never cached.
- `/api/ready` checks that the data store answers, for monitoring.

### Search and sharing
- Page description, theme colour and share-card tags, an SVG favicon, `robots.txt`, `sitemap.xml`.
- A friendly 404 page for browsers. The API still returns JSON.

### Upgrade notes
- No database changes.
- Set `JWT_SECRET` to at least 32 characters before starting in production. See [docs/deployment.md](docs/deployment.md).
- If you add a third-party script later, allow its host in the Content-Security-Policy in `apps/api/app/main.py`.
