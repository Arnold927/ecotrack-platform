# EcoImpact

A working platform for proving where urban waste goes. Every load gets a digital record, from the kerb to the recycler, and the last step is confirmed by someone other than the person who wrote the earlier ones:

**collect → tag (QR) → manifest → weigh in → process → independent verification → report or credit**

It serves four kinds of customer from one system:

| Who | What they use it for |
|---|---|
| Collectors and recyclers | Collections, routes, manifests, weighbridge and processing records, clients and invoices (M-Pesa), bills, ledger, payroll, fleet, inventory, support, marketing, marketplace |
| Counties and NEMA | Licensing, inspections, enforcement, landfill tracking, citizen reports, city control room, audit trail, verification of processing batches |
| Producers and PROs | EPR duties by material, recovery credits traced to verified loads, fees worked out from what was proven |
| NGOs and funders | Informal collector programmes paid on verified weight, partnerships, impact and reports with a public check link |

Clients get a portal (pickups, invoices with M-Pesa, impact, support). Residents get an app (report a problem with a location, follow it, earn and redeem points, find drop-off points). Anyone can check a tag, manifest, invoice or report at `/verify` with no sign-in.

## Stack

Next.js 15 (App Router, server actions) · React 19 · TypeScript · Postgres 16 with Drizzle ORM · Tailwind and Radix · Recharts · Leaflet · PDFKit · Zod · Nodemailer · Anthropic SDK · Vitest · Playwright (for the crawl and end-to-end scripts).

## Run it

You need Node 22 and Postgres 16.

```bash
cp .env.example .env            # then set SESSION_SECRET: openssl rand -base64 48
createdb ecotrack               # and a role matching DATABASE_URL
npm install
npm run db:migrate
npm run db:seed                 # demo data: an 8-week Kisauni pilot and every role
npm run dev                     # http://localhost:9002
```

With Docker: `SESSION_SECRET=$(openssl rand -base64 48) docker compose up --build`, then `DEMO_LOGINS=1 ...` plus `docker compose exec app npm run db:seed` if you want the demo data. (The Dockerfile and compose file are written but have not been built in the environment this was developed in, so expect to adjust them.)

Sign in with any `@ecotrack.test` address and the password `EcoTrack#2026`:

| Account | Role |
|---|---|
| `administrator@` `fleet@` `accountant@` `clients@` `collector@` | Staff of the demo collection company |
| `client@` | Client portal user |
| `recycler@` `recycler2@` | Recyclers |
| `municipality@` `nema@` | County officer and regulator |
| `producer@` `producer2@` `pro@` | Producers and a producer responsibility organisation |
| `ngo@` `greenbelt@` `funder@` | NGO partners and a funder |
| `resident@` | Resident |
| `envmanager@` `hotel@` | Environment managers of two demo businesses (a dairy and a lakeside lodge) |
| `consultant@` | Environmental consultant, linked to both |
| `admin@` | Platform admin (also sees access requests from the public site) |

