# Environment, carbon, management system and biodiversity

These modules let a business, or a consultancy working for it, keep the records that an environmental management system (ISO 14001 structure), a carbon footprint and a biodiversity plan are built on. They sit beside the waste-chain features and use the same accounts, audit trail and report verification.

**What they are:** record-keeping, calculation and reporting. **What they are not:** a certification, a verified inventory, or legal advice. The platform does not certify anyone to ISO 14001, and a footprint from here is only as good as the records and emission factors behind it.

## Who uses it

| Account type | Roles | What they do |
|---|---|---|
| Business | `env_manager` (and `administrator`) | Enter bills and readings, set targets, keep the management-system and biodiversity records, make reports, decide which consultancy may help |
| Consultancy | `consultant` | Set up client workspaces, or link to existing ones with a code; open one client at a time and work in its records; put its own name and logo on the reports it prepares |
| Verifier | `verifier` | An independent organisation a client has given **read-only** access to. It reads records and evidence, and signs off or returns the client's approved reports. It cannot change anything |
| Platform | `platform_admin` | Can open any organisation, for support |

Waste operators and recyclers keep their existing menus. The new **Environment**, **Consultancy** and **Verification** menu groups appear only for business, consultancy and verifier accounts.

## 1. Environmental metrics (`/environment`)

- **Sites** (factory, farm, hotel, office…) with optional headcount and floor area for per-person and per-area figures.
- **Meters**: anything that is read. A *period* meter takes the amount from a bill. A *register* meter takes the running total on the dial and the platform works out use as the difference between readings (a lower reading is refused; the first reading only starts the register).
- **Entries** cover a period (first day to last day) and are spread across its days, so a bill from 20 March to 19 April is counted in March and April in proportion to the days. Overlapping entries for the same meter are refused so no day is counted twice. Entries cannot end in the future.
- **Metrics:** grid and solar electricity; diesel, petrol and LPG; refrigerant topped up; mains, borehole, harvested and reused water; wastewater discharged; general, recycled, organic and hazardous waste; business travel by road and air, staff commuting, freight carried by others. Derived figures: water taken in, renewable share, water reuse rate, waste diversion, CO2e.
- **Measured or estimated:** every entry says whether the figure came from a meter or bill (*measured*) or is a best guess (*estimated*). Reports show how much of each total is estimated, so a reader can see how firm a number is. The default is measured; an imported or hand-entered figure can be marked estimated.
- **Unusual readings:** an entry whose amount per day is more than twice, or less than 30% of, the average of the same meter's last 3 to 6 entries is kept but flagged **high** or **low**, and shown on the dashboard so someone checks it. With fewer than 3 earlier entries nothing is flagged.
- **Importing past bills (CSV):** on *Meters and readings*, **Import past bills** takes up to 1,000 rows (`site, metric, period_start, period_end, quantity, cost_kes, quality, meter, note`; a template can be downloaded). The file is checked first. If any row has a problem, nothing is saved and every problem is listed by row number (unknown site, unknown measure, dates reversed or in the future, overlap with an existing entry or with another row, a meter that shows a running total). One audited batch is written, with the file's SHA-256. A "check only" box tests a file without saving.
- **Dashboard:** last 12 months by month, change on the month before, and **Needs attention**: targets behind or past due, meters with no recent entry, unusual readings, and everything under *Alerts* below.
- **Targets:** "cut X by N% against a baseline, by a date". The baseline is a finished period of at least 30 days with records, worked out once and frozen. Progress compares the last 90 days with a straight line from baseline to goal and reports *achieved*, *on track*, *behind* or *no data* (never a guess when there is too little data).
- **Evidence files:** PDF, PNG, JPG, WEBP, CSV, TXT, XLSX, DOCX up to 5 MB, attached to an entry, target, site, audit, finding, handover, legal requirement, risk, document, training or drill, corrective action, habitat, species record, conservation activity or survival check. The type must match both the extension and the file's first bytes. Each file stores a SHA-256 fingerprint; uploads, downloads and deletes are in the audit trail. Files are stored in the database, so they are backed up with it and survive redeploys on hosts with no persistent disk.
- **Quiet meters:** a meter with a device key that has not sent anything for 72 hours is shown as quiet, on its row and in *Needs attention*. A device that has never reported counts from the day the meter was created.
- **Meters that report by themselves:** `POST /api/iot/meters` with header `x-api-key` and body `{ "code": "WA-01", "reading": 41890.5 }` (register meters) or `{ "code": "EL-01", "quantity": 120, "from": "2026-10-01", "to": "2026-10-31" }` (period meters). The key belongs to one meter, only its hash is stored, and a key cannot report for another meter. Demo key on a seeded database: `emk_demo_meter_key_m01` for meter `WA-01` of Rift Valley Dairies.

