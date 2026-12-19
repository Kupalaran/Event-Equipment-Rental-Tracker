# Event Equipment Rental Tracker

Booking, deposit, return-checklist and utilization tracker for sound system and event equipment rental shops.

**Live URL:** _add the Render URL here after deploying_ · **Architecture:** [`/architecture`](docs/architecture.html) · **AI slop comparison:** `/compare`

ELEC3 (Node.js) case study CS-18 · Pangasinan State University · BSIT IV · SY 2026-2027

---

## 1. Problem statement, objectives and intended users

**Problem.** Sound system and event equipment rental shops take bookings by text message and a paper logbook. The same
speakers or lights get promised to two events on the same weekend, deposits are written on scraps of paper, and when
gear comes back damaged or short nobody knows what to charge. The owner cannot tell which items actually earn money.

**Objectives**

1. Never double-book a unit: check availability for every day of the requested dates before saving a booking.
2. Track money per rental: total, 30% deposit before release, balance, damage charges and refunds.
3. Check every unit back in with a return checklist that computes damage and missing-item charges.
4. Show the owner a utilization report (which items are rented, how often, how much they earn).

**Intended users**

| Role | What they do |
| --- | --- |
| Customer | Signs up, checks what is free on their event dates, books, pays the deposit online, follows their rentals |
| Staff | Books for walk-in customers, records counter payments, releases equipment, runs the return checklist |
| Owner (shop owner) | Everything staff can do, plus manages the equipment catalog, people and the utilization report |

## 2. Features

| Screen | Screenshot |
| --- | --- |
| Sign in / create account | ![Sign in](public/img/screenshots/login.png) |
| Dashboard: counters and a two-week "on the road" timeline (overdue returns in red) | ![Dashboard](public/img/screenshots/dashboard-desktop.png) |
| Equipment catalog with a date-range availability check; owner/staff add, edit and delete items | ![Equipment](public/img/screenshots/equipment.png) |
| Booking form: only free quantities can be chosen; live quote with PH holiday surcharge and 30% deposit | ![Booking form](public/img/screenshots/booking-form.png) |
| Rental detail: items, payments, release, return checklist with damage charges, online deposit | ![Rental detail](public/img/screenshots/rental-detail.png) |
| Rentals list with status filters (reserved, out, overdue, returned, cancelled) and search | ![Rentals](public/img/screenshots/rentals.png) |
| Utilization report by item and category, CSV download | ![Utilization report](public/img/screenshots/utilization-report.png) |
| Customer view: only their own rentals and payments | ![Customer rentals](public/img/screenshots/customer-rentals.png) |
| Phone layout | ![Phone](public/img/screenshots/dashboard-phone.png) |

Other features: email notices on booking, payment and return (Resend, or `logs/outbox.log`), access log in
`logs/access.log`, damaged/missing units taken out of service automatically, owner-only deletes with safety checks.

## 3. Tech stack

| Part | Choice |
| --- | --- |
| Language and runtime | JavaScript (ES Modules), Node.js 22.13 or newer (tested on 24.19) |
| Framework | Express 5 |
| Database | SQLite through Node's built-in `node:sqlite` module (no native build step) |
| Frontend | HTML, vanilla JavaScript modules, Tailwind CSS v4 (built to `public/css/app.css`), Google Fonts (Barlow) |
| npm packages | `express`, `helmet`, `cors`, `exceljs` (dependencies); `tailwindcss`, `@tailwindcss/cli` (devDependencies) |
| Testing | Node.js built-in test runner (`node:test`, `node:assert`), `mock.method()` for external calls |
| External APIs | Nager.Date (holidays), Xendit test mode (payments), Resend (email) |
| Hosting | Render free web service (`render.yaml`) |

> The case study sheet suggested Jest + Supertest, but the course requirements specify `npm test` with the Node.js
> built-in test runner, so that is what this project uses. API tests start the app on a random port and call it with `fetch`.

## 4. System architecture

Full page: [`docs/architecture.html`](docs/architecture.html), also served by the app at `/architecture`.

