# EcoPath school server

Use Python 3.12 and start from the repository root. The committed EcoRoute.html works with the API when served through FastAPI. No Node installation is needed to run this build.

## Local verification on Windows

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app.preview:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000 and check http://127.0.0.1:8000/api/v1/health. Run `.\.venv\Scripts\python.exe -m pytest backend/tests -q` in another terminal for isolated SQLite tests.

The default demo accepts anonymous synthetic sessions. Bind it to loopback. The API writes dispatch state to ecopath.sqlite3. The browser stores the demo roster and session key. Clearing browser storage loses that key. Unattended demo sessions expire 36 hours after the last write. Demo invitations expire after seven days or when their session ends, whichever comes first. Opening the HTML file directly or running start_demo.py uses the separate single-tab simulation without a database.

## School deployment on Supabase

1. Use a dedicated Supabase project. Back up an existing database before migration. Apply the SQL in `supabase/migrations` in filename order, skipping previously applied migrations. Migration 005 adds private dispatch tables, 006 upgrades the roster RPC to ten buses and 007 adds role bindings. For an old eight-bus installation, migrate its data to ten named slots and verify Kalyan stop codes before signing in. No automatic conversion of another school's routes is attempted.
2. In Supabase Auth, disable open signups and create verified accounts for the pilot. Use the UUIDs from Auth. Never put a service key, password or Postgres URL in frontend code.
3. Run the following in the SQL editor once and retain the returned school UUID.

```sql
insert into public.schools (name, city)
values ('B. K. Birla College', 'Kalyan') returning id;
```

4. Replace the angle-bracket placeholders with actual UUIDs. Create the admin profile first. After verifying enrollment, use the other rows as examples. The student and parent rows reference the same numeric student code. For EP26-0001 the code is 1. Driver subject 7 means Bus 07. Each family account currently maps to one student. Never reuse a student code or change a driver assignment without reviewing the corresponding account binding.

```sql
insert into public.profiles (id, school_id, role, transport_subject)
values ('<admin-auth-id>', '<school-id>', 'admin', null);

insert into public.profiles (id, school_id, role, transport_subject)
values
  ('<student-auth-id>', '<school-id>', 'student', 1),
  ('<guardian-auth-id>', '<school-id>', 'parent', 1),
  ('<driver-auth-id>', '<school-id>', 'driver', 7);
```

5. Use a dedicated database login for FastAPI. Have the migration owner provision it with a strong password through a secure administration channel. Grant only the following permissions. The example assumes a new login named ecopath_api. No browser role should be a member.

```sql
grant usage on schema ecopath_private to ecopath_api;
grant select, insert, update, delete on ecopath_private.dispatch,
  ecopath_private.access_links to ecopath_api;
create policy backend_dispatch on ecopath_private.dispatch for all to ecopath_api
  using (true) with check (true);
create policy backend_links on ecopath_private.access_links for all to ecopath_api
  using (true) with check (true);
```

6. Copy .env.example to .env if there is no existing .env. Set ECOPATH_MODE to school, SUPABASE_URL to the project HTTPS URL, SUPABASE_PUBLISHABLE_KEY to its publishable key and DATABASE_URL to that project's server-only PostgreSQL connection string. Use a direct connection or session pooler with TLS, preferably sslmode=verify-full and the provider CA. Set these through the host's secret manager for deployment. Never use an unrelated database for the same Auth tenant.
7. Start the same FastAPI command as above. For Docker, build with `docker build -t ecopath .` and run with `docker run --env-file .env -p 127.0.0.1:8000:8000 ecopath`. Keep one worker running overnight. Terminate HTTPS at a trusted reverse proxy. Set request size limits, authentication rate limits and access logs that omit personal data, secrets and request bodies. Monitor the health endpoint and scheduling logs.
8. Select Admin and sign in. A new school starts with empty enrollment, ten inactive bus slots and the bundled 38 Kalyan stop templates. Verify campus and pickup locations, driver contacts, capacities, mileage and service status. Activate buses before assigning riders. Save the roster to Supabase, then start attendance. The dispatch roster is a copy. Permanent edits require saving and starting a new session. Ending a session deletes its operational state, so preserve any required records first.
9. Sign in from separate browsers for each role. Verify a parent sees only their linked child and a driver sees only their bus. Test absence reporting, the 10 PM India cutoff, pickup windows, driver GPS consent and a restart with synthetic records. Demo role switching and invitation access do not authenticate school users. To withdraw access, remove the matching profile or binding and revoke the user's Auth sessions.

## Operational boundaries

The server verifies the Supabase account and reads the role and subject on each protected request. The roster uses school-scoped tables and a revision-checked RPC. A private JSONB snapshot per school stores active assignments, requests, absences, latest GPS, trip progress, activity and notices. Writes run in transactions. GPS fixes become invisible after 60 seconds and are removed on access or rollover. The last 500 audit entries and 50 events per student are bounded working history. Student events reset on rollover. These tables are not a permanent trip archive. Review backup retention, deletion, access monitoring and recovery with the college.

Plans are based on the bundled road matrix. Renaming a stop does not move its coordinates. Verify or regenerate the road dataset for any different pickup network. Time guarantees are planning constraints. Check real traffic, routes, capacity, accounting, custody procedures and consent before transporting students. No SMS, push delivery or independent GPS hardware is included. Run a supervised pilot with test accounts first.