## Waste handovers: tracing a business's own waste (`/environment/handovers`, `/handovers`)

A business records each load it hands to a collector or recycler: site, day, kind of waste, weight, who received it, a reference. If the receiver is a collector or recycler **on the platform**, it is notified and confirms the weight on its own scale (and can link the manifest the load travelled on and the processing batch it ended up in).

- Until the receiver confirms, the business's waste figure for that day is an **estimate**. On confirmation the figure becomes the weighed one and counts as **measured**.
- A receiver that did not receive the load can mark it *not received* with a reason; the entry is removed from the business's records and the business is told why.
- A handover is refused if a waste amount already entered for that site covers the same day (so waste is never counted twice). Handovers may share a day with each other.
- Once a linked processing batch is **verified**, the business sees how many kg ended up recovered and the emissions avoided, counting only what the batch actually recovered. Reports show how much of the waste was weighed by the receiver and how much reached a verified batch.
- A handover not confirmed after 14 days appears in *Needs attention*.
- A receiver that is not on the platform can be typed in by name. Then nobody confirms it, and it stays an estimate.

## 2. Carbon footprint (`/footprint`)

Activity data × emission factor, grouped by the GHG Protocol scopes:

- **Scope 1:** fuel burned (diesel, petrol, LPG) and refrigerant gas lost (topped up at a service).
- **Scope 2:** purchased grid electricity (solar counts as zero).
- **Scope 3 (partial):** mains water, wastewater, waste to disposal, business travel by road and air, staff commuting, and freight carried by others (tonne-km). Purchased goods and services, capital goods, use of sold products, leased assets, investments and the other categories are **not** covered because the platform has no activity data for them. The footprint page says which are in and which are out.

Emissions avoided by verified recovery in the waste chain are shown beside the footprint and **never subtracted from it**.

### Emission factors: read this before issuing a figure

The built-in factors are **starting values, not official ones**. Fuel factors follow IPCC 2006 default combustion values; water, wastewater, waste and travel are the order of magnitude of published national sets; **the grid electricity factor (0.2 kg CO2e/kWh) is a placeholder for Kenya** and must be replaced with the figure your standard or auditor accepts. **Refrigerant has no built-in factor on purpose:** the figure depends on the gas (for example R134a is about 1,430 and R404A about 3,900 kg CO2e per kg). Until the organisation sets one and names the gas, the page shows *Not set* and warns that the total is lower than it should be. An organisation (or its consultant) can set its own factor per activity, with the source written down; the change is audited and flagged on the page and in reports. Changing a factor changes every period, past ones included, so re-issue reports after doing it.

## 3. Consultancy and the management system (`/consultancy`, `/ems`)

**Consultancy access is consent-based.** A consultancy reaches a client's environmental records (nothing else of theirs) only through an *active link*, created in one of two ways:

1. The consultancy **sets up the client's workspace** (a new business organisation, linked from the start; it can invite a manager by email who then runs it).
2. A client that already uses the platform creates a **sharing code** (`ECO-XXXX-XXXX`, one use, 7 days, only the hash stored) and gives it to the consultancy.

Either side can end a link at any time and it stops working at once. What the consultant entered stays in the client's records, marked as entered by a consultant, and everything is audited under the consultant's own name. A consultant opens one client at a time; the choice is held in a cookie and re-checked against the links on every request, and every server function checks access again for the organisation it is asked to use.

**Verifiers.** A client can also create a code **for a verifier** (the code carries its kind; a consultancy cannot redeem a verifier code or the reverse). A verifier link is read-only: the role has no write permission and every write function refuses it. A verifier sees only the clients that linked to it, and can end the link too.