```
Users (customer, staff, owner)
   │ HTTPS
Render free web service ── npm start (auto-seeds an empty DB)
   │ static files from public/
Frontend: index.html, app.html (hash router + views), pay-simulator.html, compare.html
   │ fetch · JSON · HttpOnly session cookie
Backend: Express app
   helmet → cors → express.json → requestLogger → attachUser → /api routes → errorHandler
   routes/ → controllers/ → services/ (business rules) → models/ (SQL)
   │ SQL (prepared statements, transactions)
Data: SQLite  users · sessions · equipment · rentals · rental_items · payments · return_checks
   │ HTTPS · JSON (server only, with timeouts)
External: Nager.Date (live) · Xendit test mode (inactive until key) / simulator · Resend (inactive until key)
```

Folder layout:

```
src/
  server.js            starts the app, auto-seeds an empty database
  app.js               Express app, middleware order, routes
  config.js            settings from process.env and business RULES
  routes/              one file per resource
  controllers/         request handling and input validation
  services/            business logic and external API calls
  models/              database access (SQL)
  middleware/          logger, auth/role check, error handler
  db/                  schema (index.js) and seed script (seed.js)
  utils/               dates, validation, errors, codes
public/                pages, client JS, CSS, screenshots
test/                  *.test.js (node --test)
ai-slop/               unreviewed AI version, for the comparison only (never deployed)
docs/                  architecture.html, test-results.txt, slop-test-results.txt
```

## 5. Course topics map

| Syllabus topic | Where it is used (file → function) |
| --- | --- |
| Variables, constants, data types, operators, conditionals, loops, arrays, objects | `src/services/availability.js` → `peakUsage()` (for…of loop, comparisons); `src/services/pricing.js` → `computeBalance()` (if/else, arithmetic); `src/config.js` → `RULES` (frozen object of constants); `src/services/rentalService.js` → `STATUS_TRANSITIONS` |
| Functions, parameters, return values, arrow functions | `src/services/pricing.js` → `quoteRental()`, `nextAmountDue()`; `src/utils/dates.js` → `rangesOverlap` (arrow), `daysInclusive()` |
| Built-in string, array and object methods | `items.map/filter/reduce` in `pricing.js → quoteRental()`; `Object.entries()` in `reports.js → utilizationReport()` and `availability.js → mergeItemLines()`; `Object.fromEntries()` in `middleware/auth.js → parseCookies()`; `padStart`, `split`, `trim`, `replaceAll` in `seed.js`, `validate.js`, `reports.js → toCSV()` |
| Callback functions | Array callbacks everywhere (`.filter(b => …)`); **Node callback APIs**: `fs.appendFile(path, line, cb)` in `middleware/logger.js → requestLogger()` and `services/email.js → writeToOutbox()`; `crypto.scrypt(…, cb)` in `services/auth.js → scryptAsync()`; **EventEmitter listeners** `res.on('finish', …)` in `requestLogger()` and `rentalEvents.on('rental:created', …)` in `services/email.js`; DOM event handlers in `public/js/views/*.js` |
| Sync vs. async, blocking vs. non-blocking | **Async:** holiday API (`services/holidays.js`), password hashing on the libuv thread pool (`services/auth.js → hashPassword()`), CSV export with `fs/promises` (`controllers/reportController.js → utilization()`). **Sync helpers:** pure date math in `utils/dates.js` and SQLite queries in `models/*.js` (local file, microseconds; see note in `src/db/index.js`). No `*Sync` file calls inside request handlers. |
| Promises: `.then()`, `.catch()`, `.finally()`, async/await | `.then/.catch/.finally` chain in `services/holidays.js → fetchPhHolidays()`; async/await with try/catch in `getHolidaysInRange()`, `services/xendit.js → xenditRequest()`, `controllers/paymentController.js → checkout()`; `Promise.all` in `seed.js → seedUsers()` |
| Error handling: `throw`, try…catch…finally, async errors | `utils/httpError.js → HttpError` thrown by validators and services; `db/index.js → transaction()` (try/catch + ROLLBACK); try…catch…finally in `public/js/login.js`; async errors from Express 5 handlers reach `middleware/errorHandler.js → errorHandler()` which returns `{ "error": "…" }` |
| Modules: ES Modules and CommonJS awareness | `"type": "module"` in `package.json`; `import`/`export` in every file; top-level `await` in `src/server.js`; `import.meta.url` + `fileURLToPath` instead of CommonJS `__dirname` in `src/config.js`; `seed.js` checks `import.meta.url` instead of `require.main === module` |
| npm and package.json | `dependencies` vs `devDependencies`, scripts `prestart`, `start`, `dev`, `test`, `seed`, `build:css`, `test:slop` in `package.json` |
| Built-in modules | `fs` and `fs/promises` (logs, CSV export), `path`, `url` (`fileURLToPath`, `pathToFileURL`), `crypto` (scrypt, randomBytes, SHA-256, timingSafeEqual), `events` (EventEmitter), `node:sqlite`, `node:test`, `node:assert` |
| Web server, HTTP methods, REST, JSON | `src/routes/*.js` (GET, POST, PUT, PATCH, DELETE under `/api`), see section 6 |
| Middleware | Built-in `express.json()` and `express.static()`; third-party `helmet`, `cors`; custom `requestLogger`, `attachUser`, `requireAuth`, `requireRole`; error-handling `errorHandler` and `apiNotFound` (all wired in `src/app.js → createApp()`) |
| Git and GitHub | Group repository, feature branches and pull requests (section 16) |

