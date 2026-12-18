import { useState, useEffect, useRef } from "react";
import {
  MapContainer,
  TileLayer,
  Polyline,
  CircleMarker,
  Tooltip,
  Marker,
} from "react-leaflet";
import L from "leaflet";
import {
  check,
  clock,
  distance,
  inputs,
  legs,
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
  type Route,
} from "./planning";
import { reg, type Records } from "./records";
import { useLive, liveKey } from "./Portals";
import { WINDOW, dispatch } from "./dispatch";
import { Download, Play, Pause, RefreshCw, Search, UserX } from "lucide-react";
type Point = [number, number];
function point(n: number): Point {
  return [roads.points[n][1], roads.points[n][0]];
}
function line(a: number, b: number) {
  return (legs[a + "-" + b] || [point(a), point(b)]) as Point[];
}
function vehicle(route: Route, t: number): Point {
  const j = route.findIndex(([, when]) => when > t);
  if (j <= 0) return point(0);
  const [a, start] = route[j - 1],
    [b, end] = route[j];
  const from = start + (a ? 120 : 0);
  const path = line(a, b);
  const f = Math.min(1, Math.max(0, (t - from) / Math.max(1, end - from)));
  const step = (path.length - 1) * f,
    k = Math.floor(step);
  const left = path[k],
    right = path[k + 1] || left;
  return left.map((x, i) => x + (right[i] - x) * (step - k)) as Point;
}
function Playback({
  plan,
  bus,
  data,
  paused,
}: {
  plan: Plan;
  bus: number;
  data: Records;
  paused: boolean;
}) {
  const [time, tick] = useState(3000),
    [running, play] = useState(!paused);
  useEffect(() => {
    if (!running || paused) return;
    const id = setInterval(() => tick((t) => (t + 6) % 5400), 100);
    return () => clearInterval(id);
  }, [paused, running]);
  const [tiles, setTiles] = useState(location.protocol !== "file:");
  return (
    <div className="panel overflow-hidden">
      <MapContainer
        center={point(0)}
        bounds={roads.points.map((_, i) => point(i))}
        boundsOptions={{ padding: [25, 25] }}
        scrollWheelZoom={false}
        style={{ height: 365 }}
      >
        {tiles && (
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            eventHandlers={{ tileerror: () => setTiles(false) }}
          />
        )}
        {plan.map(
          (r, i) =>
            r.length > 2 &&
            (bus < 0 || bus === i) && (
              <Track key={i} route={r} data={data} i={i} time={time} />
            ),
        )}
        <CircleMarker
          center={point(0)}
          radius={9}
          color="white"
          fillColor="#12392c"
          fillOpacity={1}
        >
          <Tooltip permanent>School</Tooltip>
        </CircleMarker>
      </MapContainer>
      <div className="row">
        <button
          aria-label="Toggle playback"
          disabled={paused}
          onClick={() => play(!running)}
        >
          {running && !paused ? <Pause /> : <Play />}
        </button>
        <b>{clock(time)}</b>
        <input
          aria-label="Replay time"
          type="range"
          min={0}
          max={5400}
          value={time}
          onChange={(e) => {
            play(false);
            tick(+e.target.value);
          }}
        />
      </div>
      <p className="px-4 pb-3">
        Simulated playback · OSRM ·{" "}
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors
        </a>{" "}
        · Dashed lines connect uncached legs.{" "}
        {tiles ? "" : "Offline map without tiles."}
      </p>
    </div>
  );
}
function Track({
  route: r,
  data,
  i,
  time,
}: {
  route: Route;
  data: Records;
  i: number;
  time: number;
}) {
  const b = data.buses[i];
  return (
    <>
      {r.slice(1).map(([n, t], j) => {
        const a = r[j][0];
        return (
          <Polyline
            key={j}
            positions={line(a, n)}
            pathOptions={{
              color: b.color,
              weight: 4,
              dashArray: legs[a + "-" + n] ? undefined : "6 6",
            }}
          >
            <Tooltip>
              {b.id} · {clock(t)} ·{" "}
              {n
                ? data.stops.find((s) => s.id === roads.ids[n])?.name
                : "School"}
            </Tooltip>
          </Polyline>
        );
      })}
      <Marker
        position={vehicle(r, time)}
        icon={L.divIcon({
          className: "",
          html:
            '<b class="pin" style="background:' +
            b.color +
            '">' +
            (i + 1) +
            "</b>",
          iconAnchor: [12, 12],
        })}
      >
        <Tooltip>{b.id}</Tooltip>
      </Marker>
    </>
  );
}
/** Buses the admin takes out for maintenance, kept on this device. */
type Tomorrow = { down: number[] };
const tomorrowKey = "ecoroute.tomorrow.v1";
function useTomorrow() {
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
  // Absences come only from parents cancelling a ride in their portal.
  const live = useLive();
  const reported = live?.pupils?.filter((p) => p.cancelled) ?? [];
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
  // Savings are measured against the usual day: everyone rides on the
  // assigned buses.
  const baseline = orders(data, usual).map((p) => schedule(p, usual));
  const missing = data.pupils.some(
    (p) => !p.archived && !roads.ids.includes(p.stop),
  );
  const issue = check(baseline, usual);
  const valid = result?.key === key ? result : undefined;
  // Combining is used only when it beat the plain plan on the last solve.
  const merged = merge?.stops && (!valid || valid.combined) ? merge : undefined;
  const s = merged?.s ?? raw;
  const plan = valid && !before ? valid.plan : baseline;
  const base = summary(baseline, data),
    after = valid && summary(valid.plan, data);
  const people = s.demand.reduce((a, n) => a + n, 0),
    usualPeople = usual.demand.reduce((a, n) => a + n, 0);
  async function applyPlan() {
    if (
      !valid ||
      // Plans may have widened the pickup window when 15 minutes did not fit.
      check(valid.plan, { ...s, window: 25 } as typeof s) ||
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
    let shared = "";
    if (live?.published && live.pupils) {
      const moves: [number, number][] = [];
      if (merged)
        live.pupils.forEach((p) => {
          const n = roads.ids.indexOf(p.stop);
          if (n > 0 && merged.into[n - 1] !== n)
            moves.push([p.id, roads.ids[merged.into[n - 1]]]);
        });
      try {
        await dispatch(liveKey(), {
          action: "adopt",
          plan: valid.plan,
          moves,
          down,
          version: live.version,
        });
        shared =
          " Every student, parent and driver portal now shows the new bus, stop and time.";
      } catch (e) {
        M(
          "Not applied: " +
            String(e).replace("Error: ", "") +
            ". The portals keep the current schedule.",
        );
        N("");
        return;
      }
    }
    const error = save(next);
    if (!error) {
      A(true);
      setTomorrow({ ...tomorrow, down: [] });
      Again((n) => n + 1);
    }
    M(error);
    N(error ? "" : "Assignments updated." + shared + " Review the new schedule under Routes.");
  }
  // Admin edits clear the last confirmation; the automatic re-plan does not.
  const change = (next: typeof tomorrow) => {
    N("");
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
    M("");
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
        if (location.protocol !== "file:") {
          // Keep pickups near their usual time; widen only if nothing fits.
          let detail = "";
          for (const window of [span(sc), 15, 25].filter(
            (w, i, a) => w >= span(sc) && a.indexOf(w) === i,
          )) {
            const next = { ...sc, window } as typeof sc;
            const response = await fetch("/api/v1/optimize", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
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
    if (!optimize || missing) return;
    const id = setTimeout(run, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, optimize, again, live?.version]);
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
              <button type="button" onClick={run} disabled={busy}>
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
                <strong>Absences reported by parents</strong>
                <p>
                  {live
                    ? reported.length
                      ? reported.length +
                        " of " +
                        pupils.length +
                        " students absent today. Routes re-plan on their own; no attendance to mark."
                      : "No absences reported today. Every student rides."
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
                      e.text.includes("cancelled"),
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
        {page === 3
          ? "Original sequence"
          : absent.length
            ? "Today only · " + absent.length + " absent · pickups within " + WINDOW + " min of usual · compared with the usual day"
            : "Review before applying · pickups within " + WINDOW + " min of usual · compared with the usual day"}{" "}
        · School round trip by 08:15 · 2 min per stop · Pickup flexibility ±25
        min · Traffic {traffic}× · Estimated bus emissions only
      </p>
      {message && <strong role="alert">{message}</strong>}
      {note && <strong role="status">{note}</strong>}
      {issue && (
        <p className="p-3 bg-amber-100 rounded-xl">
          Original schedule fails a constraint. {issue} Savings disabled.
        </p>
      )}
      {valid && after && (
        <section className="panel p-5 result">
          <div className="flex flex-wrap justify-between gap-3">
            <strong>{valid.source}</strong>
            {!issue && base.km > 0 && (
              <b className="text-emerald-700">
                {((100 * (base.km - after.km)) / base.km).toFixed(1)}% less
                distance
              </b>
            )}
            {optimize && !absent.length && !before && (
              <button className="action" onClick={applyPlan}>
                Apply schedule
              </button>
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
                <b>{(base.fuel - after.fuel).toFixed(1)} L</b>
                <span>
                  diesel saved per morning · ₹
                  {Math.round((base.fuel - after.fuel) * price).toLocaleString(
                    "en-IN",
                  )}
                </span>
              </div>
              <div>
                <b>
                  {Math.round(
                    (100 * people) /
                      valid.plan.reduce(
                        (n, r, i) => n + (r.length > 2 ? s.seats[i] : 0),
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
                        (n, r, i) => n + (r.length > 2 ? usual.seats[i] : 0),
                        0,
                      ),
                  )}
                  %
                </span>
              </div>
              <div>
                <b>{(base.co2 - after.co2).toFixed(1)} kg</b>
                <span>
                  CO₂ saved · {((base.co2 - after.co2) * 220).toFixed(0)} kg
                  over 220 school days
                </span>
              </div>
            </div>
          )}
          {valid.plan.some((r) => r.length > 2) && (
            <p className="ontime">
              Every bus reaches school by{" "}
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
        <Playback plan={plan} bus={bus} data={data} paused={paused} />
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
                Bus 0{i + 1} ·{" "}
                {load(
                  r.map((a) => a[0]),
                  valid && !before ? s : raw,
                )}{" "}
                / {s.seats[i]} · {distance(r).toFixed(1)} km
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