For a real deployment, set `DEMO_LOGINS=0` (or remove it) so the login page stops listing demo accounts, **do not run the seed**, and create the first administrator with `npm run db:create-admin` instead. Step by step, with backups, HTTPS, monitoring and recovery: **`docs/DEPLOYMENT.md`**.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Develop, build, serve on port 9002 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run env:alerts` | Sends each organisation its environmental alerts (expiring permits, overdue actions, quiet meters, unconfirmed handovers) once, in the app and as one email digest per person who manages its records, plus one text a day for urgent items to people with a mobile number. It also reminds each organisation, in the app, when a vehicle's NEMA permit, inspection or insurance is about to expire or has expired. Run it daily |
| `npm run billing:auto` | On the 1st, prepares a draft invoice for every client on a plan for the month just ended and tells finance to review, approve and send them; and reminds clients of overdue invoices at 7, 14 and 30 days by email and text. Nothing reaches a client until finance approves it. Run it daily |
| `npm run reports:run-scheduled` | Makes the scheduled environmental reports that are due. Run it daily |
| `npm test` | Vitest. Rebuilds and seeds a separate `ecotrack_test` database first |
| `npm run db:migrate` / `db:seed` / `db:reset` | Apply migrations, load demo data, wipe and re-migrate |
| `npm run db:create-admin -- --org "Name" --name "Full Name" --email you@co.ke` | Creates the first administrator (and operator organisation) on a clean database, with no demo data and no password shown: it prints a one-time link where the person chooses their own. `--role platform_admin` for a platform admin, `--load-reference` for the starting emission factors, fee schedule and EPR rates (illustrative figures) |
| `npm run db:recover-account -- --email x [--reset-2fa]` | Run on the server for someone locked out whose email is not working: unlocks the account, prints a one-hour password link, and with `--reset-2fa` clears two-step sign-in. Written to the audit trail |
| `npm run demo:tracker -- --url http://localhost:9002` | Pretends to be a vehicle tracker and posts a moving position every few seconds (demo key `evk_demo_tracker_key_t01`, tracker `VWM-T01`), so the live map can be watched without hardware |
| `npm run db:snapshot-ratings` | Records today's eco rating and ESG score for every collection and recycling organisation so the trend line fills in. Run it daily from cron. `-- --backfill-weeks 26 [--org <id>]` rebuilds past weekly readings from dated records |
| `npm run db:prune-positions -- --days 180` | Deletes vehicle positions older than that many days. Run it weekly from cron |
| `node tests/e2e/tracking.cjs` | Live map, tracker endpoint, playback, activity report, places, tracker keys, access by role and an accessibility scan of the tracking screens, in a browser against a running dev server with demo data (`DEMO_LOGINS` on) |
| `node tests/e2e/crawl-all.cjs` | Signs in as every demo account and opens every menu item and one detail page per list, against a running server. Needs Playwright on `NODE_PATH` |
| `node tests/e2e/access-sweep.cjs` | Opens every page as every demo account. Anything in a role's menu must open; every link on every page a role can open must open for that role; pages a role cannot open must send it to "no access". Exits 1 on a violation |
| `node tests/e2e/a11y.cjs` | Runs axe-core (WCAG 2.x A and AA) on every menu page of 15 accounts at desktop and phone width and fails on any violation or sideways scrolling. `SHOTS_DIR=dir` keeps a screenshot of each page |
| `node tests/e2e/lists.cjs` | Drives the search, filter, date range, sort, paging and CSV export on the server-driven lists and the card lists in a browser |
| `node tests/e2e/offline.cjs <app url>` | Weak and missing connections against a **production** build (the service worker only runs there): sign-in, first screen and Collect on slow 3G and 2G with nothing cached; then with the connection really cut (it runs the app behind a proxy it switches off) it checks that Collect opens, a pickup is stored and syncs on return, unsaved pages show the offline page, forms say "No connection" instead of crashing, and saved map tiles still show. `TILES=http://localhost:9100` adds the map checks (it starts its own tile server; build with `NEXT_PUBLIC_MAP_TILE_URL=http://localhost:9100/{z}/{x}/{y}.png`) |
| `node tests/e2e/twofactor.cjs <app url> <first-admin link> <email> [shots dir]` | Two-step sign-in in a browser against a server run like production (`DEMO_LOGINS=0`) on an empty database whose first administrator came from `db:create-admin`: choose a password, forced setup with QR code and recovery codes, nothing opens in between, wrong and right codes, replay refused, recovery code once, the help button, and every menu page on an empty database. Needs a fresh database each run |
| `node tests/e2e/forms-errors.cjs` | Sign-in, forgot, request-access, reset and invite screens at desktop and phone width: empty submits name the fields, focus moves to the first one to fix, errors are tied to their fields, and dead reset and invite links say what to do |
| `node tests/e2e/screens.cjs <dir> <account,...\|PUBLIC>` | Full-screen audit worker: every page of each account. Variants (3rd argument, comma list): `desktop-light`, `phone-light`, `desktop-dark`, `phone-dark` (default), plus `tablet-light`, `tablet-dark`, `laptop-light`, `tablet-open-light`, `desktop-icons-light`, `desktop-icons-dark`. It records with axe-core, a keyboard Tab pass, overflow at 390 and 320 px, console errors and a screenshot per view. Summarise a run with `python3 tests/e2e/analyze-screens.py <dir>`. Use three or four workers at most on a small machine |
| `node tests/e2e/conform.cjs <dir> <account,...\|PUBLIC> [light\|dark] [width]` | Records what makes each page look like part of one product (heading size and face, margins, background, fonts, panel corners, section headings) so `python3 tests/e2e/conform-report.py <dir>` can list the pages that differ from the rest. Needs a `screens.cjs` run in `<dir>` for the page list |
| `node tests/e2e/dialogs.cjs <dir> <account,...>` | Opens every dialog on every page: heading, description, focus moves in and returns, Escape closes, it fits the screen, axe-core. The header account and notification menus are not dialogs and show as failures here |
| `node tests/e2e/errors.cjs <dir> <account,...>` | Submits every dialog form empty and with its defaults and records what a person sees. It changes data, so run `npm run db:reset && npm run db:seed` afterwards |
| `node tests/e2e/integrations.cjs` | Starts the built app on port 9003 against stand-in mail, SMS and the AI engine servers and checks invites, resets, broadcasts and the AI engine panels in a browser. Changes dev data: reset and reseed afterwards |

