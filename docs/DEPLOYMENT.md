# Deploying EcoImpact

A one-page runbook for putting EcoImpact on a server, keeping it running, and getting back in when something goes wrong. It assumes Docker. Without Docker you need Node 22, PostgreSQL 16 and a process manager; the same steps apply.

## What you need

- A small Linux server (2 CPUs and 4 GB of memory is enough for a pilot) with Docker and Docker Compose.
- A domain name, for example `app.yourcompany.co.ke`, pointing at the server.
- HTTPS in front of the app. EcoImpact does not terminate TLS itself. Caddy is the easiest option (see below).
- The credentials for the services you will switch on: M-Pesa (Daraja), Africa's Talking, an SMTP mailbox, and optionally an Anthropic key and a map tile provider.

## Settings (environment variables)

Put them in a file called `.env` next to `docker-compose.yml`. Never commit it.

| Setting | Required | What it is |
|---|---|---|
| `SESSION_SECRET` | yes | A long random string: `openssl rand -base64 48`. **Never change it once people are using the system.** It signs sign-ins and also seals the API keys and two-step secrets stored in the database. Changing it signs everyone out, makes saved integration keys unreadable (they must be entered again) and breaks every person's two-step sign-in (each must be reset). Keep a copy somewhere safe, apart from the server. |
| `POSTGRES_PASSWORD` | yes | A strong password for the database. The compose file defaults to a weak one. |
| `APP_URL` | yes | The public address with `https://`, for example `https://app.yourcompany.co.ke`. Links in emails, M-Pesa callbacks and QR codes start here. |
| `DEMO_LOGINS` | must be `0` | Leave it at `0`. At `1` the sign-in page shows the demo accounts and nobody is required to use two-step sign-in. |
| `TWO_FACTOR_ROLES` | no | Roles that must use two-step sign-in. Not set (the default): it is optional for everyone, and anyone can turn it on from **Your account**. To make it compulsory, list roles, for example `administrator,accountant`. Administrators, platform admins and accountants are told it is suggested for them. |
| `SUPPORT_PHONE_2` | no | A second number shown beside the first, for calls only. Default `0724406054`. Also written into `public/sw.js`. |
| `SUPPORT_EMAIL` | no | The address shown on the Help page and the ? menu, with an Email button. Default `hello@ecoimpact.africa`. |
| `SUPPORT_PHONE` | no | The number shown under Get help. Default `0759657590`. If you change it, also change the number in `public/sw.js`, which shows it on the offline page. |
| `LEGAL_ENTITY_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` | no | Company details on the privacy notice and terms. They default to `EcoImpact`, no address, and `hello@ecoimpact.africa`. |
| `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION` | recommended | A map tile provider. **Read when the app is built**, so set them before `docker compose build`, and rebuild if you change them. See `.env.example`. |
| `MPESA_*`, `AT_*`, `SMTP_*`, `ANTHROPIC_*` | as needed | See `.env.example`. Administrators can also enter these under **Integrations** in the app, and those win. |
| `DB_POOL_MAX` | no | Database connections per app instance. Default is fine for a pilot. |

In production, without M-Pesa credentials the invoice page and the client portal do not offer a payment prompt (a note explains that M-Pesa is not switched on); the "simulate payment" buttons exist only outside production.

## First deployment

1. Copy the project to the server and create `.env` as above.
2. Build and start: `docker compose up -d --build`. The database is migrated automatically each time the app starts. **Do not run `npm run db:seed` or `npm run db:reset` on a real system.** The seed loads demo organisations with a shared password, and a reset deletes everything.
3. Create the first administrator. No password is chosen or shown; you get a one-time link.
   ```
   docker compose exec app npm run db:create-admin -- --org "Your Company Ltd" --name "Full Name" --email you@yourcompany.co.ke --load-reference
   ```
   `--load-reference` loads starting emission factors, regulator fee schedule and EPR rates. **Their figures are illustrative.** Replace them with real ones before you report or invoice anything. Leave the flag off if you would rather enter everything yourself.
4. Open the link it prints, choose a password, sign in. Then open **Your account** and turn on two-step sign-in (optional, but suggested for administrators): scan the QR code with an authenticator app, type the code, and **save the ten recovery codes** somewhere safe.
5. Add everyone else from **Administration → Users → Invite someone**. They each need their own email address, which is also their username.
6. Enter the integrations under **Integrations** (or in `.env`), and use each one's test button.