## 6. RESTful API

All endpoints are under `/api`, take and return JSON, and use one error format: `{ "error": "message" }` (some 409s add
`"details"`). Auth is an HttpOnly session cookie set by `/api/auth/login` or `/api/auth/register`.

| Method | Path | Description | Request body | Sample response | Role |
| --- | --- | --- | --- | --- | --- |
| GET | `/api/health` | Health check | – | `200 {"status":"ok"}` | public |
| POST | `/api/auth/register` | Customer sign-up with valid ID, unique `USR-` code & terms policy | `{name, email, phone?, idType, idNumber, termsAccepted, password}` | `201 {"user":{…,"user_code":"USR-…","role":"customer"}}` · `409` email taken · `400` | public |
| POST | `/api/auth/login` | Sign in | `{email, password}` | `200 {"user":{…}}` · `401 {"error":"Incorrect email or password"}` | public |
| POST | `/api/auth/logout` | Sign out | – | `204` | any |
| GET | `/api/auth/me` | Current user | – | `200 {"user":{id,name,email,role}}` · `401` | signed in |
| GET | `/api/users?role=&q=&page=&limit=` | List people (staff see customers only), optional pagination | – | `200 {"users":[…],"pagination":{…}}` | owner, staff |
| GET | `/api/users/:id` | One person | – | `200 {"user":{…}}` · `404` | owner, staff |
| POST | `/api/users` | Create account (staff: customers only) | `{name, email, phone?, role, password}` | `201 {"user":{…}}` · `400` · `409` | owner, staff |
| PUT | `/api/users/:id` | Update account (blank password keeps it) | `{name, email, phone?, role, password?}` | `200 {"user":{…}}` | owner |
| DELETE | `/api/users/:id` | Delete account without rental history | – | `204` · `409` | owner |
| GET | `/api/equipment?q=&category=&includeInactive=1&page=&limit=` | Catalog + categories, optional pagination | – | `200 {"equipment":[…],"categories":[…],"pagination":{…}}` | signed in |
| GET | `/api/equipment/availability?start=&end=&excludeRentalId=` | Free units per item for a date range | – | `200 {"equipment":[{…,"available":3}]}` · `400` | signed in |
| GET | `/api/equipment/units?q=&gpsOnly=1&status=&page=&limit=` | List tracked asset units, stickers & mini GPS trackers | – | `200 {"units":[…],"stats":{…},"pagination":{…}}` | owner, staff |
| GET | `/api/equipment/:id/units` | Tracked units for one equipment item | – | `200 {"equipment":{…},"units":[…]}` | signed in |
| POST | `/api/equipment/:id/units` | Add unit with unique ID, sticker & optional mini GPS | `{unitCode?, stickerCode?, gpsTrackerId?, gpsLastLocation?}` | `201 {"unit":{…}}` | owner, staff |
| PATCH | `/api/equipment/units/:unitId` | Update unit status, sticker, or mini GPS ping | `{gpsTrackerId?, gpsStatus?, gpsLastLocation?, gpsLat?, gpsLng?, status?}` | `200 {"unit":{…}}` | owner, staff |
| DELETE | `/api/equipment/units/:unitId` | Remove an unrented unit tag | – | `204` · `409` | owner |
| GET | `/api/equipment/:id` | One item | – | `200 {"equipment":{…}}` · `404` | signed in |
| POST | `/api/equipment` | Add item | `{sku, name, category, description?, dailyRate, replacementCost, quantityTotal, quantityUnavailable?, active?}` | `201 {"equipment":{…}}` · `400` · `409` SKU taken | owner, staff |
| PUT | `/api/equipment/:id` | Update item | same as POST | `200 {"equipment":{…}}` · `404` | owner, staff |
| DELETE | `/api/equipment/:id` | Delete an item never rented | – | `204` · `409` (mark inactive instead) | owner |
| GET | `/api/rentals?status=&q=&from=&to=&page=&limit=` | Rentals (customers: own only); `status=overdue` supported | – | `200 {"rentals":[…],"pagination":{…}}` | signed in |
| POST | `/api/rentals/quote` | Price preview, nothing saved | `{eventName, venue, startDate, endDate, items:[{equipmentId, quantity}]}` | `200 {"quote":{days,subtotal,holidaySurcharge,total,depositRequired,…}}` | signed in |
| POST | `/api/rentals` | Book equipment | `{customerId (staff only), eventName, venue, startDate, endDate, notes?, items:[…]}` | `201 {"rental":{…},"holidayCheck":"ok"}` · `400` · `404` item · `409 {"error":"Not enough …","details":{"shortages":[…]}}` | signed in |
| GET | `/api/rentals/:id` | Rental with items, payments, return checks, balance | – | `200 {"rental":{…,"balance":{…}}}` · `404` | owner of rental, staff |
| PUT | `/api/rentals/:id` | Edit a reserved booking | same as POST (without customerId) | `200 {"rental":{…}}` · `409` not reserved | owner of rental, staff |
| PATCH | `/api/rentals/:id/status` | Release or cancel | `{"status":"released" \| "cancelled"}` | `200 {"rental":{…}}` · `409 {"error":"Collect the deposit first: …"}` | staff (customers: cancel unpaid) |
| POST | `/api/rentals/:id/return` | Return checklist (auto-computes ₱100/day late penalty if overdue) | `{lines:[{rentalItemId, returnedGood, damaged, missing, notes?}]}` | `200 {"rental":{…},"summary":{"damageTotal":17500,"lateDays":0,"penaltyTotal":0,…}}` · `400` count mismatch | owner, staff |
| POST | `/api/rentals/:id/notify` | Send customer email notice via Resend (or `logs/outbox.log`) | `{to?, subject?, text?}` | `200 {"to":"…","result":{"mode":"resend","id":"…"}}` · `502` | owner, staff |
| DELETE | `/api/rentals/:id` | Delete a reserved/cancelled rental without payments | – | `204` · `409` | owner |
| POST | `/api/rentals/:id/payments` | Record a counter payment or refund | `{kind: deposit\|balance\|damage\|penalty\|refund, method: cash\|gcash\|bank, amount, reference?}` | `201 {"payment":{…},"rental":{…}}` · `400` | owner, staff |
| POST | `/api/rentals/:id/checkout` | Start online payment of what is due next | – | `201 {"checkoutUrl":"…","mode":"xendit-test"\|"simulated"}` · `409` nothing due · `502` | owner of rental, staff |
| GET | `/api/payments?status=&method=&page=&limit=` | Payments (customers: own only), optional pagination | – | `200 {"payments":[…],"netCollected":…,"pagination":{…}}` | signed in |
| GET | `/api/payments/online/status` | Online payment mode | – | `200 {"mode":"simulated","provider":"Xendit","testMode":true}` | signed in |
| GET | `/api/payments/:id` | One payment | – | `200 {"payment":{…},"rental":{…}}` | owner of rental, staff |
| POST | `/api/payments/:id/verify` | Ask Xendit if a pending invoice is paid | – | `200 {"payment":{"status":"paid",…}}` · `502` | owner of rental, staff |
| POST | `/api/payments/:id/simulate` | Demo checkout result (only when no Xendit key) | `{"outcome":"paid"\|"failed"}` | `200 {"payment":{…}}` · `409` simulator off | owner of rental, staff |
| POST | `/api/payments/xendit/webhook` | Xendit invoice callback (`x-callback-token` header checked) | Xendit invoice JSON `{id, external_id, status, amount}` | `200 {"received":true,"status":"paid"}` · `401` bad token | Xendit |
| GET | `/api/reports/summary` | Dashboard counters | – | `200 {"rentals":{…},"payments":{…},"users":{…}}` | owner, staff |
| GET | `/api/reports/utilization?from=&to=&format=csv\|xlsx` | Utilization report (JSON, CSV, or formatted Excel `.xlsx`) | – | `200 {"report":{rows,categories,totals,idle}}`, `text/csv`, or `.xlsx` · `400` | owner, staff |
| GET | `/api/reports/email/status` | Email delivery mode (`resend` vs `outbox-log`) | – | `200 {"mode":"resend"\|"outbox-log","configured":true\|false}` | owner, staff |
| GET | `/api/holidays?year=` | PH holidays (through our server, cached) | – | `200 {"year":2026,"holidays":[…]}` · `503` API down | signed in |

