# Vehicle tracking

EcoImpact keeps a history of where each vehicle has been and uses it for a live map, track playback, activity reports and a check of each pickup against where the truck actually was. This page is for whoever connects the trackers.

## What you get

| Screen | Where | What it does |
|---|---|---|
| Live map | Fleet → Live map | Every vehicle on one map: moving, engine on but not moving, stopped, not reporting (silent for over 30 minutes), or no position yet. Refreshes every 30 seconds while the page is open. Depots and dumpsites show as circles |
| Track and playback | A vehicle's page → Today's track, or from the live map | One day on the map with a time slider, play and pause, replay at 1, 2, 5, 10 or 25 times speed, and tables of stops and speeding that jump the slider to the moment |
| Vehicle activity | Fleet → Vehicle activity | Per vehicle and per day, up to 31 days: distance, driving time, stops, engine-on time while stopped, speeding, and time inside each depot or dumpsite. CSV download |
| Depots and dumpsites | Fleet → Depots and dumpsites | The places to time: a name, a kind, a centre and a radius |
| Pickup check | Vehicle activity (pickup section), the track page, and each collection's page ("Where the vehicle was") | For every pickup with a vehicle, the closest the vehicle came to the pickup place within 15 minutes either side of the recorded time |

Who can see them: administrators, fleet managers, municipality users and platform administrators. Collectors, accountants, clients and recyclers cannot.

## Connecting a tracker

1. Open the vehicle (Fleet → the vehicle) and choose **Add a tracker**. The tracker number is a short name for the device, such as its IMEI or a label (letters, numbers, dashes, underscores; up to 40 characters).
2. A key starting `evk_` is shown **once**. Copy it. Only a fingerprint of it is kept, so it cannot be shown again. **New key** replaces it and the old one stops working at once.
3. Set the tracker, or the vendor's platform, to send positions to:

```
POST https://your-address/api/fleet/device
x-api-key: evk_...
content-type: application/json
```

One position:

```json
{ "device": "VWM-T01", "at": "2026-10-27T08:15:30Z", "lat": -1.2268, "lon": 36.8982, "speedKmh": 42, "heading": 90, "ignition": true }
```

Several at once (up to 500), for a device that stores positions while out of signal:

```json
{ "device": "VWM-T01", "positions": [ { "at": 1793088930, "lat": -1.2268, "lon": 36.8982, "speedKmh": 0, "ignition": false } ] }
```

- `device`, `lat` and `lon` are required. `at` is ISO time or epoch seconds or milliseconds; left out, the time of arrival is used.
- `speedKmh`, `heading` (0 to 359) and `ignition` (true/false) are optional. Without `ignition`, "engine on while stopped" is shown as not reported.
- The key belongs to one device. Using it with another device number is refused (401).

```
curl -X POST https://your-address/api/fleet/device \
  -H "x-api-key: evk_..." -H "content-type: application/json" \
  -d '{"device":"VWM-T01","lat":-1.2268,"lon":36.8982,"speedKmh":30,"ignition":true}'
```

### Answers

| Status | Meaning |
|---|---|
| 200 | `{ "accepted": n, "duplicates": n, "rejected": n }`. Sending the same time again is counted as a duplicate and is harmless, so a device can safely resend |
| 400 | The body was not understood. The reply lists what is wrong |
| 401 | Unknown key, wrong device number for that key, or a tracker that has been switched off or removed |
| 413 | Body over 256 KB |

A position is counted in `rejected` (the rest of the batch is still saved) when it is more than 5 minutes in the future, older than 30 days, or exactly 0,0 (a tracker with no satellite fix). A latitude or longitude outside the earth, or a missing field, fails the whole request with 400. A vehicle's "last known position" only moves forward in time, so late batches fill in the history without pulling the live marker backwards.

Positions from a driver's phone (the Collect screen) are saved in the same history, marked as from the phone. A vehicle with no tracker still appears on the live map when its driver shares a position.

## Try it without hardware

On a demo database (`npm run db:seed`) there is a tracker `VWM-T01` with the key `evk_demo_tracker_key_t01`, and about two weeks of simulated days, including one pickup recorded where the vehicle never went and one speeding burst, so the screens have something to show.

```
npm run demo:tracker -- --url http://localhost:9002 [--every 5] [--speed 40]
```

drives a loop round Kisauni, one position every few seconds. Open the live map and watch it move. Stop with Ctrl+C. **Do not use the demo key on a real deployment**: a database made with `db:create-admin` has no demo tracker.

## What the numbers mean

- **Distance** is the sum of straight lines between positions. With a position every 30 to 60 seconds it is close to the road distance; with longer gaps it is shorter than the truth. Gaps over 15 minutes are not counted as driving and are listed.
- **Stops**: the vehicle stayed within 60 metres, below 5 km/h, for at least 3 minutes. **Engine on** during a stop is idling.
- **Speeding**: two or more positions in a row above the limit (80 km/h by default; change it on the report or track page). A single high reading is treated as a glitch. The limit is one number for the whole day, not the road's posted limit.
- **Time at a place**: from the first to the last position inside the circle. If circles overlap, the smaller one wins.
- **Glitches**: a jump implying over 200 km/h is dropped (it resumes if three in a row agree, so a real change of place is not lost).
- **Pickup check**: *At the place* means the vehicle came within the allowed distance (150 metres, or the phone's GPS accuracy if larger; 400 metres when the pickup only has the client's address) within 15 minutes of the recorded time. *Vehicle was elsewhere* means it did not. *No track* means the vehicle reported nothing in that window. It is a flag for someone to look at, not proof of anything: a phone with poor GPS or a tracker with no signal gives the same result as a pickup that did not happen.
- Days are midnight to midnight Nairobi time.

## Privacy and fairness

This follows people who drive for a living. Tell drivers before it is switched on, say what it is used for (routes, safety, checking pickups), and do not use it outside work hours. The Kenya Data Protection Act applies to location data about identifiable people; put it in the privacy notice and decide how long you keep it.

## Keeping the history small

Positions add up: one vehicle reporting every 30 seconds for 10 hours is about 1,200 rows a day. Delete old ones on a schedule:

```
npm run db:prune-positions -- --days 180
```

Run it from cron weekly (see DEPLOYMENT.md). Reports and playback load one vehicle-day at a time (capped at 40,000 positions) so they stay quick.

## What is not built

- **Hardware protocols.** Many GPS trackers talk raw TCP (JT808, GT06 and similar), not HTTP. EcoImpact takes HTTP only. For those devices, either use the vendor's cloud platform, which can forward positions to an address like the one above or offers an API that a small service can poll, or run a separate gateway that speaks the protocol and posts here. That gateway is separate work, and it needs the device model and the vendor's protocol or API document. A web service on a host such as Render cannot accept raw TCP.
- **Live video, driver behaviour from cameras, fuel and temperature sensors, remote immobilising.**
- **Road snapping and posted speed limits.** Tracks are straight lines between positions.

## What has and has not been tested

- Tested: the analysis rules (stops, idling, speeding, visits, glitches, pickup checks) with unit tests; the endpoint and the database behaviour (keys, duplicates, wrong device, revoked device, access by role) with integration tests; and in a browser, the live map, playback controls, report, CSV, place and key management, access by role, and accessibility checks (axe, no sideways scrolling) of each new screen.
- Not tested: a real tracker, a real vendor platform, a phone's real GPS in a moving vehicle, a long history with many vehicles, or a screen reader on the playback slider.
