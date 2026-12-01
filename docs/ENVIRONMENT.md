# Environment, carbon, management system and biodiversity

These modules let a business, or a consultancy working for it, keep the records that an environmental management system (ISO 14001 structure), a carbon footprint and a biodiversity plan are built on. They sit beside the waste-chain features and use the same accounts, audit trail and report verification.

**What they are:** record-keeping, calculation and reporting. **What they are not:** a certification, a verified inventory, or legal advice. The platform does not certify anyone to ISO 14001, and a footprint from here is only as good as the records and emission factors behind it.

## Who uses it

| Account type | Roles | What they do |
|---|---|---|
| Business | `env_manager` (and `administrator`) | Enter bills and readings, set targets, keep the management-system and biodiversity records, make reports, decide which consultancy may help |
| Consultancy | `consultant` | Set up client workspaces, or link to existing ones with a code; open one client at a time and work in its records |
| Platform | `platform_admin` | Can open any organisation, for support |

Waste operators and recyclers keep their existing menus. The new **Environment** and **Consultancy** menu groups appear only for business and consultancy accounts.

## 1. Environmental metrics (`/environment`)

- **Sites** (factory, farm, hotel, office…) with optional headcount and floor area for per-person and per-area figures.
- **Meters**: anything that is read. A *period* meter takes the amount from a bill. A *register* meter takes the running total on the dial and the platform works out use as the difference between readings (a lower reading is refused; the first reading only starts the register).
- **Entries** cover a period (first day to last day) and are spread across its days, so a bill from 20 March to 19 April is counted in March and April in proportion to the days. Overlapping entries for the same meter are refused so no day is counted twice. Entries cannot end in the future.
- **Metrics:** grid and solar electricity; diesel, petrol and LPG; mains, borehole, harvested and reused water; wastewater discharged; general, recycled, organic and hazardous waste; road travel. Derived figures: water taken in, renewable share, water reuse rate, waste diversion, CO2e.
- **Dashboard:** last 12 months by month, change on the month before, what needs attention (targets behind or past due, meters with no recent entry, overdue findings).
- **Targets:** "cut X by N% against a baseline, by a date". The baseline is a finished period of at least 30 days with records, worked out once and frozen. Progress compares the last 90 days with a straight line from baseline to goal and reports *achieved*, *on track*, *behind* or *no data* (never a guess when there is too little data).
- **Evidence files:** PDF, PNG, JPG, WEBP, CSV, TXT, XLSX, DOCX up to 5 MB, attached to an entry, target, audit, finding, species record or activity. The type must match both the extension and the file's first bytes. Each file stores a SHA-256 fingerprint; uploads, downloads and deletes are in the audit trail. Files are stored in the database, so they are backed up with it and survive redeploys on hosts with no persistent disk.
- **Meters that report by themselves:** `POST /api/iot/meters` with header `x-api-key` and body `{ "code": "WA-01", "reading": 41890.5 }` (register meters) or `{ "code": "EL-01", "quantity": 120, "from": "2026-10-01", "to": "2026-10-31" }` (period meters). The key belongs to one meter, only its hash is stored, and a key cannot report for another meter. Demo key on a seeded database: `emk_demo_meter_key_m01` for meter `WA-01` of Rift Valley Dairies.

## 2. Carbon footprint (`/footprint`)

Activity data × emission factor, grouped by the GHG Protocol scopes:

- **Scope 1:** fuel burned (diesel, petrol, LPG).
- **Scope 2:** purchased grid electricity (solar counts as zero).
- **Scope 3 (partial):** mains water, wastewater, waste to disposal, road travel. Other Scope 3 categories (purchased goods, transport and distribution, commuting, and so on) are **not** covered because the platform has no activity data for them.

Emissions avoided by verified recovery in the waste chain are shown beside the footprint and **never subtracted from it**.

### Emission factors: read this before issuing a figure

The built-in factors are **starting values, not official ones**. Fuel factors follow IPCC 2006 default combustion values; water, wastewater, waste and travel are the order of magnitude of published national sets; **the grid electricity factor (0.2 kg CO2e/kWh) is a placeholder for Kenya** and must be replaced with the figure your standard or auditor accepts. An organisation (or its consultant) can set its own factor per activity, with the source written down; the change is audited and flagged on the page and in reports. Changing a factor changes every period, past ones included, so re-issue reports after doing it.

## 3. Consultancy and the management system (`/consultancy`, `/ems`)

**Consultancy access is consent-based.** A consultancy reaches a client's environmental records (nothing else of theirs) only through an *active link*, created in one of two ways:

1. The consultancy **sets up the client's workspace** (a new business organisation, linked from the start; it can invite a manager by email who then runs it).
2. A client that already uses the platform creates a **sharing code** (`ECO-XXXX-XXXX`, one use, 7 days, only the hash stored) and gives it to the consultancy.

Either side can end a link at any time and it stops working at once. What the consultant entered stays in the client's records, marked as entered by a consultant, and everything is audited under the consultant's own name. A consultant opens one client at a time; the choice is held in a cookie and re-checked against the links on every request, and every server function checks access again for the organisation it is asked to use.

**ISO 14001 structure:** environmental aspects register (severity × likelihood, 12 or more is treated as significant), objectives linked to an aspect and to a measured target, audits (internal, external) and management reviews, findings with ISO clause, owner, due date and closure note, and the date of the last internal audit and management review. This helps keep the records an auditor asks for. It does not decide conformity.

## 4. Biodiversity and conservation (`/biodiversity`)

Habitat areas with condition (good, fair, poor); species records (kind, count, IUCN category as recorded by the person, method, observer, optional coordinates); conservation work (tree planting, restoration, invasive species removal, wetland rehabilitation, fencing, monitoring, awareness); and **survival checks** for plantings (trees alive against trees planted; more than were planted is refused). Species richness counts each species once by scientific name, or common name if there is none. IUCN categories are typed in, not looked up.

## Reports

Four report kinds (environmental performance, carbon footprint, biodiversity, management-system review) use the same fingerprint and public check link as the other reports. A consultant makes them for the client they have open. **Scheduled reports:** switch a report on monthly or yearly under **Reports**; the daily job `npm run reports:run-scheduled` makes each one once for the period that has just ended and notifies the organisation. See `docs/DEPLOYMENT.md` for the cron line.

## What has not been tested

- Real utility meters, data loggers or sub-metering hardware (only the HTTP endpoint, against simulated calls).
- Any emission factor against an official source (see above).
- Uploads on a hosted instance with very large files or many files (limit is 5 MB each; storage is the database).
- A real consultancy's workflow over months. The consent flow is covered by tests; whether the screens suit the way a firm works is not known yet.
- Certification: nothing here has been reviewed by a certification body.