## 7. External APIs and payment provider

| Name | Link | Used for | Key needed |
| --- | --- | --- | --- |
| Nager.Date | https://date.nager.at | Philippine public holidays: holiday surcharge (+10% of a day's rate per holiday) on quotes and bookings. Cached 12 hours, 5 s timeout. If it fails, the booking still goes through without the surcharge and the user sees a note. | No |
| Xendit (test mode) | https://developers.xendit.co | Hosted invoice checkout for deposits/balances (GCash, cards in test mode) and the invoice webhook | Yes: `XENDIT_SECRET_KEY`, `XENDIT_CALLBACK_TOKEN` |
| Resend | https://resend.com | Booking, payment and return notices | Yes: `RESEND_API_KEY` (optional) |

Nager.Date announced that its v3 endpoints end on 31 January 2027. The base URL is in `HOLIDAY_API_URL`, so it can be
switched to the next version without code changes; check their docs before the presentation.

**Payment notes (test mode only).**

- The amount always comes from the database (`rental.nextPayment`), never from the browser.
- The browser is redirected to Xendit's hosted checkout, so card and e-wallet details never touch this server.
- A payment becomes `paid` only when (a) the webhook arrives with the correct `x-callback-token` and the same amount, or
  (b) the server asks Xendit directly (`POST /api/payments/:id/verify`). The redirect back is never trusted.
