import { useState, useEffect } from "react";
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
  local,
  lean,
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
import type { Records } from "./records";
import { Download, Play, Pause, Sparkles } from "lucide-react";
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
    [limit, Lm] = useState(60),
    [offline, O] = useState(-1),
    [extra, E] = useState(0),
    [bus, B] = useState(focusBus),
    [before, A] = useState(false),
    [goal, G] = useState("fleet"),
    [radius, Rd] = useState(0);
  const [busy, W] = useState(false),
    [message, M] = useState(""),
    [result, R] = useState<{
      plan: Plan;
      source: string;
      key: string;
      combined: boolean;
    }>();
  const fleet = goal === "fleet";
  const raw = {
    ...inputs(data, traffic, limit, offline, extra),
    ...(fleet ? { vehicle_cost: perBus } : {}),
  };
  // Optional stop combining: the solver plans the merged pickups, while the
  // baseline stays the school's current stops for an honest comparison.
  const merge = radius ? combine(raw, radius) : undefined;
  const key = JSON.stringify(raw) + radius;
  const baseline = orders(data, raw).map((p) => schedule(p, raw));
  const missing = data.pupils.some(
    (p) => !p.archived && !roads.ids.includes(p.stop),
  );
  const issue = check(baseline, raw);
  const valid = result?.key === key ? result : undefined;
  // Combining is used only when it beat the plain plan on the last solve.
  const merged = merge?.stops && (!valid || valid.combined) ? merge : undefined;
  const s = merged?.s ?? raw;
  const plan = valid && !before ? valid.plan : baseline;
  const base = summary(baseline, data),
    after = valid && summary(valid.plan, data);
  const people = s.demand.reduce((a, n) => a + n, 0);
  function applyPlan() {
    if (
      !valid ||
      check(valid.plan, s) ||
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
    valid.plan.forEach((r, i) =>
      r.slice(1, -1).forEach(([n, t]) => {
        const stop = next.stops.find((v) => v.id === roads.ids[n])!;
        stop.bus = i;
        stop.time = clock(t);
      }),
    );
    const error = save(next);
    if (!error) {
      R(undefined);
      A(true);
    }
    M(error || "Assignments updated. Review the new schedule under Routes.");
  }
  async function run() {
    W(true);
    M("");
    R(undefined);
    B(-1);
    try {
      if (!people) throw Error("No students need pickup.");
      if (people > s.seats.reduce((a, n) => a + n, 0))
        throw Error("Insufficient seats for " + people + " riders.");
      // Fewest-buses goal: one bus is worth perBus metres of driving.
      const score = (p: Plan) =>
        summary(p, data).km + (fleet ? (perBus / 1000) * used(p) : 0);
      async function solve(sc: typeof raw) {
        let plan: Plan | undefined,
          source = "OR-Tools · new solve";
        if (location.protocol !== "file:") {
          const response = await fetch("/api/v1/optimize", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(sc),
            signal: AbortSignal.timeout(10000),
          }).catch(() => null);
          if (response?.ok) plan = await response.json();
          else if (response?.status === 422)
            throw Error(String((await response.json()).detail));
        }
        if (!plan) {
          const cached =
            JSON.stringify({ ...replay.scenario, ...sc }) ===
            JSON.stringify(replay.scenario);
          plan = cached
            ? replay.plan
            : fleet
              ? lean(sc, baseline)
              : local(sc, baseline);
          source = cached
            ? "OR-Tools · cached replay"
            : fleet
              ? "Fleet reduction search"
              : "Local insertion search";
        }
        const problem = check(plan, sc);
        if (problem) throw Error(problem);
        return { plan, source };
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
      if (!combined && !issue && score(baseline) <= score(chosen)) {
        chosen = baseline;
        source += " · baseline retained";
      }
      R({ plan: chosen, source, key, combined });
      A(false);
    } catch (e) {
      M(String(e).replace("Error: ", ""));
    } finally {
      W(false);
    }
  }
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
        <fieldset
          disabled={busy}
          onChange={() => M("")}
          className="panel p-5 grid md:grid-cols-4 gap-4"
        >
          <label>
            Goal
            <select value={goal} onChange={(e) => G(e.target.value)}>
              <option value="fleet">Fewest buses and fuel</option>
              <option value="distance">Shortest distance only</option>
            </select>
          </label>
          <label>
            Combine nearby stops
            <select value={radius} onChange={(e) => Rd(+e.target.value)}>
              <option value={0}>Off · keep every stop</option>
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
          <label>
            Bus out of service
            <select value={offline} onChange={(e) => O(+e.target.value)}>
              <option value={-1}>None</option>
              {data.buses.map((b, i) => (
                <option key={i} value={i}>
                  {b.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trip limit · {limit} min
            <input
              type="range"
              min="30"
              max="60"
              value={limit}
              onChange={(e) => Lm(+e.target.value)}
            />
          </label>
          <label>
            Extra riders · {extra}
            <input
              type="range"
              min="0"
              max="70"
              value={extra}
              onChange={(e) => E(+e.target.value)}
            />
          </label>
          <button className="action md:col-span-2 justify-center" onClick={run}>
            <Sparkles size={17} />
            {busy ? "Finding a feasible schedule…" : "Optimize routes"}
          </button>
        </fieldset>
      )}
      <p>
        {page === 3
          ? "Original sequence"
          : extra || offline !== -1
            ? "What-if scenario · not applied"
            : "Review before applying"}{" "}
        · School round trip by 08:15 · 2 min per stop · Pickup flexibility ±25
        min · Traffic {traffic}× · Estimated bus emissions only
      </p>
      {message && <strong role="alert">{message}</strong>}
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
            {page === 5 && !extra && offline === -1 && !before && (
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
                    (100 * people) /
                      baseline.reduce(
                        (n, r, i) => n + (r.length > 2 ? s.seats[i] : 0),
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