**ISO 14001 structure:** environmental aspects register (severity × likelihood, 12 or more is treated as significant), objectives linked to an aspect and to a measured target, audits (internal, external) and management reviews, findings with ISO clause, owner, due date and closure note, and the date of the last internal audit and management review. Also kept:

- **Legal and other requirements** (`/ems/legal`): laws, permits and licences, customer requirements and voluntary commitments, with authority, reference, owner, issue and expiry dates and a review interval. A permit can be renewed (new expiry, audited) or retired.
- **Risks and opportunities** (`/ems/risks`, clause 6.1): likelihood × impact (12 or more is high), the action chosen, owner, status and review date.
- **Documented information** (`/ems/documents`): policy, procedures and plans with version, approval date and next review. The file itself is attached as evidence. Recording a new version stores the version, its approval date and the next review date.
- **Training and emergency drills** (`/ems/readiness`): when, who took part, who ran it, the outcome and when it is next due. Only the latest session of each title counts as due.
- **Corrective actions** (on `/ems`, under each finding): what will be done, root cause, owner, due date, and a status of *open*, *in progress*, *done* or *checked and effective*. A nonconformity **cannot be closed** until it has at least one action, every action is finished, and each one marked done has been checked and the check written down. Actions can also be raised without a finding (for example after an incident).

This helps keep the records an auditor asks for. It does not decide conformity.

## 4. Biodiversity and conservation (`/biodiversity`)

Habitat areas with condition (good, fair, poor) and optional coordinates; species records (kind, count, IUCN category as recorded by the person, method, observer, optional coordinates); conservation work (tree planting, restoration, invasive species removal, wetland rehabilitation, fencing, monitoring, awareness); and **survival checks** for plantings (trees alive against trees planted; more than were planted is refused). Species richness counts each species once by scientific name, or common name if there is none. IUCN categories are typed in, not looked up. A **map** shows sites, habitat areas and species records that have coordinates (threatened species in a different colour); records with no position are listed but not drawn. Photos, survey sheets or permits can be attached to a species record, a conservation activity or a habitat.

## Alerts

One list, `attentionItems`, feeds the dashboard and the daily job. It covers: permits and requirements that are expired or expire within 30 days, requirements overdue for review, documents overdue for review, training and drills past their next date, risks overdue for review, corrective actions and audit findings past their date, quiet meters, and handovers waiting more than 14 days for a receiver.

`npm run env:alerts` (run it daily, see `docs/DEPLOYMENT.md`) does three things:

1. **In the app.** Each item is sent once to the organisation as a notification. Each item has a key that includes the date it is about, so a renewed permit is announced again for its new expiry and a repeat run the same day sends nothing.
2. **By email.** Items that have not yet been emailed go out in **one digest per person**, to each active person in the organisation who manages its environmental records (`env_manager` and `administrator`). The email lists what needs action now first, then what is coming up, each with its link, and never repeats an item already emailed. A consultancy or verifier is not written to, because the alerts are about the client's own records.
3. **By text message, for urgent items only.** An item is urgent if it has **already expired or is overdue** (a permit, a corrective action, an audit finding), or if a **permit or legal requirement expires within 7 days**. Everything else (reviews due, training, quiet meters, unconfirmed handovers, permits more than a week away) stays in the app and the email. Each person who manages the records, has a **Kenyan mobile number** on their account and has not switched texts off gets **one text a day** naming the urgent items that have not been texted before, with a link. It is kept to about 300 characters; what does not fit is counted ("+3 more").

Each person controls their own emails under **Your account → Email reminders** (on by default). Switching it off stops that person's emails only. The in-app list and everyone else's emails are unchanged, and the change is in the audit trail.

How sending behaves:

- An item is marked as emailed only once at least one message is accepted. If every send fails (mail server down, wrong login), the items go out in the next day's digest. If one person's address is refused and another's accepted, the item counts as emailed and the refused person misses it; the failure is in the outbox.
- If nobody can be written to (everyone switched the emails off), nothing is marked, so a person who switches the emails on later still hears about what is still outstanding.
- The first run after upgrading to migration 0011 emails the items that are **still outstanding** and were announced in the app before, once.
- With no mail server connected, nothing leaves the platform: the digest is recorded in the message outbox as *logged* and the items count as emailed. Connect SMTP under **Administration → Integrations** first.
- A long list is cut at 20 items with a count of the rest.