- Without a Xendit key the system uses a clearly labeled **demo checkout** (`pay-simulator.html`). No money moves.
  Set `PAYMENT_SIMULATOR=false` to switch it off.
- Proof for the README (add after you connect your Xendit test account): the Pay button, Xendit's test checkout, the
  paid record with its reference number, and `GET /api/payments` output.

## 8. Installation and run

Requirements: Node.js 22.13 or newer.

```powershell
git clone <your-repo-url>
cd event-equipment-rental-tracker
npm start          # installs dependencies (prestart) and starts on http://localhost:3000
```

```powershell
npm run dev        # development: restarts on save, reads .env if it exists
npm run seed       # wipe the database and reload the sample data
npm test           # run all tests
npm run build:css  # rebuild public/css/app.css after changing Tailwind classes
```

The first start creates `data/rental.db` and loads the sample data automatically.

## 9. Environment variables

Copy `.env.example` to `.env`. Every variable is optional for local use.

| Variable | Example | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on (hosting platforms set their own) |
| `NODE_ENV` | `development` / `production` | `production` turns on secure cookies |
| `APP_URL` | `https://your-app.onrender.com` | Public URL, used for payment redirect links and CORS |
| `DB_FILE` | _(blank)_ | SQLite file path; blank = `data/rental.db` |
| `HOLIDAY_API_URL` | `https://date.nager.at/api/v3` | Nager.Date base URL |
| `XENDIT_SECRET_KEY` | `xnd_development_…` | Xendit **test** secret key; blank = demo checkout |
| `XENDIT_CALLBACK_TOKEN` | _(from Xendit dashboard)_ | Webhook verification token |
| `PAYMENT_SIMULATOR` | `true` | Allow the demo checkout when Xendit is not configured |
| `RESEND_API_KEY` | `re_…` | Resend key; blank = emails written to `logs/outbox.log` |
| `EMAIL_FROM` | `Rental Desk <onboarding@resend.dev>` | Sender for emails |

