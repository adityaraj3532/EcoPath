import { openDemoRole } from "./dispatch";
import { Decision, Seats } from "./Changes";
import { validate } from "./records";
import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  CircleMarker,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import {
  BusFront,
  MapPin,
  Users,
  GraduationCap,
  Radio,
  ClipboardCheck,
  Route,
  ArrowLeft,
  Copy,
} from "lucide-react";
import {
  dispatch,
  offline,
  label,
  start,
  type State,
  type Action,
  type Role,
  type Child,
  type GPS,
} from "./dispatch";
import {
  inputs,
  check,
  clock,
  orders,
  schedule,
  local,
  roads,
  legs,
  replay,
  summary,
  type Plan,
} from "./planning";
import type { Records } from "./records";
function useSession(key: string) {
  const [state, set] = useState<State>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    set(undefined);
    if (!key) return;
    let alive = true;
    async function read() {
      const n = generation.current;
      try {
        const fresh = await dispatch(key);
        if (alive && n === generation.current) {
          set(fresh);
          warn("");
        }
      } catch (e) {
        if (alive) {
          warn(String(e));
          set(undefined);
        }
      }
    }
    read();
    const id = setInterval(read, 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [key]);
  async function act(body: Action) {
    generation.current++;
    wait(true);
    warn("");
    try {
      const next = await dispatch(key, body);
      if (!next.token) set(next);
      return next;
    } catch (e) {
      warn(String(e));
    } finally {
      generation.current++;
      wait(false);
    }
  }
  return { state, error, busy, act, warn };
}
type Act = ReturnType<typeof useSession>["act"];
function Follow({ pos }: { pos: GPS }) {
  const map = useMap();
  useEffect(() => {
    map.panTo([pos.lat, pos.lng]);
  }, [pos.lat, pos.lng, map]);
  return null;
}
function Tracker({ gps, bus }: { gps: State["gps"]; bus: number }) {
  const pos = gps[bus];
  const fresh = pos && Date.now() - pos.at < 60000;
  return (
    <section className="panel overflow-hidden">
      <div className="row">
        <strong className="flex items-center gap-2">
          <Radio size={18} />
          {label(bus)} GPS
        </strong>
        <span>
          {fresh
            ? "Updated " + new Date(pos.at).toLocaleTimeString()
            : "No recent signal"}
        </span>
      </div>
      {fresh ? (
        <MapContainer
          center={[pos.lat, pos.lng]}
          zoom={15}
          style={{ height: 315 }}
          scrollWheelZoom={false}
        >
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="© OpenStreetMap contributors"
          />
          <Follow pos={pos} />
          <Marker
            position={[pos.lat, pos.lng]}
            icon={L.divIcon({
              className: "",
              html:
                '<b class="pin" style="background:#057755">' +
                (bus + 1) +
                "</b>",
            })}
          >
            <Tooltip>{label(bus)}</Tooltip>
          </Marker>
        </MapContainer>
      ) : (
        <div className="signal">
          <BusFront size={38} />
          <p>
            {offline
              ? "Live sharing needs the connected server."
              : "Waiting for the bus device to share its location."}
          </p>
        </div>
      )}
    </section>
  );
}
function Profile({ s, act }: { s: State; act: Act }) {
  const p = s.child;
  const [stop, choose] = useState(p.request?.stop ?? p.stop),
    [message, note] = useState("");
  const [target, setTarget] = useState("pickup");
  const pickup = target === "pickup";
  function locate() {
    if (!navigator.geolocation) {
      note("Select a pickup manually.");
      return;
    }
    note("Finding a nearby pickup…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const sorted = roads.points
          .map(([lng, lat], i) => ({
            id: roads.ids[i],
            km: Math.hypot(
              (lat - coords.latitude) * 111,
              (lng - coords.longitude) * 98,
            ),
          }))
          .filter((o) => o.id >= 0 && s.choices.some((x) => x.id === o.id))
          .sort((a, b) => a.km - b.km);
        if (!sorted.length || sorted[0].km > 3) {
          note("Outside the demo service area. Choose a stop manually.");
          return;
        }
        choose(sorted[0].id);
        note(
          "Nearest pickup is " +
            Math.round(sorted[0].km * 1000) +
            " m away in a straight line. Check walking safety.",
        );
      },
      () => note("Location unavailable. Choose a stop manually."),
      { timeout: 10000 },
    );
  }
  return (
    <form
      className="panel p-5 grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const name = String(f.get("name")).trim(),
          grade = String(f.get("grade")).trim();
        if (s.role === "student" && !String(f.get("note")).trim())
          return note("Enter a reason for the change.");
        if (!name || !grade) return note("Enter name and class.");
        if (
          await act({
            action: "submit",
            target: String(f.get("target")),
            name,
            grade,
            preferred: String(f.get("preferred")) || undefined,
            note: String(f.get("note")).trim(),
            stop,
          })
        )
          note("Request submitted.");
      }}
    >
      <strong>Request a transport change</strong>
      <label>
        Change
        <select
          name="target"
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            choose(e.target.value === "pickup" ? p.stop : (p.drop ?? p.stop));
          }}
        >
          <option value="pickup">Pickup</option>
          <option value="drop-off">Return drop-off</option>
        </select>
      </label>
      <label>
        Name
        <input
          name="name"
          required
          maxLength={60}
          defaultValue={p.request?.name ?? p.name}
        />
      </label>
      <label>
        Class and section
        <input
          name="grade"
          required
          maxLength={12}
          defaultValue={p.request?.grade ?? p.grade}
        />
      </label>
      <label>
        Requested location
        <select value={stop} onChange={(e) => choose(+e.target.value)}>
          {s.choices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} · {label(o.bus)}{" "}
              {pickup &&
                " · " + o.time + " · " + o.available + " seats free today"}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="flex gap-2 font-bold" onClick={locate}>
        <MapPin size={18} />
        Find nearest stop
      </button>
      <p>
        Only the selected stop is submitted. Device coordinates stay on this
        device.
      </p>
      <label>
        Preferred {pickup ? "pickup" : "return"} time
        <input
          key={target}
          type="time"
          name="preferred"
          defaultValue={(pickup ? p.stopTime : p.dropTime) ?? ""}
        />
      </label>
      <small>
        Admin reviews your preferred time. Follow the published bus schedule
        until it changes.
      </small>
      <label>
        Reason for change {s.role === "student" ? "(required)" : "(optional)"}
        <input
          name="note"
          maxLength={120}
          required={s.role === "student"}
          placeholder="Why do you need this change?"
          defaultValue={p.request?.note}
        />
      </label>
      <button className="action">Send to admin</button>
      <p role="status">{message}</p>
    </form>
  );
}
function DriverRoute({ s }: { s: State }) {
  const stops = s.stops
    .filter((o) => s.pupils.some((p) => p.stop === o.id))
    .sort((a, b) => a.time.localeCompare(b.time));
  if (!s.published || !stops.length) return null;
  const order = [0, ...stops.map((o) => roads.ids.indexOf(o.id)), 0];
  const coords = order.map(
    (n) => [roads.points[n][1], roads.points[n][0]] as [number, number],
  );
  return (
    <section className="panel overflow-hidden">
      <div className="row">
        <strong>Published route</strong>
        {stops.length} pickups
      </div>
      <MapContainer
        bounds={coords}
        boundsOptions={{ padding: [30, 30] }}
        scrollWheelZoom={false}
        style={{ height: 300 }}
      >
        {!offline && (
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="© OpenStreetMap contributors"
          />
        )}
        {order.slice(1).map((n, i) => {
          const path = legs[order[i] + "-" + n];
          return (
            <Polyline
              key={i}
              positions={
                (path as [number, number][]) || [coords[i], coords[i + 1]]
              }
              pathOptions={{
                weight: 4,
                color: "#008764",
                dashArray: path ? undefined : "6 4",
              }}
            />
          );
        })}
        {coords.slice(0, -1).map((c, i) => (
          <CircleMarker
            key={i}
            center={c}
            radius={8}
            fillOpacity={1}
            color="#163f35"
          >
            <Tooltip permanent>
              {i ? i + " · " + stops[i - 1].time : "School"}
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
      <p className="p-4">
        OSRM · © OpenStreetMap contributors · Dashed lines indicate uncached
        legs. For planning only.
      </p>
    </section>
  );
}
function Driver({ s, act, token }: { s: State; act: Act; token: string }) {
  const active = s.metrics.trip === "Active";
  const [sharing, toggle] = useState(false),
    [msg, M] = useState("");
  useEffect(() => {
    if (!sharing || s.metrics.trip !== "Active") return;
    if (!navigator.geolocation) {
      M("GPS needs HTTPS and browser permission.");
      toggle(false);
      return;
    }
    let active = true,
      last = 0;
    const refresh = () =>
      navigator.geolocation.getCurrentPosition(
        async ({ coords, timestamp }) => {
          if (
            !active ||
            Date.now() - last < 4000 ||
            Date.now() - timestamp > 30000
          )
            return;
          last = Date.now();
          try {
            await dispatch(token, {
              action: "gps",
              lat: coords.latitude,
              lng: coords.longitude,
            });
            if (active)
              M("Location sent at " + new Date().toLocaleTimeString());
            else await dispatch(token, { action: "stop" });
          } catch (e) {
            M(String(e));
            toggle(false);
          }
        },
        () => {
          if (!active) return;
          M("GPS unavailable. Check location permission and HTTPS.");
          toggle(false);
        },
        { enableHighAccuracy: true, timeout: 9500, maximumAge: 0 },
      );
    refresh();
    const interval = setInterval(refresh, 10000);
    return () => {
      active = false;
      clearInterval(interval);
      dispatch(token, { action: "stop" }).catch(() => {});
    };
  }, [sharing, token, active]);
  return (
    <>
      <section className="panel p-5 grid gap-3">
        <strong>{label(s.id)} · Bus device</strong>
        <p>
          Share only from the bus, while parked. School dispatch and present
          families on this bus can see the latest fix. Keep this page open.
          Fixes expire after 60 seconds.
        </p>
        <button
          disabled={offline || !active}
          className="action"
          onClick={() => toggle(!sharing)}
        >
          {sharing ? "Stop sharing" : "Share bus GPS"}
        </button>
        <p>{msg}</p>
      </section>
      <Seats s={s} />
      <section className="panel p-5 grid gap-4">
        {s.metrics.trip === "Ready" && (
          <button
            className="action"
            disabled={!s.published || !s.pupils.length}
            onClick={() => act({ action: "begin" })}
          >
            Start trip
          </button>
        )}
        {active && (
          <>
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                act({
                  action: "report",
                  note: String(f.get("event")),
                  delay: Number(f.get("minutes")),
                });
              }}
            >
              <select name="event">
                <option>Traffic delay</option>
                <option>Breakdown</option>
                <option>Emergency</option>
                <option>Service resumed</option>
              </select>
              <label>
                Delay in minutes
                <input
                  type="number"
                  min="0"
                  max="120"
                  required
                  name="minutes"
                  defaultValue="5"
                />
              </label>
              <button>Notify families</button>
            </form>
            <button
              className="action"
              onClick={async () => {
                if (await act({ action: "end" })) toggle(false);
              }}
            >
              End trip
            </button>
          </>
        )}
      </section>
      <Tracker bus={s.id} gps={s.gps} />
      <DriverRoute s={s} />
      <section className="panel p-5">
        <strong>Passenger list · {s.pupils.length}</strong>
        {!s.published ? (
          <p>Waiting for admin to publish today’s route.</p>
        ) : (
          s.stops
            .slice()
            .sort((a, b) => a.time.localeCompare(b.time))
            .map(
              (o) =>
                s.pupils.some((p) => p.stop === o.id) && (
                  <div key={o.id} className="mt-4">
                    <b>
                      {o.time} · {o.name}
                    </b>
                    {s.pupils
                      .filter((p) => p.stop === o.id)
                      .map((p) => (
                        <div className="row" key={p.id}>
                          {p.name}
                          {active && p.status === "Waiting" && (
                            <button
                              onClick={() =>
                                act({
                                  action: "ride",
                                  id: p.id,
                                  status: "Absent",
                                })
                              }
                            >
                              Absent
                            </button>
                          )}
                          {!active ||
                          p.status === "Absent" ||
                          p.status === "Arrived at school" ? (
                            p.status
                          ) : (
                            <button
                              className="action"
                              onClick={() =>
                                act({
                                  action: "ride",
                                  id: p.id,
                                  status:
                                    p.status === "Waiting"
                                      ? "Boarded"
                                      : "Arrived at school",
                                })
                              }
                            >
                              {p.status === "Waiting"
                                ? "Mark boarded"
                                : "Mark arrival"}
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                ),
            )
        )}
      </section>
    </>
  );
}
export function Family({ token, back }: { token: string; back?: () => void }) {
  const { state: s, error, act, busy } = useSession(token);
  return (
    <main className="dash portal mx-auto max-w-4xl p-4 md:p-8">
      <header className="flex items-center gap-3 mb-6">
        {back && (
          <button onClick={back}>
            <ArrowLeft />
          </button>
        )}
        <GraduationCap /> <b>EcoPath · {s?.role} portal</b>
      </header>
      <p>Synthetic school demo · {s?.date}</p>
      {error && <p role="alert">{error}</p>}
      {s && (
        <fieldset disabled={busy} className="grid gap-4 mt-4">
          {s.role === "driver" ? (
            <Driver s={s} act={act} token={token} />
          ) : (
            <>
              <section className="dispatchHero">
                <small>
                  {s.child.grade} ·{" "}
                  {s.child.present ? "Present" : "Not marked present"}
                </small>
                <h2>{s.child.name}</h2>
                {s.child.shared ? (
                  <b>
                    Shared ride confirmed · {s.stop.time} · {s.stop.name}
                  </b>
                ) : s.child.present ? (
                  <>
                    <b>
                      {s.published ? "Assigned" : "Provisional"} ·{" "}
                      {label(s.stop.bus)} · {s.driver}
                    </b>
                    <div>
                      {s.stop.name} · {s.stop.time} · {s.child.status}
                    </div>
                  </>
                ) : (
                  <span>No ride scheduled today</span>
                )}
              </section>
              {s.child.stopTime && (
                <b>Approved pickup preference · {s.child.stopTime}</b>
              )}
              {s.child.dropTime && (
                <b>Approved return preference · {s.child.dropTime}</b>
              )}
              {!s.child.shared && <Seats s={s} />}
              {s.child.request ? (
                <Decision
                  key={s.child.request.uid}
                  p={s.child}
                  s={s}
                  act={act}
                />
              ) : (
                <Profile s={s} act={act} />
              )}
              {s.role === "parent" && !offline && (
                <section className="panel p-5 grid gap-3">
                  <strong>Guardian carpool matching</strong>
                  <p>
                    Today’s demo · One match per vehicle, within 1.5 km and 10
                    minutes. Both households must confirm before bus seats are
                    released.
                  </p>
                  {!s.child.consent ? (
                    <form
                      className="grid gap-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        act({
                          action: "consent",
                          decision: "approve",
                          seats: Number(
                            new FormData(e.currentTarget).get("offer"),
                          ),
                        });
                      }}
                    >
                      <label>
                        Spare passenger seats
                        <select name="offer">
                          <option value="0">Looking for a ride</option>
                          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                            <option key={n} value={n}>
                              Offer {n} · private vehicle
                            </option>
                          ))}
                        </select>
                      </label>
                      <button className="action">Allow matching</button>
                    </form>
                  ) : (
                    <>
                      {s.child.pair ? (
                        <>
                          <p>
                            {s.child.pair.offering
                              ? "Your vehicle"
                              : "Other household’s vehicle"}{" "}
                            · {s.child.pair.metres} m between stops
                          </p>
                          {!s.child.pair.accepted ? (
                            <button
                              className="action"
                              onClick={() =>
                                act({
                                  action: "match",
                                  decision: "approve",
                                  request_id: s.child.pair!.uid,
                                })
                              }
                            >
                              Approve shared ride
                            </button>
                          ) : (
                            <b>
                              {s.child.shared
                                ? "Confirmed"
                                : "Waiting for second guardian"}
                            </b>
                          )}
                          <button
                            onClick={() =>
                              act({
                                action: "match",
                                decision: "reject",
                                request_id: s.child.pair!.uid,
                              })
                            }
                          >
                            Decline match
                          </button>
                        </>
                      ) : (
                        <p>Waiting for a compatible present rider.</p>
                      )}
                      <button
                        onClick={() =>
                          act({ action: "consent", decision: "reject" })
                        }
                      >
                        Withdraw consent
                      </button>
                    </>
                  )}
                </section>
              )}
              {s.child.present && !s.child.shared && (
                <Tracker gps={s.gps} bus={s.stop.bus} />
              )}
              <section className="panel p-5">
                <strong>Today’s activity</strong>
                {!s.child.events.length && <p>Waiting for attendance.</p>}
                {s.child.events.map((e, i) => (
                  <div className="row border-b border-gray-100" key={i}>
                    <span>{e.text}</span>
                    <p>{new Date(e.at).toLocaleTimeString()}</p>
                  </div>
                ))}
              </section>
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}

type Props = {
  data: Records;
  save: (next: Records) => string;
  manage: () => void;
  scope: string;
};
let offlineKey = "";
export async function demoPortal(role: Exclude<Role, "admin">) {
  const token = await openDemoRole(role);
  if (offline) offlineKey = "admin";
  return token;
}
export function Portals({ data, save, manage, scope }: Props) {
  const storage = "ecoroute.dispatch." + scope;
  const [key, K] = useState(() => {
    try {
      return offline ? offlineKey : sessionStorage.getItem(storage) || "";
    } catch {
      return "";
    }
  });
  const { state: s, act, error, warn, busy } = useSession(key);
  const [childId, select] = useState(0),
    [bus, B] = useState(0),
    [query, Q] = useState(""),
    [invite, I] = useState(""),
    [preview, V] = useState(""),
    [loading, W] = useState(false),
    [msg, M] = useState("");
  const [issued, issuedTo] = useState("");
  const [result, R] = useState<{
    plan: Plan;
    version: number;
    source: string;
  }>();
  function keep(k: string) {
    K(k);
    if (offline) offlineKey = k;
    try {
      sessionStorage.setItem(storage, k);
    } catch {}
  }
  async function begin() {
    W(true);
    try {
      const state = await start(data);
      keep(state.key!);
      select(state.pupils[0]?.id ?? 0);
      M("");
      R(undefined);
    } catch (e) {
      warn("Could not start the dispatch server. " + String(e));
    } finally {
      W(false);
    }
  }
  if (preview) return <Family token={preview} back={() => V("")} />;
  if (!s)
    return (
      <section className="panel p-6 grid gap-4">
        <strong>School admin · Daily dispatch</strong>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            [
              GraduationCap,
              "Student",
              "Submit name, class and pickup location",
            ],
            [Users, "Parent", "Track the assigned bus and child activity"],
            [BusFront, "Driver", "Receive routes and share GPS"],
          ].map(([Icon, title, text]: any) => (
            <div
              key={title}
              className="rounded-xl p-4 bg-emerald-50 grid gap-2"
            >
              <Icon />
              <b>{title} portal</b>
              <p>{text}</p>
            </div>
          ))}
        </div>
        <p>Start attendance to open or invite each portal.</p>
        <p>
          Use synthetic details only. Add students before starting. Today’s
          roster is a separate copy. Everyone starts unmarked and only present
          students are routed.
        </p>
        <button className="action" onClick={manage}>
          <Users />
          Enter student details
        </button>
        {error && <p role="alert">{error}</p>}
        {(!key || error) && (
          <button
            disabled={loading || !data.pupils.some((p) => !p.archived)}
            className="action"
            onClick={begin}
          >
            <ClipboardCheck />
            Start attendance
          </button>
        )}
        {key && !error && <p>Loading roster…</p>}
      </section>
    );
  const state = s;
  const people = s.pupils.filter((p) => p.present && !p.shared);
  const child = s.pupils.find((p) => p.id === childId) ?? s.pupils[0];
  const locked = s.trips.some((t) => t !== "Ready");
  const filtered = s.pupils.filter((p) =>
    (p.name + " " + p.grade).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const roster: Records = {
    ...data,
    stops: s.stops,
    pupils: people.map((p) => ({ ...p, archived: false })),
  };
  const scenario = inputs(roster);
  const valid = result?.version === s.version ? result : undefined;
  async function solve() {
    W(true);
    M("");
    R(undefined);
    try {
      if (people.some((p) => !roads.ids.includes(p.stop)))
        throw Error(
          "A present student uses an unmapped stop. Select a mapped stop before starting the session.",
        );
      let plan: Plan,
        source = "OR-Tools";
      if (offline) {
        const cached =
          JSON.stringify({ ...replay.scenario, ...scenario }) ===
          JSON.stringify(replay.scenario);
        source = cached ? "Cached OR-Tools" : "Offline insertion";
        plan = cached
          ? replay.plan
          : local(
              scenario,
              orders(roster, scenario).map((p) => schedule(p, scenario)),
            );
      } else {
        const res = await fetch("/api/v1/optimize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(scenario),
        });
        if (!res.ok) throw Error((await res.json()).detail);
        plan = await res.json();
      }
      const problem = check(plan, scenario);
      if (problem) throw Error(problem);
      R({ plan, source, version: state.version });
    } catch (e) {
      M(String(e));
    } finally {
      W(false);
    }
  }
  async function publish() {
    if (!valid) return;
    const stops = structuredClone(state.stops);
    valid.plan.forEach((r, bus) =>
      r.slice(1, -1).forEach(([n, t]) => {
        const stop = stops.find((s) => s.id === roads.ids[n])!;
        stop.bus = bus;
        stop.time = clock(t);
      }),
    );
    if (
      await act({
        action: "publish",
        plan: valid.plan,
        stops,
        version: state.version,
      })
    ) {
      M("Published to bus, student and parent portals.");
      R(undefined);
    }
  }
  async function issue(role: Role) {
    const res = await act({
      action: "invite",
      role,
      id: role === "driver" ? bus : child.id,
    });
    if (res?.token) {
      I(res.token);
      issuedTo(role + " · " + (role === "driver" ? label(bus) : child.name));
      M("");
    }
  }
  function mark(ids: number[], present: boolean) {
    M("");
    act({ action: "mark", ids, present, version: state.version });
  }
  async function accept(p: Child) {
    const next = structuredClone(data),
      record = next.pupils.find((o) => o.id === p.id);
    if (!record || !p.request) return;
    const r = p.request;
    Object.assign(record, {
      name: r.name,
      grade: r.grade,
      stop: r.target === "pickup" ? r.stop : record.stop,
    });
    const problem = validate(next);
    if (problem) return M(problem);
    if (
      await act({
        action: "review",
        id: p.id,
        decision: "approve",
        checked: true,
        request_id: r.uid,
      })
    ) {
      M(
        save(next) ||
          "Approved for today. Re-optimize pickups and publish before departure. Return changes apply to daily records only.",
      );
    }
  }
  const link = location.href.split("#")[0] + "#portal/" + invite;
  return (
    <fieldset className="portal grid gap-4" disabled={busy || loading}>
      <section className="dispatchHero">
        <small>
          Daily dispatch · {people.length} by bus · {s.date} ·{" "}
          {offline ? "Offline rehearsal" : "Private demo"}
        </small>
        <h2>
          {s.pupils.filter((p) => p.present).length} / {s.pupils.length} present
        </h2>
        <span>
          {locked
            ? "Dispatch locked · Trip started"
            : s.published
              ? "Route published"
              : "Attendance open · Route pending"}
        </span>
      </section>
      <div className="flex gap-3 flex-wrap">
        <button className="action" onClick={manage}>
          Manage students
        </button>
        <button
          className="action"
          disabled={locked || !people.length}
          onClick={solve}
        >
          <Route />
          {loading ? "Planning…" : "Optimize for present students"}
        </button>
        <button
          onClick={async () => {
            if (
              confirm(
                "End this session, erase its activity and revoke all invitations?",
              ) &&
              (await act({ action: "close" }))
            ) {
              keep("");
              I("");
              M("");
            }
          }}
        >
          End session
        </button>
      </div>
      <p>
        Changes to permanent records apply next session. Changing attendance
        invalidates the published route.{" "}
        {offline
          ? "Keep this tab open."
          : "Invitations expire at midnight India time or when this server restarts."}
      </p>
      {(error || msg) && <b role="status">{error || msg}</b>}
      {valid && (
        <section className="panel p-5 grid gap-3">
          <strong>
            {valid.source} · {summary(valid.plan, roster).km.toFixed(1)} km ·{" "}
            {people.length} riders
          </strong>
          {valid.plan.map(
            (r, b) =>
              r.length > 2 && (
                <div key={b}>
                  <b>{label(b)}</b>
                  <p>
                    {r
                      .slice(1, -1)
                      .map(
                        ([n, t]) =>
                          clock(t) +
                          " " +
                          s.stops.find((o) => o.id === roads.ids[n])?.name,
                      )
                      .join(" → ")}{" "}
                    → School {clock(r.at(-1)![1])}
                  </p>
                </div>
              ),
          )}
          <button className="action" onClick={publish} disabled={locked}>
            Publish today’s route
          </button>
        </section>
      )}
      {s.pupils
        .filter((p) => p.request)
        .map((p) => (
          <Decision
            key={p.request!.uid}
            p={p}
            s={s}
            act={act}
            accept={() => accept(p)}
          />
        ))}
      {s.audit.length > 0 && (
        <details className="panel p-4">
          <summary>Decision and incident log</summary>
          {s.audit.map((e, i) => (
            <p key={i}>
              {new Date(e.at).toLocaleTimeString()} · {e.child} {e.text}
            </p>
          ))}
        </details>
      )}
      <div className="grid xl:grid-cols-2 gap-4 items-start">
        <section className="panel p-5 grid gap-3">
          <strong>Attendance</strong>
          <input
            placeholder="Find student or class"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          <div className="flex gap-4">
            <button
              disabled={locked}
              onClick={() =>
                mark(
                  filtered.map((p) => p.id),
                  true,
                )
              }
            >
              Mark visible present
            </button>
            <button
              disabled={locked}
              onClick={() =>
                mark(
                  filtered.map((p) => p.id),
                  false,
                )
              }
            >
              Clear visible
            </button>
          </div>
          <div className="overflow-auto max-h-[475px]">
            {filtered.map((p) => (
              <label
                key={p.id}
                className="row cursor-pointer hover:bg-emerald-50 border-t border-gray-100"
              >
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={p.present}
                  onChange={(e) => mark([p.id], e.target.checked)}
                />
                {p.name} · {p.grade}
                <p>
                  {p.shared
                    ? "Shared ride"
                    : p.present
                      ? label(s.stops.find((x) => x.id === p.stop)!.bus)
                      : "—"}
                </p>
              </label>
            ))}
          </div>
        </section>
        <div className="grid gap-4 min-w-0">
          <section className="panel p-5 grid gap-3">
            <strong>Portal invitations</strong>
            <label>
              Student
              <select
                value={child.id}
                onChange={(e) => {
                  select(+e.target.value);
                  I("");
                }}
              >
                {s.pupils.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.grade}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2 flex-wrap">
              <button className="action" onClick={() => issue("student")}>
                Student portal
              </button>
              <button className="action" onClick={() => issue("parent")}>
                Parent portal
              </button>
            </div>
            <label>
              Bus device
              <select
                value={bus}
                onChange={(e) => {
                  B(+e.target.value);
                  I("");
                }}
              >
                {data.buses.map((b, i) => (
                  <option key={i} value={i}>
                    {b.id}
                  </option>
                ))}
              </select>
            </label>
            <button className="action" onClick={() => issue("driver")}>
              Driver portal
            </button>
            <p>
              {offline
                ? "Offline preview only."
                : "Each new invitation replaces the previous one for that role and person. Share privately with the intended recipient only."}
            </p>
            {invite && (
              <div className="flex gap-4 flex-wrap">
                <b className="w-full capitalize">{issued}</b>
                <button onClick={() => V(invite)}>Preview portal ↗</button>
                {!offline && (
                  <>
                    <a target="_blank" rel="noopener noreferrer" href={link}>
                      Open in new tab
                    </a>
                    <button
                      className="flex gap-1"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(link);
                          M("Private link copied.");
                        } catch {
                          prompt("Copy link", link);
                        }
                      }}
                    >
                      <Copy size={16} />
                      Copy link
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
          <Tracker gps={s.gps} bus={bus} />
        </div>
      </div>
    </fieldset>
  );
}