Create the test database once: `createdb ecotrack_test` (same role as the main one).

## How it is put together

- **Chain of custody** is the core. Tags and manifests carry content hashes and signatures; processing batches are verified by a regulator or municipal officer; the audit log is a hash chain that `Audit trail → Check the chain` re-verifies.
- **Tenancy.** Every query is scoped by organisation (`src/server/scope.ts`); regulators and the platform admin read across tenants. Permissions live in one matrix, `src/server/rbac.ts`, and are enforced in server actions, not just in the menu.
- **Money.** Double-entry ledger; a journal entry that does not balance is refused. Invoices, payments, bills (with a second approver above a threshold) and payroll all post to it.
- **Who sees which screen.** One rule, `canOpen(role, orgType, href)` in `src/lib/nav.ts`, drives all three places: the sidebar only lists what a role can open, links and alerts inside pages (`AttentionList`, cross-links in tables) are plain text when the role cannot open the target, and the app layout turns anyone who types the address into the "no access" page. The server actions and queries check the same permission matrix again, so hiding is never the only guard.
- **Lists.** Collections, manifests, processing, invoices, the journal and the audit trail are *server-driven*: the URL holds search, filters, date range, sort, page and page size (`?q=&f_status=&from=&to=&sort=&dir=&page=&size=`), so a view can be bookmarked or shared, and only one page is fetched. Headline figures and footer totals are computed in SQL over the whole result, not over the visible page. `Export CSV` on those lists downloads every matching row (up to 20,000) through `/api/export/<kind>`, re-checking permission and scope, neutralising spreadsheet formulas and writing an audit entry. All other tables filter in the browser (search, filters, date range where there is a date, sort, page size). Card and row lists (vehicles, bins, marketplace, enforcement, tasks, users, bills, partnerships, access requests, portal invoices) have search, filters, sort and paging through `FilteredList`. Press `/` to jump to the search box. On a phone every table turns into one labelled card per row, so no column is hidden behind sideways scrolling.
- **Offline and weak signal.** Collectors can record loads without signal; tags are generated on the device and sync later (this has always worked). The service worker (`public/sw.js`, production builds only) also:
  - saves the field pages a person uses (Collect, Collections, Facilities, Routes, Smart bins, the resident and client screens) and their own routes for today and tomorrow, ahead of time and again whenever they are opened. It never saves finance, HR, admin or similar pages, and it forgets everything on sign-out;
  - shows a saved page straight away if the network takes more than six seconds, and a plain "You are offline" page, listing what is saved, for anything else;
  - keeps every map tile that has been looked at (up to 1,500), and, when a tile provider is configured, offers **Save this map for offline** to keep the visible area at a few closer zoom levels (capped at 300 tiles);
  - skips the ahead-of-time downloads on data saver and 2G;
  - lets sign-in and other plain forms work before the page's scripts have finished loading, and replaces the error screen with "No connection. Nothing was saved" when a form is sent with no signal.
  Only recording a pickup is queued offline. Anything else (invoices, approvals, reports) needs a connection and says so. The top bar shows "Offline", "N waiting to sync" or "Slow connection".
- **Public checks.** Tags, manifests, invoices, certificates and reports each carry an unguessable token and a QR that opens `/verify/<token>`.

## Integrations and what is not live

Each can be configured under **Administration → Integrations** (or with the environment variables in `.env.example`; organisation settings win). The Integrations page says plainly which ones are connected, and nothing pretends to have been sent when it was not.

**Set `APP_URL` to the public https address of the deployment.** Invitation and reset links, QR codes, the M-Pesa callback and the SMS delivery URL are all built from it.

