# EcoRoute · PS16

A hackathon demonstration of school pickup planning and carbon reduction in Noida. Uses **synthetic records only**. Includes 200 pupils, eight diesel buses, 38 shared pickup stops and a school. The solver and route comparison are functional. Operations, guardian decisions, public rides, passenger identities and traffic are simulated.

## Start on Windows

For the offline presentation, use PowerShell in the repository root.

```powershell
git pull --ff-only origin main
Start-Process .\EcoRoute.html
```

The standalone file includes the frontend, a road matrix, cached route geometry and a previously solved plan. Browser storage, downloads and local HTML access depend on device policy. No npm or Python needed. For the full solver and passenger sharing run the following from the repository root with Python 3.12.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app.preview:app --port 8000
```

Visit http://127.0.0.1:8000/#demo and http://127.0.0.1:8000/docs. Use an approved development machine if Windows blocks native packages.

## Presentation walkthrough

1. Enter **Explore demo**. Hover over a fleet row to highlight the schematic route. The overview sketch is illustrative. Use **Routes** for actual road geometry and planned arrivals. Try the time slider, markers, zoom, individual buses and schedule details.
2. Open **Students** to add, archive or restore a pupil. Edit a stop or bus and try reducing seating below the passenger count. Newly added stops without a cached location cannot enter road planning. Use the built-in mapped stops for the demo.
3. Open **Optimize** and run **Optimize routes**. Toggle Original and Optimized, inspect times and download the optimized schedule CSV. Apply schedule updates the bus and time on each used stop after confirmation. Reset demo in Students restores starter records.
4. Open **Simulator** to try severe congestion, remove a bus or add 70 riders to demonstrate infeasibility. The simulator cannot apply a schedule. **Analytics** compares diesel use and operating-day fuel spend. Price is shared across tabs.
5. **Carpool** suggests non-overlapping pairs among simulated opt-ins with compatible times, nearby stops and short detours. Tick both guardian approvals and confirm. Exclude confirmed pairs in Simulator to examine changes to bus demand. No private-car emissions savings are claimed.
6. **Public rides** starts a separate, simulated 32-seat empty-return duty. Confirm school drop-off, zero pupils onboard, inspection and timing before switching modes. In server mode open the passenger view to book or cancel a ride without access to the operator key. Finish the public trip with the second checklist. Trip completion retires tickets. Offline uses a local role-play, with no shared inventory or server verification.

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

The booking simulation uses a separate SQLite database, random operator and ticket capabilities, and serialized reservations. Passenger links are for the same reachable host and are subject to the host's own access controls. It models one direct corridor and relies on operator attestations. There is no identity verification, live boarding check, payment, public transport authorization or operational safeguarding certification. Do not deploy for real passenger or child transport.

## VS Code

Open EcoRoute.code-workspace and allow the optional task only if you trust the repository. It checks origin/main every minute while open and fast-forwards clean checkouts. Save editor buffers first. Stop via Tasks → Terminate Task. Refresh EcoRoute.html after pulling updates.
