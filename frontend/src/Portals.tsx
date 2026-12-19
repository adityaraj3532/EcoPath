import { planningHeaders } from "./dispatch";
import { ThemeButton } from "./Theme";
import { absentOn, openDemoRole } from "./dispatch";
import { Decision, Seats } from "./Changes";
import { validate } from "./records";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { BusMap, BusCard, StopTable, Chip, busLabel } from "./Live";
import { reg } from "./records";
import { startDrive, stopDrive, driving, subscribe } from "./sim";
import {
  BusFront,
  MapPin,
  Users,
  GraduationCap,
  ClipboardCheck,
  Route,
  ArrowLeft,
  Copy,
  Leaf,
  Clock,
  ChevronRight,
  ShieldCheck,
  CheckCircle2,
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
  type BusStatus,
  type BusInfo,
  WINDOW,
} from "./dispatch";
import {
  inputs,
  check,
  clock,
  orders,
  schedule,
  minute,
  leanWithin,
  used,
  perBus,
  distance,
  roads,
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
    let alive = true,
      reading = false;
    async function read() {
      if (reading) return;
      reading = true;
      const n = generation.current;
      try {
        const fresh = await dispatch(key);
        if (alive && n === generation.current) {
          set(fresh);
          warn("");
        }
      } catch (e) {
        if (alive && n === generation.current) {
          warn(String(e));
          set(undefined);
        }
      } finally {
        reading = false;
      }
    }
    read();
    const id = setInterval(read, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [key]);
  async function act(body: Action, failure?: (message: string) => void) {
    generation.current++;
    wait(true);
    warn("");
    try {
      const next = await dispatch(key, body);
      // "close" answers with an empty object: keep the last view until the key resets.
      if (!next.token && next.role) set(next);
      return next;
    } catch (e) {
      if (failure) failure(String(e));
      else warn(String(e));
    } finally {
      generation.current++;
      wait(false);
    }
  }
  return { state, error, busy, act, warn };
}
type Act = ReturnType<typeof useSession>["act"];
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
              (lng - coords.longitude) * 105,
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
                " · " + o.time + " · " + Math.max(0, o.available - 1) + " seats available after reserve"}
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
function Driver({ s, act, token }: { s: State; act: Act; token: string }) {
  const active = s.metrics.trip === "Active";
  const navigate = useContext(NavigateCtx);
  const waiting = s.pupils.filter(p => p.status === "Waiting").length;
  const onboard = s.pupils.filter(p => p.status === "Boarded").length;
  const [issue, showIssue] = useState("");
  const [minutes, setMinutes] = useState("5");
  const [, redraw] = useState(0);
  useEffect(() => subscribe(() => redraw((n) => n + 1)), []);
  const simulating = driving(token);
  const [sharing, toggle] = useState(false),
    [msg, M] = useState("");
  useEffect(() => {
    if (!sharing || s.metrics.trip !== "Active") return;
    M("Waiting for an accurate GPS signal…");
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
            Date.now() - timestamp > 10000
          )
            return;
          last = Date.now();
          try {
            await dispatch(token, {
              action: "gps",
              accuracy: coords.accuracy,
              lat: coords.latitude,
              lng: coords.longitude,
            });
            if (active)
              M(
                coords.accuracy > 30
                  ? "Weak GPS · automatic marking paused"
                  : "GPS active · " + new Date().toLocaleTimeString(),
              );
            else await dispatch(token, { action: "stop" });
          } catch (e) {
            if (active) M("GPS update failed. Retrying… " + String(e));
          }
        },
        (error) => {
          if (!active) return;
          if (error.code === 1) {
            M("Location blocked. Allow location in your browser and tap Share bus GPS.");
            toggle(false);
          } else M("Waiting for GPS. Retrying automatically…");
        },
        { enableHighAccuracy: true, timeout: 9500, maximumAge: 0 },
      );
    refresh();
    const interval = setInterval(refresh, 5000);
    return () => {
      active = false;
      clearInterval(interval);
      dispatch(token, { action: "stop" }).catch(() => {});
    };
  }, [sharing, token, active]);
  return (
    <>
      <Page id="p-top">
        <Notice note={s.notice} />
        <div className="stats" id="p-top">
          <Stat
            lit
            icon={BusFront}
            label="Assigned bus"
            value={s.bus.number}
            note={s.bus.driver + (s.bus.phone ? " · " + s.bus.phone : "")}
            trend={s.bus.trip === "Active" ? "On route" : s.bus.status}
          />
          <Stat
            icon={MapPin}
            label="Scheduled stops"
            value={String(s.route.length).padStart(2, "0")}
            note={s.published ? "Published route" : "Provisional route"}
          />
          <Stat
            icon={CheckCircle2}
            label="Completed stops"
            value={String(s.bus.done).padStart(2, "0")}
            note={s.bus.riders + " students · " + s.bus.onboard + " on board"}
          />
        </div>
      </Page>
      <Page id="p-stops">
        <section className="panel p-5 grid gap-4">
          <div className="flex justify-between gap-3 flex-wrap items-start">
            <div>
              <strong>Driver route schedule</strong>
              <p>
                {active
                  ? "Stops complete automatically after two accurate GPS readings within 50 m. Confirm boarding separately."
                  : s.metrics.trip === "Completed"
                    ? "Trip completed."
                    : "Start trip requests GPS access. Keep this page open on the bus. Stops complete automatically."}
              </p>
            </div>
            {s.metrics.trip === "Ready" && !offline && (
              <small>Starting shares the bus location with dispatch and assigned families.</small>
            )}
            {s.metrics.trip === "Ready" && (
              <button
                className="action"
                disabled={!s.published || !s.pupils.length}
                onClick={async () => {
                  if (await act({ action: "begin" })) toggle(true);
                }}
              >
                Start trip
              </button>
            )}
            {active && (
              <div className="grid gap-2">
                <Chip
                  text={
                    simulating
                      ? "Demo drive"
                      : sharing
                        ? "GPS enabled"
                        : "On route"
                  }
                />
                {!simulating && (
                  <button className="action" onClick={() => { toggle(!sharing); M(""); }}>
                    {sharing ? "Stop sharing" : "Share bus GPS"}
                  </button>
                )}
                <small>
                  {offline
                    ? "Device location stays in this tab."
                    : "Location visible to dispatch and assigned families."}
                </small>
                {msg && <small role="status">{msg}</small>}
              </div>
            )}
          </div>
          <div className="stoplist" id="p-stops">
            {s.route.map((o, i) => (
              <div key={o.id} className={o.done ? "done" : ""}>
                <span className="num">{i + 1}</span>
                <div className="grow">
                  <b>{o.name}</b>
                  <span>
                    {o.time}
                    {s.metrics.delay > 0 &&
                      " · +" + s.metrics.delay + " min"} · {o.boarded} boarded ·{" "}
                    {o.waiting} waiting
                  </span>
                </div>
                <small className="stopProgress">
                  {o.done ? "Completed ✓" : !active ? "Scheduled"
                    : i !== s.route.findIndex(stop => !stop.done) ? "Upcoming"
                    : simulating ? "Next · Demo" : sharing ? "Next · GPS" : "GPS paused"}
                </small>
              </div>
            ))}
            {!s.route.length && <p>No stops on this route yet.</p>}
          </div>
        </section>
      </Page>
      <Page id="p-map">
        <div id="p-map">
          <BusMap bus={s.bus} route={s.route} gps={s.gps} />
        </div>
        <section className="panel p-5 grid gap-3">
          <strong>{label(s.id)} · Bus device</strong>
          <p>
            Share only from the bus, while parked.{" "}
            {offline
              ? "Location stays in this tab."
              : "School dispatch and assigned families can see the latest fix."}{" "}
            Keep this page open. Fixes expire after 60 seconds.
          </p>
          <button
            disabled={!active || simulating}
            className="action"
            onClick={() => { toggle(!sharing); M(""); }}
          >
            {sharing ? "Stop sharing" : "Share bus GPS"}
          </button>
          {!s.schoolMode && <button
            disabled={!active || sharing}
            onClick={() => {
              if (simulating) {
                stopDrive(token);
                act({ action: "stop" });
                M("Demo drive stopped.");
              } else {
                startDrive(token, s.route, (t) => M(t));
              }
            }}
          >
            {simulating
              ? "Stop demo drive"
              : "Demo drive · simulate live GPS along this route"}
          </button>}
          <p>{msg}</p>
        </section>
      </Page>
      <Page id="p-top">
        <Seats s={s} />
        <section className="panel p-5 grid gap-4">
          {active && (
            <>
              <form
                className="grid gap-2"
                onSubmit={async e => {
                  e.preventDefault();
                  showIssue("");
                  const f = new FormData(e.currentTarget);
                  await act({
                    action: "report",
                    note: String(f.get("event")),
                    delay: Number(f.get("minutes")),
                  }, showIssue);
                }}
              >
                <strong>Trip update</strong>
                <p>Posts an alert in the assigned student and parent portals.</p>
                <select name="event" aria-label="Trip update" onChange={e => {
                  if (e.target.value === "Service resumed") setMinutes("0");
                }}>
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
                    value={minutes}
                    onChange={e => setMinutes(e.target.value)}
                  />
                </label>
                <button className="action" type="submit">Notify families</button>
                {s.metrics.incident && <Notice note={{
                  ...s.metrics.incident,
                  text: "Posted to family portals · " + s.metrics.incident.text,
                }} />}
              </form>
              {issue && <p role="alert">{issue}</p>}
              {waiting + onboard > 0 && (
                <div className="grid gap-2">
                  <b>{waiting} waiting · {onboard} on board</b>
                  <p>Before ending the trip, mark each student absent or confirm boarding and arrival at school.</p>
                  <button className="underline" onClick={() => navigate("p-list")}>Review passengers</button>
                </div>
              )}
              <button
                className="action disabled:opacity-50"
                disabled={waiting + onboard > 0}
                onClick={async () => {
                  showIssue("");
                  if (await act({ action: "end" }, showIssue)) {
                    stopDrive(token);
                    toggle(false);
                  }
                }}
              >
                End trip
              </button>
            </>
          )}
          {s.metrics.trip === "Completed" && <strong role="status">Trip completed · GPS stopped</strong>}
        </section>
      </Page>
      <Page id="p-list">
        <section className="panel p-5" id="p-list">
          <strong>Passenger list · {s.pupils.length}</strong>
          {active && <button className="block underline" onClick={() => navigate("p-top")}>
            {waiting + onboard ? "Back to overview" : "All passengers accounted for · Return to end trip"}
          </button>}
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
                            <span>
                              {p.name} <small>({reg(p.id)})</small>
                            </span>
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
      </Page>
    </>
  );
}
function progress(s: State) {
  if (!s.published) return "Awaiting admin review";
  const mine = s.route.findIndex((o) => o.id === s.stop.id);
  if (s.bus.trip === "Completed") return "Trip completed";
  if (s.bus.trip !== "Active")
    return s.bus.status === "Scheduled later" && s.bus.departs
      ? "Bus leaves school at " + s.bus.departs
      : "Bus has not started yet · pickup at " + s.stop.time;
  if (mine < 0) return "Your stop is not on today’s route";
  if (s.route[mine].done) return "Bus has passed your stop";
  const ahead = s.route.slice(0, mine).filter((o) => !o.done).length;
  return ahead
    ? "Bus is " + ahead + " stop" + (ahead > 1 ? "s" : "") + " away from you"
    : "Your stop is next · get ready";
}
function Stat({
  icon: Icon,
  label: name,
  value,
  note,
  trend,
  lit,
}: {
  icon: typeof BusFront;
  label: string;
  value: string;
  note: string;
  trend?: string;
  lit?: boolean;
}) {
  return (
    <div className={"stat" + (lit ? " lit" : "")}>
      <div className="top">
        <span className="tile">
          <Icon size={18} />
        </span>
        {trend && <span className="trend">{trend}</span>}
      </div>
      <span className="label">{name}</span>
      <b className="value">{value}</b>
      <span className="note">{note}</span>
    </div>
  );
}
function rideStatus(c: Child) {
  if (!c.present) return "Not present";
  if (c.status === "Absent")
    return c.cancelled !== undefined ? "Reported absent" : "Absent";
  return c.status === "Waiting" ? "Assigned" : c.status;
}
function Transport({ s, act }: { s: State; act: Act }) {
  const c = s.child;
  const [chosen, choose] = useState("");
  const date = chosen >= s.nextDate ? chosen : s.nextDate;
  const closed = date <= s.date;
  const absent = absentOn(c, date, s.date);
  const future = Object.keys(c.leaves ?? {}).sort();
  const parent = s.role === "parent";

  return (
    <section className="panel p-5 grid gap-4" id="p-child">
      <div>
        <strong>{parent ? "Your child’s transport" : "Your transport"}</strong>
        <p>
          {s.published
            ? "Published route · " + s.date
            : "Provisional assignment"}
        </p>
      </div>
      <div className="childrow">
        <span className="tile">
          <Users size={18} />
        </span>
        <div className="grow">
          <b>{c.name}</b>
          <span>
            Class {c.grade} · {label(s.stop.bus)} · {reg(c.id)}
          </span>
        </div>
        <Chip text={rideStatus(c)} />
      </div>
      {parent && (
        <div className="grid gap-2">
          <b>Plan leave · {date === s.nextDate ? "Tomorrow" : date}</b>
          <label>Pickup date
            <input type="date" min={s.nextDate} value={date}
              onChange={e => choose(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => choose("")}>Tomorrow</button>
            {future.length > 0 && <b>Upcoming leave</b>}
            {future.map(day => <button key={day} className="underline" type="button"
              onClick={() => choose(day)}>{day}</button>)}
          </div>
          {offline && (
            <small>
              Local demo only. Keep this tab open through the cutoff.
            </small>
          )}
          <p role="status">
            {absent
              ? "Absence recorded. No pickup for this date."
              : "Ride included by default. No confirmation needed."}
          </p>
          <p>
            {closed
              ? "Changes closed at 10 PM IST. Contact the college for late changes."
              : "Report an absence before 10 PM IST. Bus numbers and times update automatically after the cutoff."}
          </p>
          {!closed && (
            <div className="confirm">
              <button
                onClick={() =>
                  act({
                    action: "cancel",
                    pickup_date: date,
                    status: absent ? "Waiting" : "Absent",
                  })
                }
              >
                {absent ? "Undo absence" : date === s.nextDate ? "Mark absent tomorrow" : "Mark absent · " + date}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
/** The portal page picked in the sidebar; each section shows on its own page. */
const NavigateCtx = createContext<(id: string) => void>(() => {});
const PageCtx = createContext("");
function Page({ id, children }: { id: string; children: React.ReactNode }) {
  return useContext(PageCtx) === id ? <>{children}</> : null;
}
function Shell({
  role,
  title,
  back,
  onRole,
  links,
  children,
}: {
  role: string;
  title: string;
  back?: () => void;
  onRole?: (role: Role) => void;
  links: [string, string][];
  children: React.ReactNode;
}) {
  // Stay on the same page after a refresh.
  const memo = "ecopath.page." + role;
  // Read storage on every render: the role can settle after the first one.
  const [, go] = useState("");
  const chosen = sessionStorage.getItem(memo) ?? "";
  // The menu can arrive after the first render: fall back until it does.
  const at = links.some((l) => l[1] === chosen) ? chosen : links[0]?.[1];
  const setAt = (next: string) => {
    sessionStorage.setItem(memo, next);
    go(next);
  };
  return (
    <div className="dash portal shell">
      <aside className="side">
        <div className="brandmark">
          <span>
            <Leaf size={20} />
          </span>
          <div>
            <b>
              Eco<em>Path</em>
            </b>
            <i>Smart mobility</i>
          </div>
        </div>
        <div className="navlabel">Portal</div>
        {links.map(([name, id]) => (
          <button
            key={id}
            className={at === id ? "active" : ""}
            onClick={() => {
              setAt(id);
              window.scrollTo({ top: 0 });
            }}
          >
            {name}
            {at === id && <ChevronRight className="chev" size={16} />}
          </button>
        ))}
        {back && (
          <>
            <div className="navlabel">Account</div>
            <button onClick={back}>
              <ArrowLeft size={16} />
              Change account
            </button>
          </>
        )}
        <div className="status">
          <b>
            <ShieldCheck size={15} />
            System status
          </b>
          Portal is connected.
          <span>All systems operational</span>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="topbar">
          <div className="crumb">
            <span>B. K. Birla College / {title}</span>
            <b>{links.find((l) => l[1] === at)?.[0] ?? "Overview"}</b>
          </div>
          <div className="tools">
            <span className="envpill">
              {onRole ? "Demo environment" : "Private portal"}
            </span>
            {onRole && (
              <select
                className="rolepick"
                aria-label="Switch portal"
                value={role}
                onChange={(e) => onRole(e.target.value as Role)}
              >
                <option value="admin">Admin</option>
                <option value="student">Student</option>
                <option value="parent">Parent</option>
                <option value="driver">Driver</option>
              </select>
            )}
            <ThemeButton />
            <span className="avatar">{role.charAt(0).toUpperCase()}</span>
          </div>
        </header>
        <div className="content">
          <NavigateCtx.Provider value={id => {setAt(id); window.scrollTo({top: 0});}}>
            <PageCtx.Provider value={at}>{children}</PageCtx.Provider>
          </NavigateCtx.Provider>
          <footer className="footer">
            <span>© 2026 EcoPath · Smart School Mobility</span>
            <span>
              <ShieldCheck size={14} />
              Private transport portal
            </span>
          </footer>
        </div>
      </div>
    </div>
  );
}
export function Family({
  token,
  back,
  onRole,
}: {
  token: string;
  back?: () => void;
  onRole?: (role: Role) => void;
}) {
  const { state: s, error, act, busy } = useSession(token);
  const role = s?.role ?? "parent";
  const driver = role === "driver";
  const riding = s?.child?.present && s.child.status !== "Absent";
  const links: [string, string][] = driver
    ? [
        ["Overview", "p-top"],
        ["Route schedule", "p-stops"],
        ["Live map", "p-map"],
        ["Passengers", "p-list"],
      ]
    : [
        ["Overview", "p-top"],
        [role === "parent" ? "My child" : "My transport", "p-child"],
        ["Stop timings", "p-times"],
        ["Live map", "p-map"],
        ["Activity", "p-log"],
      ];
  const name = role.charAt(0).toUpperCase() + role.slice(1);
  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return (
    <Shell
      role={role}
      title={name + " portal"}
      back={back}
      onRole={onRole}
      links={links}
    >
      <div className="welcome mb-5">
        <div>
          <span className="eyebrow">Smart school transportation</span>
          <h2>Welcome, {name}.</h2>
          <p>
            {driver
              ? "Your assigned route and daily transport details."
              : role === "parent"
                ? "Check your child’s school transport information."
                : "Your bus, pickup time and live bus location."}
          </p>
        </div>
        <span className="today">
          <Clock size={14} />
          Pickup schedule · {s?.date ?? today}
        </span>
      </div>
      {error && <p role="alert">{error}</p>}
      {s && (
        <fieldset disabled={busy} className="grid gap-4">
          {driver ? (
            <Driver s={s} act={act} token={token} />
          ) : (
            <>
              <Notice note={s.metrics.incident} />
              <Page id="p-top">
                <Notice
                  note={s.child.events.find((e) =>
                    e.text.startsWith("New schedule from school"),
                  )}
                />
                <div className="stats" id="p-top">
                  <Stat
                    icon={BusFront}
                    label="Assigned bus"
                    value={
                      !riding
                        ? "No ride"
                        : s.published
                          ? s.bus.number
                          : "Pending"
                    }
                    note={
                      riding
                        ? s.bus.driver +
                          (s.bus.phone ? " · " + s.bus.phone : "")
                        : "Absent for this pickup"
                    }
                    trend={
                      riding
                        ? s.bus.trip === "Active"
                          ? "On route"
                          : s.bus.status
                        : undefined
                    }
                  />
                  <Stat
                    icon={Clock}
                    label="Pickup time"
                    value={riding && s.published ? s.stop.time : "—"}
                    note={
                      !riding
                        ? "No pickup scheduled"
                        : s.metrics.delay
                          ? "Running " + s.metrics.delay + " min late"
                          : "Published schedule"
                    }
                  />
                  <Stat
                    icon={MapPin}
                    label="Pickup point"
                    value={s.stop.name.split(" · ")[0]}
                    note={s.stop.name + ", Kalyan, Maharashtra"}
                  />
                </div>
                {riding && <BusCard bus={s.bus} />}
                <section className="panel p-5 grid gap-1">
                  <strong>Pickup · {s.date}</strong>
                  <b className="text-emerald-700">
                    {riding ? progress(s) : "No ride scheduled"}
                  </b>
                </section>
              </Page>
              <Page id="p-child">
                <Transport s={s} act={act} />
                {s.child.stopTime && (
                  <b>Approved pickup preference · {s.child.stopTime}</b>
                )}
                {s.child.dropTime && (
                  <b>Approved return preference · {s.child.dropTime}</b>
                )}
                <Seats s={s} />
                {s.child.last_review && (
                  <section className="panel p-5" role="status">
                    <strong>Last decision · {s.child.last_review.date}</strong>
                    <p>{s.child.last_review.text}</p>
                  </section>
                )}
                {s.child.request ? (
                  <Decision
                    key={s.child.request.uid}
                    p={s.child}
                    s={s}
                  />
                ) : (
                  // Only parents ask for a new pickup or drop-off.
                  role === "parent" && <Profile s={s} act={act} />
                )}
              </Page>
              {!riding && (
                <>
                  <Page id="p-times">
                    <p className="panel p-5">No ride scheduled.</p>
                  </Page>
                  <Page id="p-map">
                    <p className="panel p-5">No ride scheduled.</p>
                  </Page>
                </>
              )}
              {riding && (
                <>
                  <Page id="p-times">
                    <section className="panel p-5 grid gap-3" id="p-times">
                      <strong>{s.bus.number} stop timings</strong>
                      <b className="text-emerald-700">
                        {riding ? progress(s) : "No ride scheduled"}
                      </b>
                      <StopTable
                        route={s.route}
                        delay={s.metrics.delay}
                        highlight={s.stop.id}
                      />
                    </section>
                  </Page>
                  <Page id="p-map">
                    <div id="p-map">
                      <BusMap
                        bus={s.bus}
                        route={s.route}
                        gps={s.gps}
                        highlight={s.stop.id}
                      />
                    </div>
                  </Page>
                </>
              )}
              <Page id="p-log">
                <section className="panel p-5" id="p-log">
                  <strong>Activity</strong>
                  {!s.child.events.length && <p>Waiting for attendance.</p>}
                  {s.child.events.map((e, i) => (
                    <div className="row border-b border-gray-100" key={i}>
                      <span>{e.text}</span>
                      <p>{new Date(e.at).toLocaleTimeString()}</p>
                    </div>
                  ))}
                </section>
              </Page>
            </>
          )}
        </fieldset>
      )}
    </Shell>
  );
}
function Savings({
  plan,
  baseline,
  roster,
}: {
  plan: Plan;
  baseline: Plan;
  roster: Records;
}) {
  const now = summary(baseline, roster),
    next = summary(plan, roster);
  const seats = (p: Plan) =>
    p.reduce((n, r, i) => n + (r.length > 2 ? roster.buses[i].seats : 0), 0);
  const riders = roster.pupils.length;
  return (
    <div className="facts">
      <div>
        <small>Buses needed</small>
        <b>
          {used(plan)} of {roster.buses.filter((b) => b.active).length}
        </b>
        <span>Current assignment {used(baseline)}</span>
      </div>
      <div>
        <small>Seat use</small>
        <b>{((100 * riders) / (seats(plan) || 1)).toFixed(0)}%</b>
        <span>Was {((100 * riders) / (seats(baseline) || 1)).toFixed(0)}%</span>
      </div>
      <div>
        <small>Distance</small>
        <b>{next.km.toFixed(1)} km</b>
        <span>Was {now.km.toFixed(1)} km</span>
      </div>
      <div>
        <small>CO₂ estimate</small>
        <b>{next.co2.toFixed(1)} kg</b>
        <span>
          {now.co2 >= next.co2
            ? (now.co2 - next.co2).toFixed(1) + " kg less"
            : (next.co2 - now.co2).toFixed(1) + " kg more"}{" "}
          than current
        </span>
      </div>
    </div>
  );
}
function BusRow({
  b,
  act,
  chosen,
  choose,
}: {
  b: BusInfo;
  act: Act;
  chosen: boolean;
  choose: () => void;
}) {
  const fixed = ["On route", "Scheduled", "Scheduled later"].includes(b.status);
  const [status, set] = useState<BusStatus>(
    fixed ? (b.status as BusStatus) : "Scheduled",
  );
  const [time, T] = useState(b.departs);
  const off = !b.seats || b.trip === "Completed";
  return (
    <tr className={chosen ? "mine" : ""} onClick={choose}>
      <td>
        <b>{b.number}</b>
      </td>
      <td>{b.driver}</td>
      <td>{b.phone ? <a href={"tel:" + b.phone}>{b.phone}</a> : "—"}</td>
      <td>
        <Chip text={b.trip === "Active" ? "On route" : b.status} />
        {b.departs && <small> · {b.departs}</small>}
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <div className="flex gap-2 items-center">
          <select
            disabled={off}
            value={status}
            onChange={(e) => set(e.target.value as BusStatus)}
          >
            <option>Scheduled</option>
            <option>On route</option>
            <option>Scheduled later</option>
          </select>
          {status === "Scheduled later" && (
            <input
              type="time"
              aria-label="Departure time"
              disabled={off}
              value={time}
              onChange={(e) => T(e.target.value)}
            />
          )}
          <button
            disabled={off}
            onClick={() =>
              act({
                action: "busstatus",
                id: b.id,
                bus_status: status,
                departs:
                  status === "Scheduled later" && time ? time : undefined,
              })
            }
          >
            Save
          </button>
        </div>
      </td>
      <td>
        {b.done} / {b.stops}
      </td>
      <td>
        {b.onboard} boarded · {b.riders} riding
      </td>
    </tr>
  );
}
function Boarding({ s, bus, query }: { s: State; bus: number; query: string }) {
  const q = query.trim().toLowerCase();
  const rows = s.pupils
    .map((p) => ({ p, stop: s.stops.find((o) => o.id === p.stop)! }))
    .filter(
      ({ p, stop }) =>
        (bus < 0 || stop.bus === bus) &&
        (p.name + " " + reg(p.id) + " " + p.grade).toLowerCase().includes(q),
    );
  const status = (p: Child) =>
    !p.present
      ? "Not present"
      : p.status === "Absent" && p.cancelled !== undefined
        ? "Reported absent"
        : p.status === "Waiting"
          ? "Waiting at stop"
          : p.status;
  const count = (t: string) => rows.filter(({ p }) => status(p) === t).length;
  return (
    <>
      <p>
        {rows.length} students · {count("Boarded")} boarded ·{" "}
        {count("Waiting at stop")} waiting on route ·{" "}
        {count("Arrived at school")} arrived ·{" "}
        {count("Absent") + count("Reported absent")} absent
      </p>
      <div className="overflow-auto max-h-[480px]">
        <table className="data">
          <thead>
            <tr>
              <th>Student (registration no.)</th>
              <th>Class</th>
              <th>Bus</th>
              <th>Stop</th>
              <th>Pickup</th>
              <th>Boarding status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, stop }) => (
              <tr key={p.id}>
                <td>
                  <b>{p.name}</b> <small>({reg(p.id)})</small>
                </td>
                <td>{p.grade}</td>
                <td>
                  {label(stop.bus)} · {s.fleet[stop.bus].driver}
                </td>
                <td>{stop.name}</td>
                <td>{stop.time}</td>
                <td>
                  <Chip text={status(p)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
type Props = {
  studentsOnly?: boolean;
  records?: (session: ReturnType<typeof useSession> & { viewDate?: string; showDate: (date: string) => void }) => React.ReactNode;
  data: Records;
  save: (next: Records) => string;
  manage: () => void;
  scope: string;
};
let offlineKey = "";
/** The admin's live dispatch session for this browser, if one is open. */
/** The latest schedule change the school applied, shown atop a portal. */
function Notice({ note }: { note?: { at: number; text: string } | null }) {
  if (!note) return null;
  const [head, ...rest] = note.text.split(" · ");
  return (
    <p className="notice" role="status">
      <b>{head}</b>
      {rest.length > 0 && <span>{rest.join(" · ")}</span>}
      <time>
        {new Date(note.at).toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        })}
      </time>
    </p>
  );
}
/** The admin key of today's live session, or "" when none is running. */
export function liveKey(scope = "demo") {
  if (offline) return offlineKey;
  try {
    const store = scope === "demo" ? localStorage : sessionStorage;
    return store.getItem("ecopath.kalyan.dispatch.v3." + scope) || "";
  } catch {
    return "";
  }
}
export async function startDemoDispatch(data: Records) {
  const existing = liveKey();
  if (existing) return dispatch(existing);
  const state = await start(data);
  if (offline) offlineKey = "admin";
  else localStorage.setItem("ecopath.kalyan.dispatch.v3.demo", state.key!);
  return state;
}
export function useLive(scope = "demo") {
  return useSession(liveKey(scope)).state;
}
export async function demoPortal(role: Exclude<Role, "admin">) {
  const token = await openDemoRole(role);
  if (offline) offlineKey = "admin";
  return token;
}
export function Portals({ data, save, manage, scope, studentsOnly, records }: Props) {
  const storage = "ecopath.kalyan.dispatch.v3." + scope;
  const store = scope === "demo" ? localStorage : sessionStorage;
  const [key, K] = useState(() => {
    try {
      return offline ? offlineKey : store.getItem(storage) || "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    if (offline || scope !== "demo") return;
    function syncSession(event: StorageEvent) {
      if (event.key === storage) K(event.newValue || "");
    }
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, [scope, storage]);
  const [chosenDate, showDate] = useState("");
  const dispatchSession = useSession(key);
  const attendanceState = dispatchSession.state;
  const viewDate = attendanceState && (chosenDate >= attendanceState.date ? chosenDate : attendanceState.nextDate);
  const session = { ...dispatchSession, viewDate, showDate };
  const { state: s, act, error, warn, busy } = session;
  const [childId, select] = useState(0),
    [bus, B] = useState(0),
    [query, Q] = useState(""),
    [invite, I] = useState(""),
    [preview, V] = useState(""),
    [loading, W] = useState(false),
    [msg, M] = useState(""),
    [busFilter, BF] = useState(-1),
    [boardQuery, BQ] = useState("");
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
      store.setItem(storage, k);
    } catch {}
  }
  async function begin() {
    W(true);
    try {
      if (!data.pupils.some(p=>!p.archived)) throw Error("Add at least one student before starting.");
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
  if (studentsOnly && !s)
    return (<>
      <section className="panel p-5 grid gap-3">
        <strong>Absent students & parent boarding requests</strong>
        {key && !error ? (
          <p>Loading attendance…</p>
        ) : (
          <>
            <p>Start attendance to see absences and review boarding changes.</p>
            {error && <p role="alert">{error}</p>}
            <button
              className="action justify-self-start"
              disabled={loading}
              onClick={begin}
            >
              Start attendance
            </button>
          </>
        )}
      </section>{records?.(session)}</>
    );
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
        <p>Start attendance to make this roster available to the portals.</p>
        <p>
          {scope === "demo" ? "Use synthetic details only." : "Save the school roster before starting."} Add students before starting. Today’s
          roster is a separate copy. Everyone rides by default; parents report
          absences in their portal and the routes re-plan automatically.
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
  const people = s.pupils.filter((p) => p.present && p.status !== "Absent");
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
  // Fewest buses, pickups within WINDOW minutes of each stop's usual time.
  const scenario = {
    ...inputs(roster),
    times: roads.ids
      .slice(1)
      .map((id) =>
        minute(s.usual?.[id] ?? s.stops.find((o) => o.id === id)!.time),
      ),
    vehicle_cost: perBus,
    window: WINDOW,
  };
  const absences = s.pupils.filter((p) => !p.present || p.status === "Absent" || p.cancelled);
  const baseline = orders(roster, scenario).map((p) => schedule(p, scenario));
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
        source = cached ? "Cached OR-Tools" : "Offline fleet reduction";
        plan = cached ? replay.plan : leanWithin(scenario, baseline).plan;
      } else {
        const res = await fetch("/api/v1/optimize", {
          method: "POST",
          headers: await planningHeaders(),
          body: JSON.stringify(scenario),
        });
        if (!res.ok) throw Error((await res.json()).detail);
        plan = await res.json();
      }
      const problem = check(plan, {
        ...scenario,
        window: 25,
      } as typeof scenario);
      if (problem) throw Error(problem);
      if (source === "OR-Tools") source = "OR-Tools · fewest buses";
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
  async function accept(p: Child, rejectReason?: string) {
    const r = p.request;
    if (!r) return;
    M("");
    const next = structuredClone(data);
    const record = next.pupils.find(o => o.id === p.id);
    const updateRoster = !rejectReason && record && (
      record.name !== r.name || record.grade !== r.grade ||
      (r.target === "pickup" && record.stop !== r.stop)
    );
    if (updateRoster && record) {
      record.name = r.name;
      record.grade = r.grade;
      if (r.target === "pickup") record.stop = r.stop;
      const problem = validate(next);
      if (problem) return M(problem);
    }
    const result = await act({
      action: "review", id: p.id, request_id: r.uid,
      decision: rejectReason ? "reject" : "approve",
      checked: !rejectReason, note: rejectReason,
    }, M);
    if (!result) return;
    const review = result.pupils.find(o => o.id === p.id)?.last_review;
    const issue = updateRoster ? save(next) : "";
    M(p.name + " · " + (review?.text ?? (rejectReason ? "Request rejected" : "Request approved"))
      + (issue ? " · Roster save failed: " + issue : ""));
  }
  if (studentsOnly) {
    const datedAbsences = s.pupils.filter(p => absentOn(p, viewDate!, s.date));
    const reports = s.pupils.flatMap(p => [
      ...(p.cancelled ? [{p, date:s.date}] : []),
      ...Object.entries(p.leaves ?? {}).filter(([,source]) => source === "Parent").map(([date]) => ({p, date})),
    ]);
    const requests = s.pupils.filter((p) => p.request?.origin === "parent");
    const stopName = (id: number) =>
      s.stops.find((stop) => stop.id === id)?.name ?? "Unassigned";
    return (<>
      <fieldset className="portal grid gap-4 min-w-0" disabled={busy}>
        {error && <p role="alert">{error}</p>}

        <div className="grid lg:grid-cols-2 gap-4">
          <section className="panel p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <strong aria-live="polite">Absent students · {datedAbsences.length}</strong>
              <input type="date" aria-label="Attendance calendar" min={s.date}
                value={viewDate} onChange={e => showDate(e.target.value)} />
              <select aria-label="Attendance date" value={viewDate}
                onChange={e => showDate(e.target.value)}>
                {viewDate && viewDate > s.nextDate && <option value={viewDate}>{viewDate}</option>}
                <option value={s.nextDate}>Tomorrow · {s.nextDate}</option>
                {s.date !== s.nextDate && <option value={s.date}>Today · {s.date}</option>}
              </select>
            </div>
            <div className="max-h-80 overflow-auto">
              {!datedAbsences.length && <p>No absences reported.</p>}
              {datedAbsences.map((p) => (
                <div key={p.id} className="py-3">
                  <b>
                    {p.name} · {reg(p.id)}
                  </b>
                  <p>
                    {p.grade} · {stopName(p.stop)} ·{" "}
                    {(viewDate === s.date ? p.cancelled : p.leaves?.[viewDate!] === "Parent") ? "Parent report" : "Absent"}
                  </p>
                </div>
              ))}
            </div>
          </section>
          <section className="panel p-5 min-w-0">
            <strong>Parent requests · {requests.length + reports.length}</strong>
            {msg && <p role="status" className="py-3 font-bold">{msg}</p>}
            {!requests.length && !reports.length && <p>No absence reports or pending boarding changes.</p>}
            <div className="max-h-96 overflow-auto">
              {reports.map(({p,date}) => (
                <div className="py-2" key={p.id + date}>
                  <b>{p.name} · {reg(p.id)}</b>
                  <button type="button" className="underline" onClick={() => showDate(date)}>Absence recorded · {date} · {stopName(p.stop)}</button>
                </div>
              ))}
              {requests.map((p) => (
                <div className="py-2" key={p.request!.uid + "-" + p.id}>
                  <p>
                    {reg(p.id)}
                  </p>
                  <Decision p={p} s={s} accept={reason => accept(p, reason)} />
                </div>
              ))}
            </div>
          </section>
        </div>
      </fieldset>{records?.(session)}</>
    );
  }
  const link = location.href.split("#")[0] + "#portal/" + invite;
  return (
    <fieldset className="portal grid gap-4" disabled={busy || loading}>
      <section className="dispatchHero">
        <small>
          Daily dispatch · {people.length} by bus · {s.date} ·{" "}
          {offline ? "Offline rehearsal" : s.schoolMode ? "School dispatch" : "Private demo"}
        </small>
        <h2>
          {people.length} / {s.pupils.length} riding · {absences.length} absent
        </h2>
        <span>
          {locked
            ? "Dispatch locked · Trip started"
            : s.published
              ? s.replanned
                ? "Re-planned automatically " +
                  new Date(s.replanned.at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  }) +
                  " · " +
                  s.replanned.reason +
                  " · " +
                  s.replanned.buses +
                  " buses"
                : "Route published"
              : "Route pending"}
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
          {loading ? "Planning…" : "Re-plan now"}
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
        Parent updates close at 10 PM IST for the next pickup. Routes publish
        automatically with pickups within {WINDOW} minutes of usual and arrival
        by 7:55 AM.{" "}
        {offline
          ? "Keep this demo tab open."
          : "Keep the server running overnight."}
      </p>
      {(error || msg) && <b role="status">{error || msg}</b>}
      {valid && (
        <section className="panel p-5 grid gap-3">
          <strong>
            {valid.source} · {summary(valid.plan, roster).km.toFixed(1)} km ·{" "}
            {people.length} riders
          </strong>
          <Savings plan={valid.plan} baseline={baseline} roster={roster} />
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
            accept={reason => accept(p, reason)}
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
      <section className="panel p-5 grid gap-3">
        <strong>Buses · drivers and status</strong>
        <p>
          Set whether each bus is on route or scheduled for later. Drivers set
          On route when they start the trip. Select a row to see its map.
        </p>
        <div className="overflow-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Bus</th>
                <th>Driver</th>
                <th>Contact</th>
                <th>Status</th>
                <th>Change status</th>
                <th>Stops done</th>
                <th>Students</th>
              </tr>
            </thead>
            <tbody>
              {s.fleet.map((b) => (
                <BusRow
                  key={b.id + b.status + b.departs}
                  b={b}
                  act={act}
                  chosen={b.id === bus}
                  choose={() => {
                    B(b.id);
                    I("");
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <BusMap bus={s.fleet[bus]} route={s.routes[bus]} gps={s.gps} />
      <section className="panel p-5 grid gap-3">
        <strong>Students · bus and boarding status</strong>
        <div className="flex gap-3 flex-wrap">
          <input
            className="max-w-xs"
            placeholder="Find name or registration number"
            value={boardQuery}
            onChange={(e) => BQ(e.target.value)}
          />
          <select
            className="max-w-xs"
            aria-label="Filter bus"
            value={busFilter}
            onChange={(e) => BF(+e.target.value)}
          >
            <option value={-1}>All buses</option>
            {s.fleet.map((b) => (
              <option key={b.id} value={b.id}>
                {b.number}
              </option>
            ))}
          </select>
        </div>
        <Boarding s={s} bus={busFilter} query={boardQuery} />
      </section>
      <div className="grid xl:grid-cols-2 gap-4 items-start">
        <section className="panel p-5 grid gap-3">
          <strong>Absences reported by parents</strong>
          <p>
            Pickup date · {s.date}. Upcoming reports appear under Students until
            the 10 PM cutoff.
          </p>
          <input
            placeholder="Find student or class"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          <div className="overflow-auto max-h-[475px]">
            {!absences.length && <p>No absences for this schedule.</p>}
            {absences
              .filter((p) => filtered.includes(p))
              .map((p) => {
                const when = p.events.find((e) =>
                  /cancelled|reported absence/.test(e.text),
                );
                return (
                  <div key={p.id} className="row border-t border-gray-100">
                    <span>
                      {p.name} ({reg(p.id)}) · {p.grade}
                    </span>
                    <p>
                      Absent
                      {when &&
                        " · reported " +
                          new Date(when.at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                    </p>
                  </div>
                );
              })}
          </div>
        </section>
        <div className="grid gap-4 min-w-0">
          {s.schoolMode ? <section className="panel p-5">
            <strong>School accounts</strong>
            <p>Students, parents and drivers sign in with their assigned college accounts. Access is managed by the school database administrator.</p>
          </section> :           <section className="panel p-5 grid gap-3">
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
                : "Invitations expire in seven days. Reissuing revokes the previous link for that person and role. Share privately."}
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
          </section>}
        </div>
      </div>
    </fieldset>
  );
}