- **M-Pesa (Safaricom Daraja).** Paybill or till (Buy Goods). Follows the M-Pesa Express contract: token cached for its hour, Nairobi-time timestamp, whole-shilling amounts (rounded up; the invoice is only credited what it owes), an account reference that keeps the invoice number unique within Safaricom's 12-character limit, and a check that the callback address is public https before a live prompt is sent. If the callback is slow or never arrives, **Check payment status** asks Safaricom directly (STK Query); the page also checks every few seconds for a minute and a half. Repeated callbacks are ignored. Failures are shown in everyday words (cancelled, wrong PIN, timed out, and so on). Without credentials payments are simulated, and the simulate buttons are off when `NODE_ENV=production`.
- **SMS (Africa's Talking).** Messages are sent to the documented messaging endpoint, in bulk where the text is shared (up to 100 numbers a request), and each number is recorded on its own: sent with its message id and cost, or failed with the reason (invalid number, no balance, blocked, and so on). Paste the delivery URL shown on the Integrations page into Africa's Talking (SMS → Delivery Reports) and messages move from "sent" to "delivered" or "failed". Without an account, broadcasts and overdue reminders are refused with a clear message instead of being quietly "recorded".
- **Email (any SMTP server).** Invitations and password-reset links are **emailed and also shown to the administrator**, with whether the mail server accepted the message. The self-service "forgot password" sends its email after the page has answered, so the response time never reveals whether an address has an account. The outbox keeps what was sent but never the one-time link.
- **AI engine (Anthropic).** Replaces the Genkit/Gemini flows of the prototype. It gives advice only and never writes to a record: a suggested response on citizen reports and completed inspections, a carbon estimate beside the factor-table figure (the table figure is the one to use, and a large disagreement is flagged), and a four-week outlook beside the straight-line trend. Records are sent to the AI engine fenced as data, answers are validated before they are shown, each person is limited to 30 questions an hour, and the audit trail records who asked and how many tokens it used, not what was said. Choose the model on the Integrations page (`claude-sonnet-5-5` by default).

### What has and has not been tested

- **Tested:** every call above against local stand-ins that mimic the providers' documented behaviour (`tests/integrations.test.ts`: Safaricom, Africa's Talking, a real SMTP server, and Anthropic's API), and the full flows in a browser against the built app (`tests/e2e/integrations.cjs`).
- **Not tested:** the real Safaricom, Africa's Talking, mail and Anthropic services. They were not reachable from where this was built, and the stand-ins only prove the platform does what the documentation says. Before launch, try each against its sandbox with real credentials (Daraja sandbox, Africa's Talking `sandbox` username, a test mailbox), and use the **Test connection** buttons.

### Screens, accessibility and phones: what has and has not been checked

- **Checked by script, 15 demo accounts plus the public pages:** every page at phone (390 px), tablet (820 px), laptop (1024 px) and desktop (1280 px) width, in light and dark at phone and desktop, and with the sidebar open and icon-only: axe-core (WCAG 2.x A and AA plus best practice) finds nothing; one `h1` and no skipped heading levels; one `main` landmark; no sideways scrolling at 390 px, and none at 320 px except where noted; a keyboard Tab pass on every page. Every dialog opens with a heading, takes focus, closes on Escape and returns focus. Every dialog form was submitted empty and the errors read in plain words, appear in the form, and move focus to the first field to fix.
- **Looked at by eye:** screenshots of the main accounts at both widths in light, and a sample in dark. Not every screen of every account was inspected at full size.
- **Sidebar:** each menu group folds and unfolds. A long menu starts with only the group you are in open; what you fold or open is remembered on that device, and going to a page opens its group. The icon-only sidebar shows one button per group, with the group's name in a tooltip. With no saved choice the sidebar starts icon-only below 1280 px wide, so tablets and small laptops give the room to the page.
- **Phones:** long tables and card lists default to a smaller page (10 rows for tables, 8 for card lists) unless the URL says otherwise; the Rows-per-page control still offers the larger sizes.
- **Not checked:** use with a real screen reader (VoiceOver, TalkBack, NVDA), a human review of reading order and wording across every screen, 400% zoom, forced-colours mode, reduced-motion preferences beyond the CSS rule. The axe scan finds only part of what can go wrong. An intermittent React hydration warning (error 418) showed up in about 4 of 2,000 audited views. It was later reproduced about 1 to 4 times in 300 fresh-browser loads of one page, only when the service worker is registered, and not at all in more than 1,000 loads with it blocked. It still appeared with the worker's request handling switched off, so the worker answering page requests is not the cause. In every captured case the page's HTML matched what the server sent, so the cause is still not known. The page recovers by drawing itself again, so nothing is lost. If it happens in real use, the server log gets one line starting `[hydration]` with the page, connection type and the pieces of text that differed (`src/components/hydration-watch.tsx`, `/api/diag/hydration`). Send that line to whoever maintains the code. It now also records the page shape, navigation type, whether the service worker was in control and how long after load it happened.

