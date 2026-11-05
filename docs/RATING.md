# Eco rating and ESG score

Open **Insight → Eco rating and ESG**. Each collection and recycling organisation gets two scores, worked out from the records it keeps in EcoImpact. Regulators, municipalities, funders, producers and NGO partners see a league of all organisations and can open any one. Everyone else sees their own organisation. Facilities also show a site-level eco rating in the Facilities table, and the Overview shows both scores for operators and recyclers.

## Where the method comes from

The EcoTrack Application Documentation (section 6) names the pillars of an eco-rating and compliance framework: segregation at source, licensed transporters, designated disposal, recycling infrastructure and processes, hazardous waste, monitoring and continuous improvement, and transparent reporting. **It gives no weights, thresholds or formula.** The prototype's stars and E/S/G numbers were fixed sample values, and its `calculateCarbonCredit` flow asked an AI for a letter grade with no calculation. So the weights below are EcoImpact's own starting point (method version 1). They are shown on the page and can be changed in the app (see Changing the weights).

Nothing is estimated by AI and nothing is self-declared. Every figure is a count or a weight from records in the platform.

## How a measure works

A measure is a share of real records, scored 0 to 100. Each needs a minimum number of records before it counts. If it has fewer, it is left out and its weight is shared among the measures that remain. Missing evidence is never scored as zero and never as full marks. **Coverage** says how much of the method has records behind it. A score is shown at 50% coverage or more, and a certificate can only be issued at 75% or more.

Records counted: the last 30, 90 (default), 180 or 365 days. Licences, permits and insurance are checked as they stand today.

## Eco rating (weights add to 100)

| Measure | Weight | What is counted |
|---|---|---|
| Material recovery | 40 | (received − residue) ÷ received, over processed and verified batches. For a collector, the batches that processed the loads it delivered. Minimum 3 batches. |
| Segregation at source | 20 | Share of collected weight not rejected at receipt. Minimum 5 pickups. |
| Chain-of-custody integrity | 25 | Delivered manifests that were not disputed and weighed in within 5% of declared weight. Minimum 3. |
| Independent verification | 15 | Share of processed batches verified by an independent reviewer. Minimum 3 batches. |

Grades and stars: A (5 stars) from 85, B (4) from 70, C (3) from 55, D (2) from 40, E (1) below 40.

A facility's rating uses only what happened at that site (recovery, custody, verification). Segregation, social and governance belong to the organisation.

## ESG score

E, S and G are each scored from their own measures, then combined: **Environmental 40%, Social 30%, Governance 30%.**

| Pillar | Measure | Weight in pillar | What is counted |
|---|---|---|---|
| E | Material recovery | 40 | As above |
| E | Segregation at source | 15 | As above |
| E | Monitoring within limits | 25 | Landfill gas, leachate and groundwater readings inside their legal limit. Minimum 3 readings. |
| E | Fleet idling | 20 | Share of engine-on time not spent idle. Idle means engine on and under 5 km/h. Idling up to 15% of engine-on time is allowed, because trucks wait at pickups and weighbridges, and only idling beyond that counts against the score. Each position fix is credited with the time to the next fix, capped at 15 minutes, so a tracker that goes quiet is not counted as running. Minimum 10 engine hours. Needs trackers that report the ignition. |
| S | Vehicle safety checks | 35 | Pre-trip inspections that passed. Minimum 3. |
| S | Staff training | 30 | Active staff registered for a training event in the last 12 months. Minimum 3 staff. |
| S | Informal collectors paid | 35 | Verified deliveries from informal collectors that have been paid out. Minimum 3. |
| G | Licences and permits in date | 30 | NEMA licences, vehicle permits, insurance and inspection certificates valid today. |
| G | Compliance tasks on time | 25 | Tasks due in the period completed by their due date. Minimum 3. |
| G | Regulator inspections passed | 25 | Completed inspections with a pass result. Minimum 2. |
| G | Enforcement record | 20 | Starts at 100. Open cases cost 15 (minor), 30 (major) or 50 (critical). Cases closed in the period cost a third. |

A missing pillar counts as zero coverage, so a score built from two of three pillars cannot reach the certificate threshold.

## Certificates

An administrator can issue an **eco rating certificate** or an **ESG score certificate** when coverage is at least 75%. The figures are frozen with a fingerprint and a public check link (`/verify/<token>`), the same way saved reports work. A changed copy shows as not matching. Certificates appear under Reports and as a PDF with a QR code. They are not a regulator's certification and say so only by what they are: a record of the platform's own calculation at a date.

## Relationship to other figures

The grade on a processing batch is a separate, per-batch grade from that batch's diversion rate alone. Emissions avoided come from the emission-factor table (indicative values) and appear on the Carbon estimate page, which keeps its own AI advice. The eco rating does not change either.

## Changing the weights

A NEMA officer or platform admin can change every weight under **Change the weights** at the bottom of the Eco rating and ESG page. Each group must add up to 100, weights are whole numbers, and 0 switches a measure off. A reason is required. Saving creates a **new version**. Old versions are kept and listed on the page, the change is written to the audit trail with the reason, and a certificate names the version it was issued under, so it can always be checked against the weights that applied. A change applies to every organisation from that moment. Thresholds (50% to show a score, 75% to certify), grade bands, the per-measure minimum records, the 5% custody tolerance and the idling allowance are fixed in code.

## Score history

One reading per organisation per day is stored (the score for the 90 days up to that date) and drawn as a trend line, with a table of the same figures. Today's reading is taken whenever the page is opened and by the daily job (`npm run db:snapshot-ratings`, see DEPLOYMENT.md). Each reading records the weights version it was worked out under, and the page says when the weights changed inside the period shown.

The first time an organisation's trend is opened, the past 12 weeks are **rebuilt** from time-stamped records and drawn as hollow markers (`--backfill-weeks` goes further back). Dated records (pickups, manifests, batches, readings, inspections, tasks, vehicle positions) are counted exactly for the past date. Licences and permits, staff numbers and the state of enforcement cases are read as they stand now, so a rebuilt point can differ from what would have been recorded on the day. Vehicle positions older than the retention period (180 days by default) are gone, so idling cannot be rebuilt that far back. A reading taken on the day is never replaced by a rebuilt one.

## Not done

Fuel use is not scored. Litres per 100 km depends on the vehicle, load and route, and the platform has no benchmark that would be fair across different trucks, so idling stands in as the measure of fuel wasted. Thresholds and grade bands are not editable in the app. History is for the 90-day period only. Not tested: a score on a real organisation's full history, or tracker data from real vehicles.