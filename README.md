# EcoPath · PS16

**Smart. Connected. Sustainable.**

**Live demo:** [ecopath-kalyan.onrender.com](https://ecopath-kalyan.onrender.com)

Open the link and choose Student, Parent, Driver or Admin. No sign-in is needed. The free Render service can take up to a minute to wake after a quiet period. Refreshing the page keeps the open portal and page.

The existing Windows bundle and workspace keep their EcoRoute filenames for compatibility.

B. K. Birla College transport demo, Kalyan, Maharashtra. The campus location is approximate. The 160 fictional students, 38 pickup points and 10 buses are simulated. Do not use as an official college schedule.

## Backend and school database

See [School server setup](SCHOOL_SETUP.md) for FastAPI, local SQLite testing, PostgreSQL migrations, Supabase roles and Docker deployment.

## Start on Windows

For the street map demo, run these commands in PowerShell from the repository root. Keep the terminal open. The launcher uses Python’s standard library and opens a local browser tab with simulated dispatch.

```powershell
git pull --ff-only origin main
python start_demo.py
```

The standalone file includes the frontend, a road matrix, cached route geometry and a previously solved plan. Browser storage, downloads and local HTML access depend on device policy. No npm or Python needed. Street maps need internet and a web origin. Opening EcoRoute.html directly uses saved road segments without requesting public tiles. If tiles are unavailable, the map shows only the saved Kalyan road segments. For the full solver run the following from the repository root with Python 3.12.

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
4. Under **Parent → My child**, choose **Mark absent tomorrow** or **Undo absence** before 10 PM IST. Rides are included by default. **Admin → Students** shows upcoming absences separately. At 10 PM the active schedule advances to the next calendar day. Pickups stay within 10 minutes of the usual stop time, with planned arrival by 7:55 AM for an 8 AM start. Infeasible routes require admin review. Students and drivers receive in-portal updates. Actual traffic can delay arrival.

## Portal features

- **Parent** — The dated absence affects one pickup only. After the cutoff contact the college for changes. The next reporting window opens at midnight IST.
- **Admin → Drivers** — Filter tomorrow’s buses by running, standby or maintenance. The preview accounts for reported absences and maintenance selections. Apply maintenance changes in Optimize to include them in dispatch. The published plan takes precedence at 10 PM IST.
- **Driver** — Start trip → Allow location access. Keep the driver page open. Two consecutive fixes 3–15 seconds apart within 50 m of the next scheduled mapped stop, each accurate to 30 m or better, mark it complete. Weak signals pause completion until accuracy recovers. Only mapped stops are supported. Confirm boarding separately.
- **Student and parent** — bus number, driver name, driver contact, seats, stop timings with the student's own stop highlighted, and a live map. Select **Live map** to follow the bus or focus a numbered stop. The marker requires a driver update less than 60 seconds old. A stale or stopped signal hides the marker. Times come from the schedule and reported delay. Distances are straight-line. Dashed lines indicate missing road geometry.
- **Preview bus tracking** — open `/#track` for an isolated 12× Kalyan route replay with synthetic stops and driver details. The replay never requests geolocation or writes attendance. For device testing, open the Driver portal on HTTPS or localhost, start a published trip under Route schedule, then choose Live map → Share bus GPS and allow location access. Keep the page open. Check the corresponding Student portal in another tab. Device fixes are polled about every five seconds and dashboards refresh about every three seconds. Demo drive fixes are labelled separately. Only use synthetic accounts and a test location in this demo.
- **Admin portal** — bus table with driver, contact and status (Scheduled, On route or Scheduled later with a departure time), a student table with registration number, assigned bus and boarding status (waiting at stop, boarded, arrived, absent or reported absent), and **Use fewest buses**, which consolidates present students onto as few buses as capacity and pickup windows allow and compares buses, seat use, distance and CO₂ with the current assignment. Unused buses show as "Not needed today".
- **Fleet** — register of route, total, assigned and free seats, availability and next service date per bus. Edit driver contact, service date and maintenance notes from the bus list. School mode stores contacts and maintenance details with the roster.

- **Optimize** — the default goal is **Fewest buses and fuel**: the solver charges a fixed cost for every bus that leaves the depot, so pickups are consolidated while seat capacity, pickup windows and trip limits still hold. The result shows buses saved, diesel and rupees saved per morning, seat fill and CO₂ saved per day and per 220-day year. Choose **Shortest distance only** for the original behaviour.
- **Admin → Students** — after starting attendance, view absences and review parent boarding changes. Reached stops retain their numbers and turn green on the map and route list.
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

Use [School server setup](SCHOOL_SETUP.md) for the ten-bus roster and role assignments. Demo access is separate from authenticated school access.


## VS Code

Open EcoRoute.code-workspace and allow the optional task only if you trust the repository. It checks origin/main every minute while open and fast-forwards clean checkouts. Save editor buffers first. Stop via Tasks → Terminate Task. Refresh EcoRoute.html after pulling updates.

## School portals and attendance dispatch

Select Student, Parent, Driver or Admin to open the synthetic demo directly. Switch roles in the same tab to share attendance and requests. Opening a family or driver portal first creates a demo with the first pupil present. Direct access can replace an earlier invitation for that demo role and subject. School admin sign-in remains separate.

Open /#admin for synthetic dispatch. In school mode, sign in through the account chooser. Use only verified accounts and enrollments.

Keep FastAPI running for the 10 PM IST scheduler. It checks every 10 seconds and catches up on access. SQLite demo dispatch and PostgreSQL school dispatch survive restarts. The standalone HTML demo requires an open tab.

1. **Admin** — Start attendance to copy the active roster and fleet. All students ride by default. Review future reports in Students. Starting a trip locks current attendance.
2. **Access** — Demo invitations are private temporary links. School users sign in to assigned accounts.
3. **Student and parent** — Select pickup or return drop-off, a mapped stop and an optional preferred time. Students must give a reason. Requests go directly to the admin. Approved times are daily preferences and do not override shared stop schedules. Seat counts reflect today’s reservations. A rejection requires a reason and preserves the schedule. An administrator must separately verify route, safety and timing and approve the exact pending request. The server checks capacity and blocks changes after trips start. Re-optimize and publish after pickup approval. The return location is a daily record, not afternoon navigation. Invitations are demo access credentials. Never share them publicly.
4. **Driver** — After publication, start a trip, then share GPS on a stationary bus device using HTTPS or localhost. The latest position appears in authorized views only while active and fresh (60 seconds). Confirm boarding, absences and school arrivals. Report delays or incidents. End trip once every passenger is accounted for. This clears the position. Segment availability reserves a seat from pickup through arrival. Boarding converts a reservation to onboard occupancy without consuming another seat.
5. **Family** — See the assigned stop, estimated pickup time, available seats, estimated passenger emissions and current-day timeline. Updates poll every three seconds. Approaching alerts use a 500 m straight-line radius. ETA is scheduled time plus driver-reported delay. The emissions estimate divides trip diesel emissions equally among assigned riders.
6. **Offline** — EcoRoute.html supports single-tab portal previews, attendance, local planning and simulated status updates. Device GPS can mark stops locally on localhost but cannot synchronize with other devices. Reloading clears the rehearsal.

Use synthetic records until account provisioning, route verification, custody procedures, retention and deployment security have been reviewed by the school.

## Location import and deployment boundaries

In Students, import a simple unquoted CSV with headers `name,class,latitude,longitude`. Example synthetic row, `Sample A,6B,28.599,77.335`. Review the proposed common stops and adjust manually before confirming. The 500 m screen uses straight-line distance to existing mapped stops. It cannot certify sidewalks, crossings or accessibility. Road costs still come from the OSRM matrix.

The active dispatch snapshot uses private database tables from migration 005. The journey tables in migration 004 are separate. Refer to SCHOOL_SETUP.md for retention and deployment limitations.

### Kalyan fleet capacity

The synthetic fleet has six 25-seat buses and four 20-seat buses. Planning holds back one seat per bus. The bundled 160-rider example uses seven buses with 170 physical seats, giving 94.1% overall occupancy. Attendance, maintenance and timing constraints can change these results. The original comparison remains visible after applying a plan.

### Render hackathon demo

The live deployment is at https://ecopath-kalyan.onrender.com. The API health check is at https://ecopath-kalyan.onrender.com/api/v1/health. Auto-deploy is off. After merging to main, open the service in the Render dashboard and choose **Manual Deploy → Deploy latest commit**. The keep-awake GitHub workflow pings the health check every 10 minutes to reduce cold starts.

[Deploy the Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/adityaraj3532/EcoPath) from main. Use a fresh Render PostgreSQL database. The web service serves the committed React bundle and FastAPI on the Render-assigned port. Render injects the private database URL. Startup creates the two demo tables and /api/v1/health checks both. Open the web service URL without a standalone query parameter. Deploy new commits manually after rebuilding EcoRoute.html.

Use synthetic data only. Anyone with the URL can create a demo. Dispatch sessions expire after 36 hours without writes. Browser roster edits remain local. Free Render PostgreSQL expires after 30 days and the free web service sleeps when idle, so nightly updates can be delayed until wake-up. For real school accounts use SCHOOL_SETUP.md and a separate database.
