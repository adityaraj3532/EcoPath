# EcoPath · PS16

**Smart. Connected. Sustainable.**

The existing Windows bundle and workspace keep their EcoRoute filenames for compatibility.

A hackathon demonstration of school pickup planning and carbon reduction in Noida. Uses **synthetic records only**. Includes 140 pupils (routes about 60% full, as fixed school routes often run), eight diesel buses, 38 shared pickup stops and a school. The solver and route comparison are functional. Operations, school approvals, pupil identities and traffic are simulated.

## Start on Windows

For the street map demo, run these commands in PowerShell from the repository root. Keep the terminal open. The launcher uses Python’s standard library and opens a local browser tab with simulated dispatch.

```powershell
git pull --ff-only origin main
python start_demo.py
```

The standalone file includes the frontend, a road matrix, cached route geometry and a previously solved plan. Browser storage, downloads and local HTML access depend on device policy. No npm or Python needed. Street maps need internet and a web origin. Opening EcoRoute.html directly uses saved road segments without requesting public tiles. If tiles are unavailable, the map shows only the saved Noida road segments. For the full solver run the following from the repository root with Python 3.12.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app.preview:app --port 8000
```

Visit http://127.0.0.1:8000/#demo and http://127.0.0.1:8000/docs. Use an approved development machine if Windows blocks native packages.

## Presentation walkthrough

1. Enter **Explore demo**. Hover over a fleet row to highlight a route. Select a bus to replay its numbered stops on the street map. Use Preview trip on a scheduled portal map to simulate without changing live dispatch. Use **Routes** for actual road geometry and planned arrivals. Try the time slider, markers, zoom, individual buses and schedule details.
2. Open **Students** to add, archive or restore a pupil. Edit a stop or bus and try reducing seating below the passenger count. Newly added stops without a cached location cannot enter road planning. Use the built-in mapped stops for the demo.
3. Open **Optimize** and run **Optimize routes**. Toggle Original and Optimized, inspect times and download the optimized schedule CSV. Apply schedule updates the bus and time on each used stop after confirmation and sends the schedule to the live portals: every student and parent sees their new bus, stop and pickup time with a "New schedule from school" notice (saying what it was before), every driver sees their new route, and buses in maintenance are taken off the road. The applied times become the usual times for later automatic re-plans. Reset demo in Students restores starter records.
4. Nobody marks attendance: every student rides by default. When a parent taps **Cancel ride** (or restores it) before trips start, today's routes re-plan automatically for the fewest buses and are published to the driver, student and parent portals, so each family sees the bus and time that will actually pick them up. Planning puts bus count first: the solver tries the smallest fleets whose seats hold the day's riders, most fuel-efficient buses first, and at the same size parks the least efficient buses, then picks the plan with the least diesel (each re-plan takes about 6 seconds). School starts at 08:00 and every plan gets each bus to school by 07:55, at least 5 minutes early; Optimize shows the latest arrival. Pickups stay within 15 minutes of their usual time, the same limit whether or not buses are in maintenance; the planner widens to 25 minutes only if nothing else fits, and says so. Optimize also keeps the best plan it has found for the same riders, so making more buses available can never show smaller fuel savings than fewer. **Optimize** lists the absences reported by parents, shows the live plan and its savings against the usual day, and lets the admin tick **Buses in maintenance** to see the effect. **Fleet** shows seat use by bus (assigned vs free seats, hover for details).

## Portal features

- **Parent** — cancel today's ride when the student is absent (before boarding) and restore it while the bus is still at school. The seat is freed and the driver sees the student as absent.
- **Driver** — assigned bus number and driver header, a table of the bus's stops with scheduled times where each stop is marked completed or awaiting, and a map of that bus's route only. Stop updates reach the student, parent and admin maps straight away.
- **Student and parent** — bus number, driver name, driver contact, seats, stop timings with the student's own stop highlighted, and a live map. Select **Live map** to follow the bus or focus a numbered stop. The marker requires a driver update less than 60 seconds old. A stale or stopped signal hides the marker. Times come from the schedule and reported delay. Distances are straight-line. Dashed lines indicate missing road geometry.
- **Preview bus tracking** — open `/#track` for an isolated 12× Noida route replay with synthetic stops and driver details. The replay never requests geolocation or writes attendance. For device testing, open the Driver portal on HTTPS or localhost, start a published trip under Route schedule, then choose Live map → Share bus GPS and allow location access. Keep the page open. Check the corresponding Student portal in another tab. Device fixes are polled about every five seconds and dashboards refresh about every three seconds. Demo drive fixes are labelled separately. Only use synthetic accounts and a test location in this demo.
- **Admin portal** — bus table with driver, contact and status (Scheduled, On route or Scheduled later with a departure time), a student table with registration number, assigned bus and boarding status (waiting at stop, boarded, arrived, absent or ride cancelled), and **Use fewest buses**, which consolidates present students onto as few buses as capacity and pickup windows allow and compares buses, seat use, distance and CO₂ with the current assignment. Unused buses show as "Not needed today".
- **Fleet** — register of route, total, assigned and free seats, availability and next service date per bus. Edit driver contact, service date and maintenance notes from the bus list. Contact and maintenance fields are kept in browser storage only and are not yet part of the Supabase schema.

