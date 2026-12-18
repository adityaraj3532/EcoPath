# EcoRoute · PS16

Phase 1 in the EcoPath repository includes an animated React entry screen, FastAPI, a synthetic school summary and Supabase admin authentication. The 200 students, 8 buses and 256 seats are fixture totals. Individual records, optimization and operational dashboards are future phases.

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