## Vehicle tracking

Fleet has a **Live map** of every vehicle, **track playback** for any day (time slider, play and pause, replay at up to 25 times speed), **Vehicle activity** reports (distance, driving time, stops, engine-on while stopped, speeding, and time at depots and dumpsites, with CSV), **Depots and dumpsites** to define the places worth timing, and a check of each pickup against where the vehicle actually was (on the collection's page and in the report). Trackers post to `POST /api/fleet/device` with a key per device; positions from drivers' phones are saved too. How to connect one, the exact format, what the numbers mean and what is not built (raw hardware protocols such as JT808, live video) are in [docs/TRACKERS.md](docs/TRACKERS.md).

Not tested: a real tracker or vendor platform, a phone's real GPS on the road, many vehicles over a long history. Distances are straight lines between positions.

## Eco rating and ESG score

**Insight → Eco rating and ESG** gives each collection and recycling organisation an eco rating (A to E, 1 to 5 stars) and an ESG score with Environmental, Social and Governance parts, worked out from its own records. Facilities show a site rating, the Overview shows both scores, an administrator can issue a certificate with a public check link, and a trend line shows how both scores move. The source documents name the pillars but give no formula, so the weights are EcoImpact's own. A NEMA officer or platform admin can change them in the app; each change is saved as a new version, and every certificate names the version it was issued under. How each measure is counted, the minimum records it needs and what is not done are in [docs/RATING.md](docs/RATING.md).

## Environment, carbon, management system and biodiversity

Business and consultancy accounts get **Environment** (electricity, fuel, water, wastewater and waste by site and month; meters and readings; targets; evidence files), **Carbon footprint** (scopes 1 to 3, partial for scope 3), an **ISO 14001-structured management system** (aspects, objectives, audits, findings), **Biodiversity** (habitats, species, restoration with survival checks), four report types with monthly or yearly scheduling, a **Consultancy** area where one firm works on several clients that have linked to it with their consent (with its own name and logo on the client PDFs), tracing of a business's own waste to the collector or recycler that weighed it, bulk import of past bills, a legal-requirements and permit register with expiry reminders, risks, documents, training and drills, corrective actions, and a **prepared → approved → verified** sign-off by an independent verifier with read-only access. The built-in emission factors are indicative and the Kenya grid value is a placeholder: confirm them before issuing any figure. How each part works, and what is not built or tested, is in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

## Two-step sign-in, help and training

- **Two-step sign-in** (authenticator-app codes, RFC 6238, checked against the RFC's own test vectors). **Optional by default**: anyone can turn it on from **Your account** (it is suggested to administrators, platform admins and accountants), and from then on they are asked for a code at every sign-in. An operator can make it compulsory for chosen roles with `TWO_FACTOR_ROLES` (for example `administrator,accountant`); it is never compulsory while `DEMO_LOGINS=1`. After the right password the person has a short-lived half-signed-in state that opens no page and no API; a role made compulsory that has not set it up is taken through setup first. Whoever sets it up sees ten single-use recovery codes once. A code cannot be used twice, five wrong codes lock the account for 15 minutes, and two people typing the same recovery code at once cannot both get in. An administrator can reset a colleague's two-step from **Users** (only within their own organisation, never their own), and `db:recover-account --reset-2fa` does it from the server. The secret is sealed with a key derived from `SESSION_SECRET`: **changing that secret breaks everyone's two-step sign-in**.
- **Help.** A **?** button on every page opens Call and WhatsApp for **0759 657 590** (`SUPPORT_PHONE`), with a second call line **0724 406 054** (`SUPPORT_PHONE_2`) and an Email button for **hello@ecoimpact.africa** (`SUPPORT_EMAIL`), with the person's name, role, organisation and current page already written into the WhatsApp message. `/help` lists common problems and works signed out; the sign-in page, the error pages and the offline page link to it. The number is also written into `public/sw.js` so the offline page can show it with no connection: change it there too if you change the setting.
- **Field guide.** `/help/field` is a one-page printable card for collectors and drivers (work with no signal, what "No connection. Nothing was saved" means, wait for "All synced"). It is saved on the phone with the other field pages so it opens with no signal. `docs/COLLECTOR-TRAINING.md` is a 15-minute session plan with a pass mark.
- **Privacy notice and terms** at `/privacy` and `/terms`. They take the company details from `LEGAL_ENTITY_NAME` (default EcoImpact), `LEGAL_ADDRESS` (left out when not set) and `LEGAL_EMAIL` (default hello@ecoimpact.africa). Have a lawyer review the wording before you rely on it, especially retention periods and liability.
- **Sign out** works from the account menu. Before this it silently did nothing in a real browser (the menu closed and removed the form before it could submit).
- **Checked:** the two-step flow in a browser on an empty production-style database (`tests/e2e/twofactor.cjs`), unit tests for the codes, lockout, replay, recovery, reset scoping, `db:create-admin` and `db:recover-account`, and the new pages with axe-core in light and dark at desktop and phone width. **Not checked:** a real authenticator app scanning the QR code (the code generator matches the RFC vectors and the otpauth link is the standard format), SMS or email delivery of the reset links, and the privacy and terms wording, which is a draft.

## Things to know before real use

- **Rates are configurable defaults, not advice.** EPR rates, targets and fees, landfill limits and emission factors in the seed data are illustrative. The default EPR fee model is "pay or prove" (a recovery target per material, with the fee charged on the shortfall), which is an interpretation. It is not fixed in the code: NEMA can change it under **EPR oversight → Fee rules** to charge every tonne placed, to stop credits counting, to exempt small producers below a tonnage, and to set a minimum fee. Rates and targets per material are edited on the same page. Changes apply to declarations sent afterwards; each declaration stores its own workings, so earlier ones and their invoices do not change. Check the rules you set against the regulations your customers fall under.
- **Payroll** uses PAYE bands (10/25/30/32.5/35%), personal relief KES 2,400, NSSF 6% up to KES 108,000, SHIF 2.75% (minimum KES 300) and the housing levy 1.5%. These came from published secondary sources. Confirm them with KRA, NSSF and SHA, and override them under **Settings** if they differ. Every one is editable there, including the PAYE bands (a bands editor with a live worked example and a reset to the built-in bands) and the SHIF minimum. Saved payroll runs keep their figures; a change applies from the next run. A payroll run needs a second person to approve it.
- **Manual steps.** Reward redemption records the request and notifies the county; handing over the reward is manual. Marketplace buyers receive an invoice and the seller records payment by hand.
- **Maps** need internet access for their background. The default is the free public OpenStreetMap server, which is fine for trying things out but not meant for a live service with many users: set `NEXT_PUBLIC_MAP_TILE_URL` and `NEXT_PUBLIC_MAP_ATTRIBUTION` (see `.env.example`) to a tile provider or your own server, then rebuild. The key is visible in the browser, so restrict it to your domain. When the background cannot load the map says so, keeps the pins on a plain grid, and every map with more than one place has a text list of the places beneath it. Checked in a browser with the tile server up (custom URL, tiles and attribution shown) and down (notice, pins and list shown). Not checked against a real provider with a real key, and see **Offline and weak signal** above for what is kept offline.
- **The AI engine's advice can be wrong.** It is labelled as advice on every screen, is not saved, and cannot change a record. Verified processing figures always come from the factor table.
- **Backups, monitoring and rate limiting at the edge** are for your hosting setup to provide. `/api/health` is there for load balancer checks.

## IoT bins

Each smart bin has its own key, shown once when the bin is added or its key is rotated. A sensor reports with:

```bash
curl -X POST http://localhost:9002/api/iot/bins \
  -H 'x-api-key: <bin key>' -H 'content-type: application/json' \
  -d '{"code":"B-001","fillPct":63,"batteryPct":90}'
```

The seeded demo bin `B-001` uses the key `ebk_demo_sensor_key_b001`. Remove the demo data before real use.