- **Optimize** — the default goal is **Fewest buses and fuel**: the solver charges a fixed cost for every bus that leaves the depot, so pickups are consolidated while seat capacity, pickup windows and trip limits still hold. The result shows buses saved, diesel and rupees saved per morning, seat fill and CO₂ saved per day and per 220-day year. Choose **Shortest distance only** for the original behaviour. With all 140 demo students the usual routes run all 8 buses (111 km, 18.2 L, 55% of seats filled); the optimized plan needs 5 buses and saves about 33 km and 5.7–6 L of diesel each morning (about 3.4 t CO₂ a year), with seats about 90% full.
- **Find my bus** — students and parents detect their location (or use a demo location in Noida) to see the three nearest stops with walking distance, bus number, pickup time and free seats, and send "Assign me this bus" to the admin for approval. Coordinates stay on the device.
- **Demo drive** — once a trip starts, the driver portal can simulate live GPS along the bus's road route. Stops are marked completed and waiting students boarded as the bus reaches them, and students and parents see the bus move and how many stops away it is. The demo session is shared between tabs of the same browser, so a driver tab and a student tab watch the same bus.

The demo portals open a session with every student present and the current assignment published, so routes and tables have data straight away. Registration numbers are synthetic and derived from the record id.

## Calculation notes

The included OSRM driving table and route legs use synthetic coordinates and road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under ODbL. Distances and travel times are estimates for a driving profile, without bus-specific restrictions. No live GPS or traffic. Leaflet loads OSM tiles only online. Dashed connectors mark missing geometry, while distance and duration still use the matrix. Playback is illustrative. No tiles are bundled.

The baseline uses current stop assignments sorted by planned pickup time. Both plans use school-to-school loops. OR-Tools minimizes metres with a three-second search, one vehicle per used stop group, integer capacities, two-minute boarding, 06:45 earliest departure, ±25-minute pickup tolerance capped at 08:05, 08:15 return and a configurable 30–60-minute maximum loop. The time limit does not imply proof of optimality. The client checks assignments, capacity and timings. An infeasible baseline disables savings. A valid baseline wins if the solver fails to reduce distance. Offline uses the cached default OR-Tools solution or local insertion search for changed inputs. Simulated traffic multiplies travel seconds, without an idle-fuel model.

Fuel is summed per bus as kilometres divided by km/L. Cost uses ₹90/L initially. Tailpipe emissions use an illustrative 2.68 kg CO₂/L diesel factor. Figures cover morning bus trips only. The default replay cuts roughly 111 km to 81 km. Results depend on data and solver timing.

## Development

Use Python 3.12 and Node 24. Install backend dependencies as above. For Linux/macOS substitute .venv/bin/python for the Windows interpreter path. Run the API from the root with python -m uvicorn backend.app.main:app --reload using the virtual environment. In a second terminal run the following.

```sh
cd frontend
npm ci
npm run dev
```

Vite serves http://localhost:5173 and proxies /api to port 8000. Run npm run build in frontend, copy frontend/dist/index.html to EcoRoute.html and restart the preview after changes. Run python -m pytest -q from the root. To regenerate synthetic routing data on a compatible OSRM service set OSRM_BASE_URL in the shell, install curl, run python scripts/roads.py then python -m scripts.cache and rebuild. Respect service limits. Do not submit student locations.

## Supabase and access

No credentials are needed for demo mode. To connect a **test** Supabase project apply supabase/migrations in filename order, then supabase/seed.sql. Create an email user in Supabase Auth and insert a profiles row with that user's UUID, role admin and the seeded school UUID. Copy .env.example to .env and provide the URL and publishable key only. Never use privileged keys here. Restart FastAPI, sign in and explicitly save edits. Sessions use in-memory tokens. The transport_snapshot RPC checks the authenticated administrator, locks their school, checks revision and rejects over-capacity assignments. This competition schema assumes the eight Noida buses and fixed pickup IDs. Anonymous demo changes use browser storage independently. The demo API's summary endpoint returns initial totals.