## Deploying on Render

`render.yaml` in the project root describes the service, so Render can create it for you. The steps, with Neon as the database:

1. **Database.** In Neon, use the `production` branch (never the `dev` branch) and copy its **direct** connection string (turn "Connection pooling" off). Put Render in the Neon project's region if Render offers it (Neon Frankfurt pairs with Render Frankfurt).
2. **Code on GitHub.** Push the project to a private GitHub repository. `.env` is ignored by Git and must stay out. `render.yaml` has to sit at the repository root; if the project is in a sub-folder, add `rootDir: <folder>` under the service.
3. **Create the service.** Render dashboard > **New > Blueprint**, connect the repository, and fill in the values it asks for: `DATABASE_URL`, `SESSION_SECRET` (`openssl rand -base64 48`, kept somewhere safe), `LEGAL_*`. `DEMO_LOGINS` is already `0`.
4. **First deploy** builds, applies migrations on start, and shows an `onrender.com` address. Open `/api/health`; it should say `{"ok":true}`.
5. **Set `APP_URL`** to that address (or your own domain) under the service's **Environment** tab and save; Render redeploys. Add `NEXT_PUBLIC_MAP_TILE_URL` and `NEXT_PUBLIC_MAP_ATTRIBUTION` the same way if you use a map provider (they are read at build time).
6. **Create the first administrator from your own computer**, because free services have no shell. In Git Bash, in the project folder:
   ```
   DATABASE_URL="<production direct string>" APP_URL="https://<your address>" npm run db:create-admin -- --org "Your Company Ltd" --name "Full Name" --email you@yourcompany.co.ke --load-reference
   ```
   Open the link it prints. Do not run `db:seed` or `db:reset` against production.

Things to know:

- A **free** service sleeps after 15 minutes without traffic and takes about a minute to wake. Use a paid instance for real users. Free services have no shell, no pre-deploy command and no cron jobs; the start command above runs the migrations instead.
- If the build stops with "JavaScript heap out of memory", the build machine for your plan is too small: move to a larger instance for the build.
- The nightly jobs (`db:snapshot-ratings`, `db:prune-positions`, `reports:run-scheduled`, `billing:auto`) need a scheduler. A Render Cron Job is a paid service; a scheduled GitHub Actions workflow that runs the same npm scripts with `DATABASE_URL` as a secret works for free.
- Updates: push to `main` and Render redeploys. Take a Neon backup (a branch from `production`) first when a release changes the database.

## HTTPS with Caddy

Install Caddy on the server and use a `Caddyfile` like this. Caddy gets and renews the certificate by itself.

```
app.yourcompany.co.ke {
    reverse_proxy localhost:9002
}
```

Caddy sets the `X-Forwarded-For` header the app uses for the sign-in records. If you use another proxy, make sure it sets or overwrites that header, and that port 9002 is not reachable from the internet except through it.

## Backups

The database is everything: there are no uploaded files on disk.

Daily backup, kept off the server (cron, as a user that can run docker):

```
0 2 * * * cd /opt/ecotrack && docker compose exec -T db pg_dump -U ecotrack -Fc ecotrack > /backups/ecotrack-$(date +\%F).dump
```

- Copy the files to another place every day (another server or cloud storage). A backup on the same disk is not a backup.
- Keep at least 30 days.
- **Test a restore once before launch, then every month.** To restore into a fresh database:
  ```
  docker compose exec -T db createdb -U ecotrack ecotrack_restore
  docker compose exec -T db pg_restore -U ecotrack -d ecotrack_restore < /backups/ecotrack-2026-11-01.dump
  ```
  Then point a test copy of the app at `ecotrack_restore` and sign in.
- Also keep a copy of `.env`, above all `SESSION_SECRET`. A backup restored with a different secret loses the saved integration keys and everyone's two-step sign-in.

## Watching it

- `https://your-address/api/health` returns 200 when the app can reach the database and 503 when it cannot. Point an uptime monitor at it (UptimeRobot, Better Stack and similar all have free plans) and have it message your phone.
- Logs: `docker compose logs -f app`. Lines worth knowing:
  - `[hydration]` a page drew itself differently in a browser than on the server. It repairs itself; send the line to whoever maintains the code.
  - `[action]` an unexpected error in something a person did. Anything here is worth looking at.
  - `[sms …]`, `[email …]` appear when the real service is not connected.