## 10. Database setup and sample data

Schema (`src/db/index.js`):

```
users (id, user_code UNIQUE, name, email UNIQUE, phone, id_type, id_number, terms_accepted_at, role[owner|staff|customer], password_hash, created_at)
sessions (token_hash PK, user_id → users, expires_at)
equipment (id, sku UNIQUE, name, category, description, daily_rate, replacement_cost,
           quantity_total, quantity_unavailable, active)
equipment_units (id, equipment_id → equipment, unit_code UNIQUE, sticker_code UNIQUE,
                 gps_tracker_id UNIQUE, gps_status[none|standby|active|offline],
                 gps_last_location, gps_lat, gps_lng, status, rental_id → rentals)
rentals (id, code UNIQUE, customer_id → users, event_name, venue, start_date, end_date,
         status[reserved|released|returned|cancelled], days, subtotal, holiday_days,
         holiday_surcharge, total, deposit_required, damage_total, late_days, penalty_total,
         notes, created_by → users, …)
rental_items (id, rental_id → rentals, equipment_id → equipment, quantity, daily_rate, line_total)
payments (id, rental_id → rentals, kind[deposit|balance|damage|penalty|refund],
          method[cash|gcash|bank|xendit|simulated], amount, reference UNIQUE,
          status[pending|paid|failed|expired], provider_invoice_id, checkout_url, received_by → users, paid_at)
return_checks (id, rental_id, rental_item_id, equipment_id, quantity_out, returned_good,
               damaged, missing, damage_charge, notes, checked_by → users)
```

Seed: `npm run seed` (also runs automatically when the database is empty). All names are made up, all emails are
`@example.com`, and every password is stored as a salted scrypt hash.

| User role | Sample users |
| --- | --- |
| Owner | 20 (`owner01@example.com` … `owner20@example.com`) |
| Staff | 20 (`staff01@example.com` … `staff20@example.com`) |
| Customer | 25 (`customer01@example.com` … `customer25@example.com`) |

| Table | Records |
| --- | --- |
| equipment | 24 |
| equipment_units | 111 (unique IDs, printable asset stickers, mini GPS trackers) |
| rentals | 40 (22 returned, 4 cancelled, 5 out incl. 2 overdue, 9 reserved) |
| rental_items | 104 |
| payments | 49 |
| return_checks | 53 |

**Test login accounts** (test data only, password `Rental2026!` for all):

| Role | Email |
| --- | --- |
| Owner | `owner01@example.com` |
| Staff | `staff01@example.com` |
| Customer | `customer01@example.com` |

## 11. Testing

```powershell
npm test
```

111 tests in `test/`, all passing (output saved in [`docs/test-results.txt`](docs/test-results.txt)):