## VS Code

Open EcoRoute.code-workspace and allow the optional task only if you trust the repository. It checks origin/main every minute while open and fast-forwards clean checkouts. Save editor buffers first. Stop via Tasks → Terminate Task. Refresh EcoRoute.html after pulling updates.

## School portals and attendance dispatch

Select Student, Parent, Driver or Admin to open the synthetic demo directly. Switch roles in the same tab to share attendance and requests. Opening a family or driver portal first creates a demo with the first pupil present. Direct access can replace an earlier invitation for that demo role and subject. School admin sign-in remains separate.

Open the server at /#admin or select School portals on the overview. Use only synthetic school records. The dispatch service is a temporary hackathon sandbox. Each creator controls their own roster copy using a private session key in the current browser tab. It does not grant access to other schools or Supabase. Use a single FastAPI worker. A restart, an explicit End session or the date changing in India invalidates the session. Closing the admin tab can lose the admin key. End the session before leaving.

1. **Admin** — Enter student details under Students. Start attendance to copy the active roster and fleet. All students start unmarked. Search by name or class, mark individuals or mark all visible. Select Optimize for present students. Check the assigned stops, buses and times, then publish. Only present pickups are required. Editing attendance invalidates publication. Starting a trip locks attendance. The daily plan is separate from permanent route assignments.
2. **Invitations** — Choose a student or bus and select the corresponding portal button. Preview it in place, open another tab or copy the private link. The link grants access to one role and one child or bus. A new link for the same role and subject revokes the previous one. Links are bearer credentials. Share them privately. Opening a link on another device requires that device to have access to the same HTTPS server. A localhost URL works on the same computer only. The private Cloud preview is owner-only.
3. **Student and parent** — Select pickup or return drop-off, a mapped stop and an optional preferred time. Students must give a reason. Requests go directly to the admin. Approved times are daily preferences and do not override shared stop schedules. Seat counts reflect today’s reservations. A rejection requires a reason and preserves the schedule. An administrator must separately verify route, safety and timing and approve the exact pending request. The server checks capacity and blocks changes after trips start. Re-optimize and publish after pickup approval. The return location is a daily record, not afternoon navigation. Invitations are demo access credentials. Never share them publicly.
4. **Driver** — After publication, start a trip, then share GPS on a stationary bus device using HTTPS or localhost. The latest position appears in authorized views only while active and fresh (60 seconds). Confirm boarding, absences and school arrivals. Report delays or incidents. End trip once every passenger is accounted for. This clears the position. Segment availability reserves a seat from pickup through arrival. Boarding converts a reservation to onboard occupancy without consuming another seat.
5. **Family** — See the assigned stop, estimated pickup time, available seats, estimated passenger emissions and current-day timeline. Updates poll every five seconds. Approaching alerts use a 500 m straight-line radius. ETA is scheduled time plus driver-reported delay. The emissions estimate divides trip diesel emissions equally among assigned riders.
6. **Offline** — EcoRoute.html supports single-tab portal previews, attendance, local planning and simulated status updates. It cannot share GPS or synchronize with other devices. Reloading clears the rehearsal.

This is not a production identity, custody or location monitoring service. Real deployment requires verified guardian and driver accounts, authenticated enrollment, transport and privacy safeguards, secure hosting, retention controls and durable storage. Do not enter real children's data.

## Location import and deployment boundaries

In Students, import a simple unquoted CSV with headers `name,class,latitude,longitude`. Example synthetic row, `Sample A,6B,28.599,77.335`. Review the proposed common stops and adjust manually before confirming. The 500 m screen uses straight-line distance to existing mapped stops. It cannot certify sidewalks, crossings or accessibility. Road costs still come from the OSRM matrix.

Migration 004 adds scoped tables and read policies for guardian links, vehicles, assignments, approvals, trips, locations, events, reservations and reports. The running dispatch sandbox remains in memory and does not write these tables. Roster sync uses the earlier Supabase snapshot RPC. Demo invitations stand in for verified school identities. Activity and audit records expire with the session. Production requires authenticated enrollment, durable workflows, encrypted hosting, independent vehicle and guardian verification and formal retention controls. The fleet solver uses eight bus slots. Private offers are one matching pair at a time. The app does not deliver external emergency alerts, push notifications or measured fuel telemetry.
