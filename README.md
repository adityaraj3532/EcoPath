# EcoRoute · PS16

Phase 3 includes an animated entry screen and a synthetic transport dashboard. Open /#demo or choose Explore demo. The eight simulated paths are schematic, with fixture distances independent of the illustration. Fuel is the sum of each trip distance divided by bus mileage. Estimated tailpipe CO₂ assumes 2.68 kg per litre. Routing, optimization and server-side editing are pending. Admin sign-in remains separate from demo data.

## Windows and offline playback

Choose Download offline demo below the dashboard charts on the built preview. Open EcoRoute.html in a browser that permits local files. No Node or Python installation is needed for playback. To regenerate the standalone file on a supported build machine, run `npm ci` and `npm run build` inside frontend and copy `dist/index.html`. The development server requires native build tools.

## Local demo

Use Python 3.12 and Node 24. From the repository root run

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload
```

In another terminal run

```sh
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and choose Explore demo. Vite proxies /api to port 8000. FastAPI docs are at http://localhost:8000/docs. Production hosting requires the same proxy mapping.

## Optional admin login

Apply the SQL in supabase/migrations to a fresh Supabase project. Create an email/password user in Auth. Using a trusted admin connection, insert a school and a profiles row with its school_id, the Auth user UUID as id and role admin. Copy .env.example to .env at the repository root and fill in the project URL and publishable key. Restart FastAPI. Both configuration values are browser-visible. Never substitute a secret or service role key.

Sign-in verifies the user and reads the school through the user's access token and row-level policies. This first screen only displays the school identity. Sessions are in memory and the UI does not persist tokens across reloads.

## Checks

Run `.venv/bin/python -m pytest -q` from the root and `npm run build` inside frontend. Tests mock the Supabase HTTP responses.

## Optional VS Code sync

Open EcoRoute.code-workspace and allow automatic tasks only if you trust the repository. With Python 3 and Git on PATH the task checks origin/main every minute while this workspace is open. It fast-forwards a clean main branch, skips local file changes and refuses divergent history. Save editor buffers first because Git cannot see unsaved edits. No dependencies are installed. Run Tasks > Terminate Task to stop it or open the plain folder without the workspace. You can also run python scripts/sync.py manually.

Open EcoRoute.html in a browser for the bundled offline dashboard. Refresh after updates. To refresh this copy before publishing a dashboard change, build frontend and copy frontend/dist/index.html to EcoRoute.html.

## Transport records

In Explore demo, use Students to add, edit, reassign, archive or restore synthetic pupils. Pickup stops supports adding and editing names, buses and planned times. Fleet lets you edit the eight predefined buses. Remove all assignments before placing a bus in maintenance. Planned times are checked for conflicts on the same bus and the 06:45–08:05 window. Road travel times and route feasibility are not yet checked.

Demo edits are stored locally per browser origin when available. Use one tab and synthetic records only. Reset demo discards local edits. Downloaded HTML includes the original fixtures, not your changes. The FastAPI demo endpoint also returns initial totals only.

Apply SQL migrations in filename order to a fresh local Supabase instance. Optional supabase/seed.sql creates a separate synthetic school with 200 students. The database tables allow scoped admin reads only. The demo does not write to Supabase.
