import { planningHeaders } from "./dispatch";
import { useState, useEffect, useRef } from "react";
import {Network} from "./Network";
import {
  check, refine,
  clock,
  distance,
  inputs,
  load,
  leanWithin,
  span,
  SCHOOL,
  BUFFER,
  combine,
  used,
  perBus,
  orders,
  replay,
  roads,
  schedule,
  summary,
  type Plan,
} from "./planning";
import { validate, reg, initial, type Records } from "./records";
import { useLive, liveKey, startDemoDispatch } from "./Portals";
import { WINDOW, dispatch, offline } from "./dispatch";
import { RotateCcw, Download, RefreshCw, Search, UserX } from "lucide-react";
/** Buses the admin takes out for maintenance, kept on this device. */
type Tomorrow = { down: number[] };
const tomorrowKey = "ecoroute.tomorrow.v1";
export function useTomorrow() {
  const [value, set] = useState<Tomorrow>(() => {
    try {
      return { down: [], ...JSON.parse(localStorage.getItem(tomorrowKey) || "{}") };
    } catch {
      return { down: [] };
    }
  });
  return [
    value,
    (next: Tomorrow) => {
      set(next);
      localStorage.setItem(tomorrowKey, JSON.stringify(next));
    },
  ] as const;
}
export function Planner({
  scope,
  page,
  save,
  focusBus,
  data,
  paused,
  price,
}: {
  data: Records;
  paused: boolean;
  price: number;
  page: number;
  scope: string;
  save: (d: Records) => string;
  focusBus: number;
}) {
  const [traffic, T] = useState(1),
    [bus, B] = useState(focusBus),
    [before, A] = useState(false),
    [radius, Rd] = useState(0),
    [query, Q] = useState(""),
    [again, Again] = useState(0),
    [note, N] = useState(""),
    [tomorrow, setTomorrow] = useTomorrow();
  const [busy, W] = useState(false),
    [message, M] = useState(""),
    [result, R] = useState<{
      plan: Plan;
      source: string;
      key: string;
      combined: boolean;
    }>();
  // Always plan for the fewest buses: each bus costs perBus metres of driving.
  const usual = { ...inputs(data, traffic), vehicle_cost: perBus };
  const optimize = page === 5;
  const pupils = data.pupils.filter((p) => !p.archived);
  const [restored, setRestored] = useState<Plan>();
  const [applying, setApplying] = useState(false);
  const live = useLive(scope);
  const reported = live?.pupils?.filter((p) => !p.present || p.status === "Absent") ?? [];
  const absent = optimize
    ? reported.map((p) => p.id).filter((id) => pupils.some((p) => p.id === id))
    : [];
  const down = optimize
    ? tomorrow.down.filter((i) => data.buses[i]?.active)
    : [];
  // Today: only students still riding, only buses not in maintenance, and
  // each pickup within WINDOW minutes of its usual time.
  const raw = {
    ...usual,
    window: WINDOW,
    // The server parks the least fuel-efficient buses first.
    mileage: data.buses.map((b) => b.mileage),
    demand: roads.ids
      .slice(1)
      .map(
        (id) =>
          pupils.filter((p) => p.stop === id && !absent.includes(p.id)).length,
      ),
    seats: usual.seats.map((n, i) => (down.includes(i) ? 0 : n)),
  };
  // Optional stop combining: the solver plans the merged pickups, while the
  // baseline stays the school's current stops for an honest comparison.
  const merge = radius ? combine(raw, radius) : undefined;
  const key = JSON.stringify(raw) + radius;
  // Savings are measured against the school's original routes (before
  // EcoPath): every rider on the bus and time first assigned to their stop.
  // An applied schedule changes today's routes, not this comparison.
  const original = {
    ...data,
    buses: data.buses.map((b, i) => ({
      ...b,
      active: initial.buses[i]?.active ?? b.active,
    })),
    stops: data.stops.map((o) => {
      const first = initial.stops.find((v) => v.id === o.id);
      return first ? { ...o, bus: first.bus, time: first.time } : o;
    }),
  };
  const before0 = { ...inputs(original, traffic), vehicle_cost: perBus };
  const baseline = orders(original, before0).map((p) => schedule(p, before0));
  const missing = data.pupils.some(
    (p) => !p.archived && !roads.ids.includes(p.stop),
  );
  const issue = check(baseline, before0);
  const valid = !restored && result?.key === key ? result : undefined;
  // Combining is used only when it beat the plain plan on the last solve.
  const merged = merge?.stops && (!valid || valid.combined) ? merge : undefined;
  const s = merged?.s ?? raw;
  const plan = restored ?? (valid && !before ? valid.plan : baseline);
  const base = summary(baseline, data),
    after = valid && summary(valid.plan, data);
  const people = s.demand.reduce((a, n) => a + n, 0),
    usualPeople = before0.demand.reduce((a, n) => a + n, 0);
  const blocked = live?.trips.some(t => t !== "Ready")
    ? "Trips have started. Assignments are locked."
    : !live && scope !== "demo"
      ? "Start attendance in Admin portal before publishing."
      : valid && check(valid.plan, { ...s, window: 25 } as typeof s);
  async function resetOptimization() {
    if (applying || !confirm("Restore original bus routes and republish pickup times to all portals? Travel times may require earlier pickups. Attendance, leave and student details will be kept.")) return;
    setApplying(true);
    N("");
    M("");
    try {
      const token = liveKey(scope);
      const session = token ? await dispatch(token) : await startDemoDispatch(data);
      if (session.trips.some(t => t !== "Ready")) throw Error("Trips already started.");
      const stops = scope === "demo" ? initial.stops : session.originalStops;
      if (!stops) throw Error("This older school session has no original schedule.");
      const next = structuredClone(data);
      for (const stop of next.stops) {
        const saved = stops.find(o => o.id === stop.id);
        if (saved) Object.assign(stop, {bus: saved.bus, time: saved.time});
      }
      const moves: [number, number][] = [];
      const riding = new Set<number>();
      for (const pupil of session.pupils) {
        const record = next.pupils.find(p => p.id === pupil.id && !p.archived);
        if (!record) throw Error("Refresh the attendance roster before resetting.");
        if (pupil.beforeMerge !== undefined) {
          record.stop = pupil.beforeMerge;
          moves.push([pupil.id, record.stop]);
        } else if (record.stop !== pupil.stop) {
          throw Error("Resolve pickup changes before resetting.");
        }
        if (pupil.present && pupil.status !== "Absent") riding.add(pupil.id);
      }
      const roster = {...next, pupils: next.pupils.filter(p => riding.has(p.id))};
      const scenario = {...inputs(roster), window: 0};
      const routes = orders(roster, scenario).map(path => schedule(path, scenario));
      const problem = check(routes, {...scenario, window: WINDOW} as typeof scenario);
      if (problem) throw Error(problem);
      routes.forEach(path => path.slice(1,-1).forEach(([node,time]) => {
        next.stops.find(o => o.id === roads.ids[node])!.time = clock(time);
      }));
      const issue = validate(next);
      if (issue) throw Error(issue);
      const updated = await dispatch(liveKey(scope), {
        action: "adopt", reset: true, plan: routes, moves, version: session.version,
      });
      const saveError = save(next);
      latest.current++;
      W(false);
      R(undefined);
      setRestored(routes);
      A(true);
      B(-1);
      Rd(0);
      T(1);
      setTomorrow({down: []});
      N("Optimization reset · " + updated.date + " · " + used(routes) +
        " buses published. Check pickup times in the portals." +
        (saveError ? " Local save failed: " + saveError : ""));
    } catch (e) {
      M("Reset failed. " + String(e).replace("Error: ", ""));
    } finally {
      setApplying(false);
    }
  }
  async function applyPlan() {
    if (applying || !valid || blocked ||
      !confirm(
        "Replace assigned buses and planned pickup times with this schedule?" +
          (merged?.stops
            ? " " +
              merged.students +
              " students will be moved to a combined stop within " +
              radius +
              " m."
            : ""),
      )
    )
      return;
    const next = structuredClone(data);
    if (merged)
      next.pupils.forEach((p) => {
        const n = roads.ids.indexOf(p.stop);
        if (n > 0 && merged.into[n - 1] !== n)
          p.stop = roads.ids[merged.into[n - 1]];
      });
    down.forEach((i) => (next.buses[i].active = false));
    valid.plan.forEach((r, i) =>
      r.slice(1, -1).forEach(([n, t]) => {
        const stop = next.stops.find((v) => v.id === roads.ids[n])!;
        stop.bus = i;
        stop.time = clock(t);
      }),
    );
    // Send the schedule to today's live session first, so students, parents
    // and drivers see their new bus, stop and time in their portals.
    // A reduced attendance plan must not overwrite the full enrolment roster.
    const temporary = absent.length > 0;
    const issue = !temporary && validate(next);
    if (issue) return M(issue);
    setApplying(true);
    N("");
    M("");
    try {
      const session = live ?? await startDemoDispatch(data);
      if (!live && session.pupils.some(p => !p.present || p.status === "Absent"))
        throw Error("Attendance changed. Review the refreshed plan and try again.");
      const moves: [number, number][] = [];
      if (merged)
        session.pupils.forEach((p) => {
          const n = roads.ids.indexOf(p.stop);
          if (n > 0 && merged.into[n - 1] !== n)
            moves.push([p.id, roads.ids[merged.into[n - 1]]]);
        });
      const updated = await dispatch(liveKey(scope), {
          action: "adopt",
          plan: valid.plan,
          moves,
          down,
          version: session.version,
      });
      const error = temporary ? "" : save(next);
      A(false);
      if (!temporary) setTomorrow({ ...tomorrow, down: [] });
      Again(n => n + 1);
      N("Schedule published · " + updated.date +
        " · Student and driver portals updated with bus assignments and pickup times." +
        (temporary ? " Saved enrolment records unchanged." : "") +
        (error ? " Roster save failed: " + error : ""));
    } catch (e) {
      M("Could not apply schedule. " + String(e).replace("Error: ", ""));
    } finally {
      setApplying(false);
    }
  }
  // Admin edits clear the last confirmation; the automatic re-plan does not.
  const change = (next: typeof tomorrow) => {
    N("");
    setRestored(undefined);
    setTomorrow(next);
  };
  const latest = useRef(0);
  // Every plan found for the same riders and times, whatever buses were
  // available. A plan that parks a bus is still valid when that bus is back,
  // so with more buses the result can never save less fuel than with fewer.
  const found = useRef(new Map<string, Plan[]>());
  async function run() {
    const ticket = ++latest.current;
    W(true);
    B(-1);
    // Tomorrow's riders on their currently assigned buses.
    const current = orders(data, raw).map((p) => schedule(p, raw));
    try {
      if (!people) throw Error("No students need pickup.");
      if (people > s.seats.reduce((a, n) => a + n, 0))
        throw Error("Insufficient seats for " + people + " riders.");
      // Compare plans by diesel, the figure the page reports; one bus is
      // worth perBus metres of driving at the fleet's average mileage.
      const mileage =
        data.buses.reduce((a, b) => a + b.mileage, 0) / data.buses.length;
      const score = (p: Plan) =>
        summary(p, data).fuel + (perBus / 1000 / mileage) * used(p);
      async function solve(sc: Parameters<typeof leanWithin>[0]) {
        let plan: Plan | undefined,
          source = "OR-Tools · new solve";
        if (!offline) {
          // Keep pickups near their usual time; widen only if nothing fits.
          let detail = "";
          for (const window of [span(sc), 15, 25].filter(
            (w, i, a) => w >= span(sc) && a.indexOf(w) === i,
          )) {
            const next = { ...sc, window } as typeof sc;
            const response = await fetch("/api/v1/optimize", {
              method: "POST",
              headers: await planningHeaders(),
              body: JSON.stringify(next),
              signal: AbortSignal.timeout(20000),
            }).catch(() => null);
            if (response?.ok) {
              plan = await response.json();
              sc = next;
              break;
            }
            if (response?.status !== 422) break;
            detail = String((await response.json()).detail);
          }
          if (!plan && detail) throw Error(detail);
        }
        if (!plan) {
          const cached =
            JSON.stringify({ ...replay.scenario, ...sc }) ===
            JSON.stringify(replay.scenario);
          if (cached) plan = replay.plan;
          else {
            const found = leanWithin(sc, current);
            plan = found.plan;
            sc = { ...sc, window: found.window } as typeof sc;
          }
          source = cached
            ? "OR-Tools · cached replay"
            : "Fleet reduction search";
        }
        plan = refine(plan, sc, data.buses.map(b=>b.mileage));
        const problem = check(plan, sc);
        if (problem) throw Error(problem);
        const memo = JSON.stringify({ ...sc, seats: null });
        const known = found.current.get(memo) ?? [];
        known.push(plan);
        found.current.set(memo, known);
        const better = known
          .filter((p) => !check(p, sc))
          .sort((a, b) => score(a) - score(b))[0];
        if (score(better) < score(plan)) {
          plan = better;
          source += " · best plan found so far";
        }
        const w = span(sc);
        if (w > WINDOW)
          source += " · pickups within " + w + " min (" + WINDOW + " min did not fit)";
        return { plan, source, sc };
      }
      // A plan that parks one more bus is also valid here. Try each in the
      // background, so a plan for fewer buses can never beat this one.
      async function improve(chosen: Plan, again: boolean) {
        const spare = raw.seats
          .map((n, i) => (n ? i : -1))
          .filter((i) => i >= 0);
        for (const i of [...(again ? [-1] : []), ...spare]) {
          await new Promise((ok) => setTimeout(ok, 50));
          if (ticket !== latest.current) return;
          const seats = raw.seats.map((n, j) => (j === i ? 0 : n));
          if (people > seats.reduce((a, n) => a + n, 0)) continue;
          const tried = await solve({ ...raw, seats }).catch(() => undefined);
          if (!tried || check(tried.plan, raw) || score(tried.plan) >= score(chosen))
            continue;
          if (ticket !== latest.current) return;
          chosen = tried.plan;
          R({
            plan: chosen,
            source:
              tried.source.split(" · ")[0] +
              " · best of every bus parked in turn" +
              (again ? " · Apply schedule to send it to the portals" : ""),
            key,
            combined: false,
          });
        }
      }
      // The live session already re-planned for these absences: show exactly
      // the routes the portals use when nothing else was changed here.
      const livePlan = live?.published ? live.plan : null;
      if (
        livePlan &&
        !down.length &&
        !merge?.stops &&
        traffic === 1 &&
        !check(livePlan, raw)
      ) {
        const at = live?.replanned
          ? new Date(live.replanned.at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";
        if (ticket !== latest.current) return;
        R({
          plan: livePlan,
          source:
            "Live plan in the portals" +
            (at ? " · re-planned " + at + " · " + live!.replanned!.reason : ""),
          key,
          combined: false,
        });
        A(false);
        W(false);
        await improve(livePlan, true);
        return;
      }
      // Solve with and without combined stops and keep whichever is better,
      // so combining never makes the plan worse than leaving stops alone.
      const [plain, joined] = await Promise.all([
        solve(raw),
        merge?.stops ? solve(merge.s).catch(() => undefined) : undefined,
      ]);
      const combined = !!joined && score(joined.plan) < score(plain.plan);
      let { plan: chosen, source } = combined ? joined! : plain;
      if (merge?.stops)
        source += combined
          ? " · combined stops"
          : " · combining did not help, stops kept";
      if (!combined && !check(current, raw) && score(current) <= score(chosen)) {
        chosen = current;
        source += " · current routes kept";
      }
      if (ticket !== latest.current) return;
      R({ plan: chosen, source, key, combined });
      A(false);
      W(false);
      await improve(chosen, false);
    } catch (e) {
      if (ticket !== latest.current) return;
      R(undefined);
      M(String(e).replace("Error: ", ""));
    } finally {
      if (ticket === latest.current) W(false);
    }
  }
  // Re-plan automatically whenever attendance, maintenance or settings change.
  useEffect(() => {
    if (!optimize || missing || restored || applying) return;
    const id = setTimeout(run, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, optimize, again, live?.version, restored, applying]);
  if (missing)
    return (
      <section className="panel p-6">
        A student uses a stop outside the 38-point road dataset. Reassign them
        to a mapped pickup before planning.
      </section>
    );
  const rows = (valid?.plan ?? plan).flatMap((r, i) =>
    r.length > 2
      ? r.map(([n, t]) => [
          i + 1,
          n ? roads.ids[n] : "School",
          clock(t),
          s.demand[n - 1] || 0,
          distance(r).toFixed(2),
        ])
      : [],
  );
  return (
    <div className="grid gap-4 min-w-0">
      {optimize && (
        <section className="panel p-5 grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-xl">Route optimization</h2>
              <p>{live?.date ?? "Active pickup day"} · {people} riders · {absent.length} absent</p>
            </div>
            <div className="flex flex-wrap gap-3">
            <button className="action" disabled={!valid || !!blocked || applying}
              onClick={applyPlan}>
              {applying ? "Publishing…" : "Apply optimized schedule"}
            </button>
            <button type="button" className="flex items-center gap-2 rounded-xl border px-4 py-3 font-bold"
              disabled={applying || live?.trips.some(t => t !== "Ready") || (!live && scope !== "demo")}
              onClick={resetOptimization}>
              <RotateCcw size={16} /> Reset optimization
            </button>
            </div>
          </div>
          <p>{restored ? "Original routes active · 0 buses saved. Select Re-run to compare a new plan." : blocked || "Publish optimized bus numbers, stops and pickup times to student, parent and driver portals."}</p>
          {message && <strong role="alert">{message}</strong>}
          {note && <strong role="status">{note}</strong>}
        </section>
      )}
      {page === 3 ? (
        <section className="panel row">
          <strong>Assigned pickup sequence</strong>
          <span>
            {people} students · {base.km.toFixed(1)} km
          </span>
        </section>
      ) : (
        <>
          <fieldset
            onChange={() => {
              setRestored(undefined);
              M("");
              N("");
            }}
            className="panel p-5 grid md:grid-cols-3 gap-4 items-end"
          >
            <label>
              Combine nearby stops
              <select value={radius} onChange={(e) => Rd(+e.target.value)}>
                <option value={0}>Off · keep every stop</option>
                <option value={100}>Within 100 m walk</option>
                <option value={400}>Within 400 m walk</option>
                <option value={600}>Within 600 m walk</option>
                <option value={800}>Within 800 m walk</option>
              </select>
            </label>
            <label>
              Traffic
              <select value={traffic} onChange={(e) => T(+e.target.value)}>
                {["Free flow", "Light", "Moderate", "Heavy", "Severe"].map(
                  (x, i) => (
                    <option key={x} value={[1, 1.15, 1.35, 1.75, 2.2][i]}>
                      {x}
                    </option>
                  ),
                )}
              </select>
            </label>
            <div className="autorun" aria-live="polite">
              <span>
                {busy
                  ? "Re-planning…"
                  : valid
                    ? "Plan updated automatically"
                    : "Waiting for changes"}
              </span>
              <button type="button" onClick={() => { N(""); M(""); if (restored) setRestored(undefined); else run(); }} disabled={busy || applying}>
                <RefreshCw size={15} className={busy ? "spin" : ""} />
                Re-run
              </button>
            </div>
          </fieldset>
          <section className="panel p-5 grid gap-3">
            <div className="flex flex-wrap justify-between gap-3 items-center">
              <div>
                <strong>Buses in maintenance</strong>
                <p>
                  Ticked buses get no route. Applying the plan also marks them
                  under maintenance in Fleet.
                </p>
              </div>
            </div>
            <div className="maint">
              {data.buses.map((b, i) => {
                const fleetDown = !b.active;
                return (
                  <label key={i} className={fleetDown || down.includes(i) ? "on" : ""}>
                    <input
                      type="checkbox"
                      disabled={fleetDown}
                      checked={fleetDown || down.includes(i)}
                      onChange={(e) =>
                        change({
                          ...tomorrow,
                          down: e.target.checked
                            ? [...down, i]
                            : down.filter((x) => x !== i),
                        })
                      }
                    />
                    <span>
                      <b>{b.id}</b> · {b.seats} seats
                      {fleetDown && " · in Fleet"}
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
          <section className="panel p-5 grid gap-3">
            <div className="flex flex-wrap justify-between gap-3 items-center">
              <div>
                <strong>Schedule absences</strong>
                <p>
                  {live
                    ? reported.length
                      ? reported.length +
                        " of " +
                        pupils.length +
                        " students absent for this schedule. Next-day routes publish at 10 PM IST."
                      : "No absences for this schedule."
                    : "Open the Admin portal once to start today’s session. Parents then report absences from their portal."}
                </p>
              </div>
              {reported.length > 6 && (
                <label className="searchbox">
                  <Search size={15} />
                  <input
                    placeholder="Search absent students"
                    value={query}
                    onChange={(e) => Q(e.target.value)}
                  />
                </label>
              )}
            </div>
            {reported.length > 0 && (
              <div className="attend">
                {reported
                  .filter((p) =>
                    (p.name + " " + reg(p.id))
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((p) => {
                    const when = p.events.find((e) =>
                      e.text.includes("reported absence"),
                    );
                    return (
                      <div key={p.id} className="off">
                        <UserX size={16} />
                        <span>
                          {p.name}
                          <small>{reg(p.id)}</small>
                        </span>
                        <em>
                          {when
                            ? new Date(when.at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "Absent"}
                        </em>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        </>
      )}
      <p>
        {page===3?"Assigned sequence":"Compared with original routes · "+absent.length+" absent · target ±"+WINDOW+" min"}
        {" "}· One spare seat reserved per bus · College arrival by 07:55 · 2 min per stop · Traffic {traffic}× · Estimated bus emissions only
      </p>

      {issue && (
        <p className="p-3 bg-amber-100 rounded-xl">
          Original schedule fails a constraint. {issue} Savings disabled.
        </p>
      )}
      {valid && after && (
        <section className="panel p-5 result">
          <div className="flex flex-wrap justify-between gap-3">
            <strong>{valid.source}</strong>
            <p className="w-full">Savings below compare with the original fixed routes (all 10 buses, before EcoPath). Applying a schedule changes today’s routes, not this comparison.</p>
            {!issue && base.km > 0 && (
              <b className="text-emerald-700">
                {((100 * Math.abs(base.km - after.km)) / base.km).toFixed(2)}% {after.km<=base.km?"less":"more"} distance
              </b>
            )}
            <a
              className="flex gap-2"
              download="schedule.csv"
              href={
                "data:text/csv;charset=utf-8," +
                encodeURIComponent(
                  "Bus,Stop ID,Arrival,Riders boarding,Route km\n" +
                    rows.map((r) => r.join(",")).join("\n"),
                )
              }
            >
              <Download size={16} />
              Schedule CSV
            </a>
          </div>
          {radius > 0 && !merge?.stops && (
            <p className="mt-3">
              No pickup stops are within {radius} m of each other, so every
              stop is kept. Try a wider walking distance.
            </p>
          )}
          {merged && merged.stops > 0 && (
            <p className="mt-3">
              Combined {merged.stops} stops into nearby pickups ·{" "}
              {merged.students} students walk to a stop on average{" "}
              {Math.round(merged.avg)} m away (at most {Math.round(merged.max)}{" "}
              m, straight line) · {s.demand.filter(Boolean).length} stops
              instead of {raw.demand.filter(Boolean).length}. Check walking
              safety before applying.
            </p>
          )}
          {!issue && (
            <div className="saved">
              <div>
                <b>{used(baseline) - used(valid.plan)}</b>
                <span>
                  bus{used(baseline) - used(valid.plan) === 1 ? "" : "es"} saved
                  · {used(valid.plan)} of {used(baseline)} needed
                </span>
              </div>
              <div>
                <b>{Math.abs(base.fuel - after.fuel).toFixed(2)} L</b>
                <span>
                  diesel {base.fuel >= after.fuel ? "saved" : "extra"} per morning · ₹
                  {Math.round(Math.abs(base.fuel - after.fuel) * price).toLocaleString(
                    "en-IN",
                  )}
                </span>
              </div>
              <div>
                <b>
                  {Math.round(
                    (100 * people) /
                      valid.plan.reduce(
                        (n, r, i) => n + (r.length > 2 ? data.buses[i].seats : 0),
                        0,
                      ),
                  )}
                  %
                </b>
                <span>
                  seats filled · was{" "}
                  {Math.round(
                    (100 * usualPeople) /
                      baseline.reduce(
                        (n, r, i) => n + (r.length > 2 ? original.buses[i].seats : 0),
                        0,
                      ),
                  )}
                  %
                </span>
              </div>
              <div>
                <b>{Math.abs(base.co2 - after.co2).toFixed(2)} kg</b>
                <span>
                  CO₂ {base.co2 >= after.co2 ? "saved" : "extra"} · {(Math.abs(base.co2 - after.co2) * 220).toFixed(0)} kg
                  over 220 school days
                </span>
              </div>
            </div>
          )}
          {valid.plan.some((r) => r.length > 2) && (
            <p className="ontime">
              Latest planned campus arrival{" "}
              <b>
                {clock(
                  Math.max(
                    ...valid.plan.filter((r) => r.length > 2).map((r) => r.at(-1)![1]),
                  ),
                )}
              </b>{" "}
              · at least {BUFFER} min before school starts at {SCHOOL}
            </p>
          )}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-5">
            {[
              [
                "Buses",
                baseline.filter((r) => r.length > 2).length,
                valid.plan.filter((r) => r.length > 2).length,
                "used",
              ],
              ["Distance", base.km, after.km, "km"],
              ["Fuel", base.fuel, after.fuel, "L"],
              ["Fuel cost", base.fuel * price, after.fuel * price, "₹"],
              ["CO₂", base.co2, after.co2, "kg"],
            ].map(([label, x, y, u]) => (
              <div key={label}>
                {label} · {u}
                <strong className="block">
                  {!issue && Number(x).toFixed(1) + " → "}
                  {Number(y).toFixed(1)}
                </strong>
                {!issue && (
                  <p>
                    {Math.abs(+x - +y).toFixed(2)}{" "}
                    {+x >= +y ? "saved" : "increase"}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="flex gap-3 items-center flex-wrap">
        <button
          className={before || !valid ? "action" : ""}
          onClick={() => A(true)}
        >
          Original
        </button>
        {valid && (
          <button className={!before ? "action" : ""} onClick={() => A(false)}>
            Optimized
          </button>
        )}
        <select
          aria-label="Inspect bus"
          value={bus}
          onChange={(e) => B(+e.target.value)}
        >
          <option value={-1}>All buses</option>
          {data.buses.map((b, i) => (
            <option key={i} value={i}>
              {b.id}
            </option>
          ))}
        </select>
      </div>
      <div className="grid xl:grid-cols-[1.6fr_1fr] gap-4">
        <Network pick={B} plan={plan} bus={bus} data={data} paused={paused} />
        <div className="panel p-4 overflow-auto max-h-[480px]">
          {plan.map((r, i) => (
            <details
              key={i}
              open={bus === i}
              className="py-3 border-b border-gray-100"
            >
              <summary
                className="cursor-pointer font-bold"
                style={{
                  borderLeft: "4px solid " + data.buses[i].color,
                  paddingLeft: 8,
                }}
              >
                {data.buses[i].id} ·{" "}
                {load(
                  r.map((a) => a[0]),
                  valid && !before ? s : raw,
                )}{" "}
                / {data.buses[i].seats} · {distance(r).toFixed(1)} km
              </summary>
              {r.length > 2
                ? r.map(([n, t], j) => (
                    <p key={j} className="py-1">
                      {clock(t)} ·{" "}
                      {n
                        ? data.stops.find((x) => x.id === roads.ids[n])?.name
                        : "School"}
                    </p>
                  ))
                : "No pickups"}
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}