- Disk space and database size: check monthly.
- Rate limiting at the edge (for example Cloudflare, or limits in Caddy/Nginx) is not built in. Sign-in does lock an account for 15 minutes after five wrong attempts.

## Vehicle tracking history

If you use trackers (see TRACKERS.md), the positions table grows every day. Delete old rows weekly, keeping what you decide to keep (180 days here):

```
0 3 * * 0  cd /path/to/ecotrack && docker compose exec -T app npm run db:prune-positions -- --days 180
```

Trackers post over HTTPS to `/api/fleet/device` with a key per device, so the address must be public. Devices that only speak raw TCP (JT808, GT06) cannot post there directly, and a web service on Render cannot accept raw TCP either; use the vendor's cloud platform to forward positions, or run a small gateway elsewhere.

## Eco rating history

The trend line on the Eco rating and ESG page is filled by one reading per organisation per day. The page takes today's reading when someone opens it, but a cron job makes sure there is one even on quiet days:

```
30 2 * * *  cd /path/to/ecotrack && docker compose exec -T app npm run db:snapshot-ratings
```

The first time anyone opens the trend for an organisation, the past 12 weeks are rebuilt from dated records and drawn as hollow markers. To rebuild further back: `npm run db:snapshot-ratings -- --backfill-weeks 26`.

## Environmental alerts

Permits about to expire, overdue corrective actions and reviews, quiet meters and unconfirmed handovers are sent by one daily job, in three ways: as a notification in the app, as one email digest per person who manages the organisation's environmental records, and, for urgent items only (expired, overdue, or a permit expiring within a week), as one text message a day to people who have added a mobile number. Each person can switch their own emails and texts off under **Your account**. Each item is sent once; running the job twice in a day sends nothing the second time, and an email that failed is tried again the next day.

```
45 3 * * *  cd /path/to/ecotrack && docker compose exec -T app npm run env:alerts
```