Texts are set up by each person under **Your account → Text-message alerts**: their mobile number (stored as 2547…, the form the SMS provider needs; leave it empty to remove it) and a switch, on by default. There was no place to enter a phone number before migration 0012, so **nobody receives texts until they add their number**, apart from the seeded demo users. The audit trail records that a number was set, removed or switched, but not the number.

How texting behaves:

- An item is marked as texted only once at least one message is accepted, with the same rules as the email: if every send fails it is tried again at the next run, and with nobody to text nothing is marked.
- The first run after upgrading to migration 0012 texts people who have a number about urgent items that are **still outstanding** and were announced before, once.
- Texting uses the SMS provider under **Administration → Integrations** (Africa's Talking). Without one, nothing leaves the platform: the text is recorded in the message outbox as *logged* and the items count as texted. Each text costs SMS credit with the provider, once per person per day at most.
- Only Kenyan mobile numbers are accepted. A number the provider refuses counts as a failed send, visible in the outbox.
- A text is not a delivery guarantee: *sent* means the provider accepted it, and the phone may be off or out of coverage. The email and the in-app list are the record.

## Prepared, approved, verified

Each environmental report has a review state, shown on its page, in the PDF and on the public check page:

1. **Prepared**: generated, by the organisation or by its consultancy.
2. **Approved**: someone in the organisation (`env_manager` or `administrator`) says it accepts the figures. A consultancy **cannot** approve on a client's behalf.
3. **Verified**, or **returned**: a verifier linked to the client signs it as checked, or sends it back with a written reason. A verifier cannot act before the organisation has approved.

Sign-offs are recorded with the signer, their organisation, the time and the report's fingerprint. A report whose stored figures no longer match its fingerprint cannot be approved or verified. A returned report stays returned: the organisation corrects its records and generates a new one. The public check page shows who signed and when, never the notes.

**This is a workflow on the platform, not accredited verification.** A verifier here is whoever a client chooses to give access to. Nothing checks that it is accredited under ISO 14064-3 or any scheme, and the platform makes no claim that a "verified" report meets a regulator's or a buyer's requirements.

## Reports

Four report kinds (environmental performance, carbon footprint, biodiversity, management-system review) use the same fingerprint and public check link as the other reports. A consultant makes them for the client they have open; the PDF then carries the consultancy's name and logo (set under **Report branding**; PNG or JPG up to 300 KB, plus one line for the foot of the page), a chart for each main measure drawn from the figures saved with the report, every figure, who has signed it, and a code to check it online. The consultancy's name is fixed in the report when it is made; the logo and foot line are read when the PDF is drawn. **Scheduled reports:** switch a report on monthly or yearly under **Reports**; the daily job `npm run reports:run-scheduled` makes each one once for the period that has just ended and notifies the organisation. See `docs/DEPLOYMENT.md` for the cron line.

## What has not been tested

- Handovers against a real collector's or recycler's workflow, and the link to manifests and processing batches beyond the seeded and tested cases.
- Any real verifier's view of the sign-off screens. The flow is covered by tests; whether it satisfies an assurance provider is not known.
- The CSV import with a real consultancy's spreadsheets (the template and the rules are tested; real files are messier).
- Alerts over time: the daily job is tested for once-only sending and retry, but not run for weeks against real data. Digest emails were tested against a stand-in sender and the outbox, not a real mail server or inbox, so check how they look and where they land (spam folders) before relying on them.
- The biodiversity map's background tiles in the build environment (it has no outside network); the markers and legend were checked.
- Real utility meters, data loggers or sub-metering hardware (only the HTTP endpoint, against simulated calls).
- Any emission factor against an official source (see above).
- Uploads on a hosted instance with very large files or many files (limit is 5 MB each; storage is the database).
- A real consultancy's workflow over months. The consent flow is covered by tests; whether the screens suit the way a firm works is not known yet.
- Certification: nothing here has been reviewed by a certification body.
