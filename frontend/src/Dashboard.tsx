import { ThemeButton } from "./Theme";
import { Import } from "./Import";
import { Portals } from "./Portals";
import { ClipboardCheck } from "lucide-react";
import { roads as matrix } from "./planning";
const inputsIds = matrix.ids;
import { Planner } from "./Plan";
import {
  inputs,
  orders,
  schedule,
  distance,
  check,
  lean,
  used,
  perBus,
  summary,
  type Plan,
} from "./planning";
import { Waypoints } from "lucide-react";
import { Count, Journey } from "./Journey";
import { Fragment, useMemo, useState } from "react";
import { ChevronRight, Clock, ShieldCheck } from "lucide-react";
import { Chip } from "./Live";
import type { Role } from "./dispatch";
import {
  Pause,
  Play,
  Leaf,
  LayoutDashboard,
  Users,
  BusFront,
  Route,
  ChartColumn,
  LogOut,
  School,
  ArrowUpRight,
  CloudSun,
  Download,
  SlidersHorizontal,
} from "lucide-react";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { Network } from "./Network";
import { useRecords, derive, reg, type Admin, type Records } from "./records";
import { Manage } from "./Manage";
import { FleetTable } from "./Fleet";
const tabs = [
  "Overview",
  "Students",
  "Fleet",
  "Routes",
  "Analytics",
  "Simulator",
  "Optimize",
  "Admin portal",
];
const icons = [
  LayoutDashboard,
  Users,
  BusFront,
  Route,
  ChartColumn,
  SlidersHorizontal,
  Waypoints,
  ClipboardCheck,
];
const blurbs = [
  "Your school’s transport ecosystem at a glance.",
  "Add, edit, archive and import student records and pickup stops.",
  "Routes, seats, availability and maintenance for every bus.",
  "Road routes and planned arrival times for each bus.",
  "Fuel, cost and emissions across the fleet.",
  "Test traffic, a bus out of service or extra riders.",
  "Use fewer buses, fill more seats and cut fuel and CO₂.",
  "Attendance, live bus status, boarding and portal invitations.",
];
/** Overview card: how many buses and how much diesel an optimised plan saves. */
function Savings({
  data,
  price,
  go,
}: {
  data: Records;
  price: number;
  go: (n: number) => void;
}) {
  const quick = useMemo(() => {
    const s = { ...inputs(data), vehicle_cost: perBus };
    const base = orders(data, s).map((p) => schedule(p, s));
    if (check(base, s)) return undefined;
    try {
      return { base, plan: lean(s, base) as Plan };
    } catch {
      return undefined;
    }
  }, [data]);
  if (!quick) return null;
  const a = summary(quick.base, data),
    b = summary(quick.plan, data);
  const riders = inputs(data).demand.reduce((n, x) => n + x, 0);
  const seats = (p: Plan) =>
    p.reduce((n, r, i) => n + (r.length > 2 ? data.buses[i].seats : 0), 0);
  const saved = used(quick.base) - used(quick.plan);
  return (
    <section className="panel p-5 grid gap-4">
      <div className="flex justify-between items-start gap-3 flex-wrap">
        <div>
          <strong>Savings available today</strong>
          <p>
            Quick in-browser estimate from current students, seats and pickup
            times. Optimize runs the full route solver.
          </p>
        </div>
        <button className="action" onClick={() => go(6)}>
          Optimize now <ArrowUpRight size={16} />
        </button>
      </div>
      <div className="saved" style={{ marginTop: 0 }}>
        <div>
          <b>{saved}</b>
          <span>
            bus{saved === 1 ? "" : "es"} can stay parked · {used(quick.plan)} of{" "}
            {used(quick.base)} needed
          </span>
        </div>
        <div>
          <b>{(a.fuel - b.fuel).toFixed(1)} L</b>
          <span>
            diesel saved per morning · ₹
            {Math.round((a.fuel - b.fuel) * price).toLocaleString("en-IN")}
          </span>
        </div>
        <div>
          <b>{(a.km - b.km).toFixed(1)} km</b>
          <span>
            less driving · {b.km.toFixed(1)} km instead of {a.km.toFixed(1)}
          </span>
        </div>
        <div>
          <b>{Math.round((100 * riders) / (seats(quick.plan) || 1))}%</b>
          <span>
            seats filled · was{" "}
            {Math.round((100 * riders) / (seats(quick.base) || 1))}%
          </span>
        </div>
      </div>
    </section>
  );
}
function Recent({ data, go }: { data: Records; go: (n: number) => void }) {
  const rows = data.pupils.filter((p) => !p.archived).slice(0, 6);
  return (
    <section className="panel p-5 grid gap-3">
      <div className="flex justify-between items-start gap-3">
        <div>
          <strong>Student assignments</strong>
          <p>Sample student records and their buses</p>
        </div>
        <button
          className="text-emerald-700 font-semibold"
          onClick={() => go(1)}
        >
          View students →
        </button>
      </div>
      <div className="overflow-auto">
        <table className="data">
          <thead>
            <tr>
              <th>Student</th>
              <th>Pickup point</th>
              <th>Assigned bus</th>
              <th>Pickup</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const stop = data.stops.find((o) => o.id === p.stop)!;
              return (
                <tr key={p.id}>
                  <td>
                    <b>{p.name}</b> <small>({reg(p.id)})</small>
                  </td>
                  <td>{stop.name}</td>
                  <td>{data.buses[stop.bus].id}</td>
                  <td>{stop.time}</td>
                  <td>
                    <Chip text="Assigned" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export function Dashboard({
  exit,
  admin,
  onRole,
}: {
  exit: () => void;
  admin?: Admin;
  onRole?: (role: Role) => void;
}) {
  const [paused, setPaused] = useState(
    matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [hover, preview] = useState(-1);
  const [page, go] = useState(location.hash === "#admin" ? 7 : 0),
    [selected, pick] = useState(-1),
    [metric, change] = useState("Distance (km)"),
    [price, cost] = useState(90),
    [days, period] = useState(1);
  const { data, save: write, warning } = useRecords(admin);
  const [dirty, dirtySet] = useState(false),
    [saving, savingSet] = useState(false),
    [notice, note] = useState("");
  function save(next: typeof data) {
    if (saving) return "Save in progress.";
    const issue = write(next);
    if (!issue) {
      dirtySet(true);
      note("");
    }
    return issue;
  }
  async function sync() {
    if (!admin) return;
    savingSet(true);
    try {
      await admin.persist(data);
      dirtySet(false);
      note("School records saved.");
    } catch (e) {
      note(String(e));
    } finally {
      savingSet(false);
    }
  }
  const { buses, pupils: students } = derive(data);
  const base = inputs(data),
    paths = orders(data, base);
  const fleet = buses.map((b, i) => ({
    ...b,
    km: distance(schedule(paths[i], base)),
  }));
  const active = fleet.filter((b) => b.active),
    capacity = active.reduce((n, b) => n + b.seats, 0);
  const unmapped = students.some(
    (p) => !data.stops.some((s) => s.id === p.stop && inputsIds.includes(s.id)),
  );
  const fuel = active.reduce((s, b) => s + b.km / b.mileage, 0);
  const cards = [
    {
      name: "Students",
      value: students.length,
      sub: "Assigned to routes",
      trend:
        Math.round((100 * students.length) / (capacity || 1)) + "% seats used",
      icon: Users,
      to: 1,
      color: "#068469",
    },
    {
      name: "Active buses",
      value: active.length,
      sub: capacity + " seats in service",
      trend: buses.length - active.length + " in maintenance",
      icon: BusFront,
      to: 2,
      color: "#5265d9",
    },
    {
      name: "Trip distance",
      value: active.reduce((n, b) => n + b.km, 0).toFixed(1) + " km",
      sub: "Morning pickup · current routes",
      trend: "Optimize",
      icon: Route,
      to: 3,
      color: "#bc6905",
    },
    {
      name: "CO₂ estimate",
      value: (fuel * 2.68).toFixed(1) + " kg",
      sub: "Diesel · 2.68 kg/L",
      trend: fuel.toFixed(1) + " L diesel",
      icon: Leaf,
      to: 4,
      color: "#00879b",
    },
  ];
  const filters = (
    <select
      aria-label="Filter bus"
      value={selected}
      onChange={(e) => pick(+e.target.value)}
    >
      <option value={-1}>All buses</option>
      {fleet.map((b, i) => (
        <option key={i} value={i}>
          {b.id} · {b.area}
        </option>
      ))}
    </select>
  );
  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return (
    <div data-paused={paused} className="dash min-h-screen lg:flex text-sm">
      <nav className="p-4 lg:w-60 lg:h-screen sticky top-0 z-[1100] flex lg:flex-col gap-3 items-center lg:items-stretch overflow-auto">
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
        {tabs.map((name, i) => {
          const Icon = icons[i];
          return (
            <Fragment key={name}>
              {i === 0 && <div className="navlabel">Workspace</div>}
              {i === 7 && <div className="navlabel">Portals</div>}
              <button
                className={page === i ? "active" : ""}
                onClick={() => {
                  preview(-1);
                  go(i);
                  window.scrollTo(0, 0);
                }}
                aria-current={page === i ? "page" : undefined}
              >
                <Icon size={17} />
                {name}
                {page === i && <ChevronRight className="chev" size={16} />}
              </button>
            </Fragment>
          );
        })}
        <div className="navlabel">Account</div>
        <button
          className="whitespace-nowrap"
          onClick={() => {
            if (!admin || !dirty || confirm("Discard unsaved school changes?"))
              exit();
          }}
        >
          <LogOut size={17} />
          {admin ? "Sign out" : "Exit demo"}
        </button>
        <div className="status">
          <b>
            <ShieldCheck size={15} />
            System status
          </b>
          {admin
            ? "School workspace is connected."
            : "Dashboard demo is running."}
          <span>All systems operational</span>
        </div>
      </nav>
      <main className="flex-1 min-w-0">
        <header className="topbar">
          <div className="crumb">
            <span>
              {admin?.name ?? "Greenfield School"} /{" "}
              {page ? tabs[page] : "Overview"}
            </span>
            <b>{page ? tabs[page] : "Dashboard overview"}</b>
          </div>
          <div className="tools">
            <span className="envpill">
              {admin ? "School workspace" : "Demo environment"}
            </span>
            {onRole && (
              <select
                className="rolepick"
                aria-label="Switch portal"
                value="admin"
                onChange={(e) => onRole(e.target.value as Role)}
              >
                <option value="admin">Admin</option>
                <option value="student">Student</option>
                <option value="parent">Parent</option>
                <option value="driver">Driver</option>
              </select>
            )}
            <button
              title={paused ? "Resume animations" : "Pause animations"}
              aria-label={paused ? "Resume animations" : "Pause animations"}
              className="iconbtn"
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play size={15} /> : <Pause size={15} />}
            </button>
            <ThemeButton />
            <span className="avatar" title="Admin">
              A
            </span>
          </div>
        </header>
        <div className="content">
          {admin && (
            <div className="row panel mb-4 flex-wrap">
              <span>
                {notice ||
                  (dirty
                    ? "Unsaved changes"
                    : "School workspace · Synthetic competition data")}
              </span>
              <button
                className="action"
                disabled={saving || !dirty}
                onClick={sync}
              >
                {saving ? "Saving…" : "Save to Supabase"}
              </button>
            </div>
          )}
          <article key={page} className="grid gap-5">
            <div className="welcome">
              <div>
                <span className="eyebrow">Smart school transportation</span>
                <h2>{page ? tabs[page] : "Welcome back, Admin."}</h2>
                <p>{blurbs[page]}</p>
              </div>
              <div className="side-actions">
                {!page && (
                  <>
                    <button className="lime" onClick={() => go(6)}>
                      Optimize routes <ArrowUpRight size={16} />
                    </button>
                    <button onClick={() => go(7)}>
                      School portals <Users size={15} />
                    </button>
                  </>
                )}
                <span className="today">
                  <Clock size={14} />
                  Today’s transport overview · {today}
                </span>
              </div>
            </div>
            {(page === 5 || page === 6 || page === 3) && (
              <Planner
                page={page}
                save={save}
                focusBus={page === 3 ? selected : -1}
                data={data}
                price={price}
                paused={paused}
              />
            )}
            {page === 7 && (
              <Portals
                data={data}
                save={save}
                manage={() => {
                  pick(-1);
                  go(1);
                }}
                scope={admin ? "school." + admin.name : "demo"}
              />
            )}
            {unmapped && (
              <p role="alert">
                Distance and emission estimates cover mapped stops only.
              </p>
            )}
            {warning && <p role="alert">{warning}</p>}
            {!page && <Savings data={data} price={price} go={go} />}
            {!page && (
              <div className="stats">
                {cards.map((c) => (
                  <button
                    key={c.name}
                    className="stat"
                    onClick={() => go(c.to)}
                  >
                    <div className="top">
                      <span className="tile">
                        <c.icon size={18} />
                      </span>
                      <span className="trend">
                        <ArrowUpRight size={13} />
                        {c.trend}
                      </span>
                    </div>
                    <span className="label">{c.name}</span>
                    <b className="value">
                      <Count value={c.value} />
                    </b>
                    <span className="note">{c.sub}</span>
                  </button>
                ))}
              </div>
            )}
            {[0, 2].includes(page) && (
              <div
                className={
                  "grid gap-5 " +
                  (!page ? "lg:grid-cols-[1.85fr_minmax(285px,1fr)]" : "")
                }
              >
                {page !== 2 && (
                  <section className="panel overflow-hidden">
                    <div className="row">
                      <strong className="maptitle">Route playback</strong>
                      {filters}
                    </div>
                    <Network
                      paused={paused}
                      set={setPaused}
                      fleet={fleet}
                      preview={preview}
                      selected={hover >= 0 ? hover : selected}
                      pick={pick}
                    />
                    {selected >= 0 && (
                      <div className="row">
                        {fleet[selected].area} · {fleet[selected].km.toFixed(1)}{" "}
                        km · {fleet[selected].riders} students
                        <button onClick={() => pick(-1)}>Clear</button>
                      </div>
                    )}
                  </section>
                )}
                <section className="panel">
                  <div className="row">
                    <strong>Fleet occupancy</strong>
                    <b>
                      {capacity
                        ? ((100 * students.length) / capacity).toFixed(1) + "%"
                        : "No service"}
                    </b>
                  </div>
                  <div className="fleetrows px-4 pb-3">
                    {fleet.map((b, i) => (
                      <button
                        key={i}
                        onMouseEnter={() => {
                          if (b.active) preview(i);
                        }}
                        onMouseLeave={() => preview(-1)}
                        onFocus={() => preview(i)}
                        onBlur={() => preview(-1)}
                        aria-pressed={selected === i}
                        data-lit={hover === i}
                        onClick={() => {
                          preview(-1);
                          pick(selected === i ? -1 : i);
                          if (page === 2) go(3);
                        }}
                        className={
                          "flex w-full items-center gap-3 h-10 rounded-lg hover:bg-gray-50 px-1 " +
                          (selected === i ? "bg-emerald-50" : "")
                        }
                      >
                        <span
                          className="rounded-full size-2.5"
                          style={{ background: b.color }}
                        />
                        <b>
                          {b.id}
                          {!b.active ? " · Off" : ""}
                        </b>
                        {page !== 0 && <span>{b.area}</span>}
                        <span className="flex-1 bg-gray-100 rounded-full h-2">
                          <span
                            className="block rounded-full h-full origin-left"
                            style={{
                              background: b.color,
                              width: (100 * b.riders) / b.seats + "%",
                              animation: "fillbar .7s ease-out",
                            }}
                          />
                        </span>
                        {b.riders} / {b.seats}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}
            {page === 2 && (
              <FleetTable
                data={data}
                pick={(i) => {
                  pick(i);
                  go(3);
                }}
              />
            )}
            {page === 1 && <Import data={data} save={save} />}
            {(page === 1 || page === 2) && (
              <Manage
                data={data}
                page={page}
                selected={selected}
                pick={pick}
                save={save}
              />
            )}
            {[0, 4, 5].includes(page) && (
              <div className="grid lg:grid-cols-[1.85fr_minmax(285px,1fr)] gap-5">
                <section className="panel">
                  <div className="row flex-wrap">
                    <strong>Route comparison</strong>
                    <select
                      aria-label="Chart metric"
                      onChange={(e) => change(e.target.value)}
                      value={metric}
                    >
                      <option>Distance (km)</option>
                      <option>Fuel (L)</option>
                      <option>CO₂ (kg)</option>
                    </select>
                  </div>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      margin={{ right: 24 }}
                      data={active.map((b) => ({
                        bus: b.id,
                        [metric]: +(
                          metric.startsWith("D")
                            ? b.km
                            : (b.km / b.mileage) *
                              (metric.startsWith("F") ? 1 : 2.68)
                        ).toFixed(2),
                      }))}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="4 4" />
                      <XAxis
                        tick={{ fill: "var(--chart-label, #52645f)" }}
                        dataKey="bus"
                        fontSize={11}
                      />
                      <YAxis
                        tick={{ fill: "var(--chart-label, #52645f)" }}
                        width={40}
                      />
                      <Tooltip />
                      <Bar
                        dataKey={metric}
                        fill="#149c79"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={38}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </section>
                <section className="panel p-5 grid gap-3">
                  <strong>Fuel cost simulator</strong>
                  <label>
                    Diesel · ₹{price}/L
                    <input
                      className="block w-full"
                      type="range"
                      min="65"
                      max="150"
                      value={price}
                      onChange={(e) => cost(+e.target.value)}
                    />
                  </label>
                  <label>
                    School days · {days}
                    <input
                      className="block w-full"
                      type="range"
                      min="1"
                      max="220"
                      value={days}
                      onChange={(e) => period(+e.target.value)}
                    />
                  </label>
                  <b className="text-3xl">
                    ₹{Math.round(fuel * days * price).toLocaleString("en-IN")}
                  </b>
                  <p>{(fuel * days).toFixed(1)} L · Morning trips only</p>
                </section>
              </div>
            )}
            {!page && <Recent data={data} go={go} />}
          </article>
          <footer className="footer">
            <span>© 2026 EcoPath · Smart School Mobility</span>
            {import.meta.env.PROD && location.protocol !== "file:" && (
              <a href="/" download="EcoPath.html">
                <Download size={14} /> Download offline demo
              </a>
            )}
            <span>
              <ShieldCheck size={14} />
              Synthetic demo dashboard
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