**The emails need a mail server.** Set one up under **Administration → Integrations** (or the `SMTP_*` settings) before relying on them. Without one, the digest is only recorded in the message outbox. Set `APP_URL` too, because the links in the email start with it. **The texts need an SMS provider** under the same page (Africa's Talking) and cost SMS credit; without one they are only recorded in the outbox.

The same job also sends **vehicle paper reminders**: for each active vehicle, the NEMA transport permit, inspection and insurance dates are checked, and the organisation is notified once when one expires within 30 days and again, once, when it has expired. Renewing a paper to a new date starts a fresh cycle. These appear in the app only (bell, linked to **Fleet**); a vehicle whose NEMA permit has expired is also blocked from dispatch on manifests.

On Render's free tier use a scheduled GitHub Actions workflow in the same way as the other nightly jobs. The dashboard's *Needs attention* list is always current whether or not the job runs; the job only adds the notification and the email.

## Billing: monthly drafts and overdue reminders

One daily job does both, and neither sends anything a person has not been able to check first.

```
15 4 * * *  cd /path/to/ecotrack && docker compose exec -T app npm run billing:auto
```

**Monthly drafts.** From the 1st, the job prepares one **draft** invoice for every active client on a plan, for the month that has just ended (so a per-pickup plan is billed on the pickups actually recorded). It does this once per organisation and month, and a client who joined after the month ended is not billed for it. The finance team (everyone who can write to the books) gets a notification and an email saying how many drafts are waiting.

A draft has a temporary `DRAFT-…` number, is **not in the books** and **cannot be seen or paid by the client**. Under **Finance → Invoices** finance can open each one, change the description, quantity, price or payment terms, or **discard** it (for a client who should not be billed; a discarded draft is not made again for that month). **Approve and send** gives the invoice its real number, posts it to the books and sends it: by **email with the PDF attached** where the client has an email address, by **text** where there is only a phone number, and as a notice in the **client portal** where the client has portal access. A client with none of these is named so finance can send it themselves. **Approve and send all** does the same for every draft, after a confirmation. Approving twice cannot send anything twice, and an invoice that failed to send can be sent again from its page.

Anyone can still prepare drafts by hand from **Clients → Prepare monthly invoices**, for any month; it makes exactly the same drafts and skips clients who already have one. The default month is the one just ended.

**Overdue reminders.** An unpaid client invoice is reminded about at **7, 14 and 30 days past its due date**, once at each stage, by email and by text where the client has an address or a mobile number. A message goes out only once at least one channel accepted it, so a failure is tried again the next day and a client with no contact details is reminded as soon as some are added. If the job has been off for a while, only the latest stage is sent. A reminder sent by hand with **Text overdue clients** holds the automatic one back for three days. At 30 days the finance team is told once, in the app, to follow up in person; nothing is sent after that.

Each organisation can switch either part off under **Administration → Settings** (both are on by default). The emails and texts need the mail server and SMS provider under **Integrations**; without them each message is only recorded in the outbox as *logged*. The Finance page always shows drafts waiting and clients not yet billed, whether or not the job runs.

## Scheduled environmental reports

Reports that organisations have switched on under **Reports → Scheduled reports** are made by one daily job. It is safe to run every day: each report is made once for the period that has just ended (the last full month, or the last calendar year).

```
15 3 * * *  cd /path/to/ecotrack && docker compose exec -T app npm run reports:run-scheduled
```

On Render's free tier use a scheduled GitHub Actions workflow that runs `npm run reports:run-scheduled` with `DATABASE_URL` as a secret, as for the other nightly jobs.

Evidence files are stored in the database (up to 5 MB each), so the daily database backup already includes them. Plan backup size accordingly.

## Updating

1. Take a backup first.
2. Get the new code, then `docker compose up -d --build`. Migrations run on start.
3. Open `/api/health`, sign in, check a few pages.
4. Migrations only go forward. Migrations 0010 to 0012 add two enum values (`verifier` for organisation type and role), new tables and four columns (`users.env_alert_emails` and `users.env_alert_sms`, both on for everyone, `env_alert_log.emailed_at` and `env_alert_log.sms_at`); they do not change existing rows, and existing entries become *measured*, existing links and codes *write*. To go back, restore the backup into the database and run the old version.

## Getting back in

- **Forgot a password:** the **Forgot your password** link, which needs email working. Or an administrator uses **Users → Reset link**.
- **Lost phone and recovery codes:** an administrator opens **Users** and chooses **Reset two-step** for that person (check it really is them first). They sign in with their password and set it up again.
- **The only administrator is locked out, or email is not working:** on the server run
  ```
  docker compose exec app npm run db:recover-account -- --email person@yourcompany.co.ke
  docker compose exec app npm run db:recover-account -- --email person@yourcompany.co.ke --reset-2fa
  ```
  The first unlocks the account and prints a one-hour password link. The second also clears two-step sign-in so it can be set up again. Both are written to the audit trail.

## Before you tell users it is live

- [ ] `DEMO_LOGINS=0`, and the sign-in page shows no demo accounts.
- [ ] `APP_URL` is the real `https://` address, and `SESSION_SECRET` and `POSTGRES_PASSWORD` are new and stored safely.
- [ ] You can sign in as the first administrator, and if you turned two-step sign-in on, it works from your phone.
- [ ] Backup ran, copied off the server, and a restore was tested.
- [ ] Uptime monitor on `/api/health` messages your phone.
- [ ] Map tile provider set, built in, and checked on a map page.
- [ ] One real M-Pesa payment, one SMS and one invitation email went through.
- [ ] Privacy notice and terms: company details correct and the wording reviewed.
- [ ] Tax and fee figures checked against current rules: PAYE bands, NSSF, SHIF, housing levy, EPR rates. Reference data loaded with `--load-reference` is illustrative.
- [ ] Registered with the Office of the Data Protection Commissioner as the law requires. Ask your lawyer.
- [ ] Collectors trained (see `docs/COLLECTOR-TRAINING.md`) and each knows the support number.
- [ ] Start with one organisation and a few people for a week or two, with someone watching the logs.

## What has not been tested

Everything was tested on a development machine against mock servers. Not yet tested: the real M-Pesa, Africa's Talking, email and map-tile services, real phones on real mobile networks, a real GPS tracker or vendor platform, a screen reader, and load with many users at once. The first week is the real test.