| File | Covers |
| --- | --- |
| `availability.test.js`, `pricing.test.js`, `returns.test.js`, `reports.test.js`, `dates.test.js`, `validate.test.js` | Every business-logic function with a positive, negative and boundary case |
| `auth.test.js` | Async password hashing: resolved Promises, wrong password, malformed hash |
| `holidays.test.js` | Nager.Date mocked with `mock.method(globalThis, 'fetch')`: resolved, rejected (500, timeout, 429), caching, fallback |
| `xendit.test.js` | Xendit mocked: invoice creation, provider error, unreachable, webhook token, status mapping |
| `api.test.js` | App started on a random port with an in-memory database: 200/201/204, 400, 401, 403, 404, 409; full booking → deposit → release → return flow; double-booking refused; webhook; CSV export; holiday API down |

_Add a screenshot of `npm test` here._

## 12. Deployment

Platform: **Render** (free web service).

1. Push the repository to GitHub.
2. On Render: **New → Blueprint** and pick the repository (uses `render.yaml`), or **New → Web Service** with
   build command `npm install` and start command `npm start`.
3. Add the environment variables from `.env.example` (at least `APP_URL` = your Render URL).
4. For Xendit: set the webhook URL in the Xendit test dashboard to `https://<your-app>.onrender.com/api/payments/xendit/webhook`.
5. Open the live URL, sign in with a test account and run the main workflow.

Free-tier limits: the service sleeps after 15 minutes without traffic (about a minute to wake, so open it a few
minutes before presenting) and has no permanent disk, so the SQLite file resets on redeploy. The server reloads the
sample data automatically when the database is empty.

## 13. AI slop vs. engineered comparison

Open `/compare` in the running system. The unreviewed AI versions are in [`ai-slop/`](ai-slop/).

| Before (AI slop) | After (engineered) |
| --- | --- |
| ![Slop dashboard](public/img/screenshots/slop-dashboard-desktop.png) | ![Engineered dashboard](public/img/screenshots/dashboard-desktop.png) |
| ![Slop phone](public/img/screenshots/slop-dashboard-phone.png) | ![Engineered phone](public/img/screenshots/dashboard-phone.png) |

Feature compared: availability, pricing and damage charges. `npm run test:slop` runs the same 8 cases against both:
**slop 0 / 8 pass, engineered 8 / 8 pass** ([`docs/slop-test-results.txt`](docs/slop-test-results.txt)).

| Area | AI slop | Engineered |
| --- | --- | --- |
| Code structure | One HTML file with inline script; loose functions | routes → controllers → services → models |
| Readability | `var`, `==`, magic numbers | `const`, named `RULES`, comments on why |
| Validation | None | Every POST/PUT validated on the server, form messages on the page |
| Error handling | `alert('Booked!')` even on failure | Error middleware, consistent JSON errors and status codes |
| Security | API key hard-coded in the page, no auth | Keys in `.env`, scrypt hashes, HttpOnly cookies, helmet, role checks |
| Accessibility | Low-contrast grey text, emoji icons | Labels, focus rings, skip link, AA contrast, `aria-live` |
| Responsiveness | Fixed 4-column row breaks on phones | Mobile menu, stacked grids, scrollable tables |
| Performance | No caching | Holiday API cached, minified CSS |
| Tests | None | 111 tests |
| Documentation | None | This README, architecture page |

## 14. AI usage disclosure

| Tool | Used for |
| --- | --- |
| Claude Code (Anthropic) | Generating the first version of the backend, frontend, tests and documentation; every file was then reviewed, run and tested by the group |
| _(add any others the group used)_ | |

The `ai-slop/` folder was generated from one short prompt and kept unreviewed on purpose for section 13.

## 15. Contributors

| Name | GitHub username | Role |
| --- | --- | --- |
| _Member 1_ | _@username_ | _e.g. Backend: rentals, availability, payments_ |
| _Member 2_ | _@username_ | _e.g. Frontend and UI/UX, AI slop comparison_ |
| _Member 3_ | _@username_ | _e.g. Tests, external APIs, deployment, docs_ |

## 16. Git workflow

- Work on feature branches (`feat/return-checklist`, `fix/holiday-timeout`) and merge through pull requests reviewed by another member.
- Each member commits from their own GitHub account (`git config --global user.email` must match GitHub).
- Never commit `.env`, `node_modules/`, `data/*.db`, `logs/` or API keys (see `.gitignore`).
