import { Import } from "./Import";
import { Portals } from "./Portals";
import { ClipboardCheck } from "lucide-react";
import { roads as matrix } from "./planning";
const inputsIds = matrix.ids;
import { Planner } from "./Plan";
import { Pool, Rides, groups } from "./Sharing";
import { inputs, orders, schedule, distance } from "./planning";
import { CarFront, Ticket, Waypoints } from "lucide-react";
import { Count, Journey } from "./Journey";
import { useState } from "react";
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
import { useRecords, derive, type Admin } from "./records";
import { Manage } from "./Manage";
const tabs = [
  "Overview",
  "Students",
  "Fleet",
  "Routes",
  "Analytics",
  "Simulator",
  "Optimize",
  "Carpool",
  "Public rides",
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
  CarFront,
  Ticket,
  ClipboardCheck,
];
export function Dashboard({
  exit,
  admin,
}: {
  exit: () => void;
  admin?: Admin;
}) {
  const [paused, setPaused] = useState(
    matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [hover, preview] = useState(-1);
  const [page, go] = useState(location.hash === "#admin" ? 9 : 0),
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
  const matches = groups(data);
  const [approved, update] = useState<string[]>(() => {
    try {
      if (admin) return [];
      return JSON.parse(localStorage.getItem("approved") || "[]");
    } catch {
      return [];
    }
  });
  const excluded = matches
    .filter((m) => approved.includes(m.key))
    .flatMap((m) => [m.a.id, m.b.id]);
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
      icon: Users,
      to: 1,
      color: "#068469",
    },
    {
      name: "Active buses",
      value: active.length,
      sub: capacity + " seats in service",
      icon: BusFront,
      to: 2,
      color: "#5265d9",
    },
    {
      name: "Trip distance",
      value: active.reduce((n, b) => n + b.km, 0).toFixed(1) + " km",
      sub: "Morning pickup",
      icon: Route,
      to: 3,
      color: "#bc6905",
    },
    {
      name: "CO₂ estimate",
      value: (fuel * 2.68).toFixed(1) + " kg",
      sub: "Diesel · 2.68 kg/L",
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
  return (
    <div
      data-paused={paused}
      className="dash min-h-screen lg:flex bg-[#f4f7f6] text-sm"
    >
      <nav className="bg-[#0a342d] text-white p-4 lg:w-56 lg:h-screen sticky top-0 z-[1100] flex lg:flex-col gap-3 items-center lg:items-stretch overflow-auto">
        <b className="flex gap-2 items-center text-2xl tracking-tight lg:my-5 px-2">
          <Leaf color="#96ecc0" />
          EcoPath
        </b>
        {tabs.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={name}
              className={page === i ? "active" : ""}
              onClick={() => {
                preview(-1);
                go(i);
                window.scrollTo(0, 0);
              }}
              aria-current={page === i ? "page" : undefined}
            >
              <Icon size={18} />
              {name}
            </button>
          );
        })}
        <button
          className="mt-auto whitespace-nowrap"
          onClick={() => {
            if (!admin || !dirty || confirm("Discard unsaved school changes?"))
              exit();
          }}
        >
          <LogOut size={18} />
          {admin ? "Sign out" : "Exit demo"}
        </button>
      </nav>
      <main className="flex-1 min-w-0 p-4 md:px-8 md:py-6 max-w-[1600px] mx-auto">
        <header className="flex items-center gap-2 font-bold mb-7">
          <School size={20} />
          {admin?.name ?? "Greenfield School"}
          <span className="ml-auto bg-amber-100 text-amber-900 rounded-full px-3 py-1 text-xs">
            Synthetic demo
          </span>
          <button
            title={paused ? "Resume animations" : "Pause animations"}
            aria-label={paused ? "Resume animations" : "Pause animations"}
            className="rounded-full bg-white p-2 shadow-sm hover:bg-emerald-100"
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
          </button>
          <span className="hidden sm:block bg-emerald-100 p-2 rounded-full">
            GA
          </span>
        </header>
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
          <div className={page ? "pageTitle" : "banner"}>
            {!page && <Journey />}
            <div className="headline">
              <span>
                <CloudSun size={18} />
                Morning pickup · Noida
              </span>
              <h2>{page ? tabs[page] : "Transport overview"}</h2>
              {!page && (
                <div className="flex gap-2 flex-wrap">
                  <button onClick={() => go(6)}>
                    Optimize routes <ArrowUpRight size={17} />
                  </button>
                  <button className="portalJump" onClick={() => go(9)}>
                    School portals <Users size={16} />
                  </button>
                </div>
              )}
            </div>
          </div>
          {(page === 5 || page === 6 || page === 3) && (
            <Planner
              page={page}
              save={save}
              focusBus={page === 3 ? selected : -1}
              data={data}
              excluded={excluded}
              price={price}
              paused={paused}
            />
          )}
          {page === 7 && (
            <Pool
              matches={matches}
              approved={approved}
              update={(v) => {
                update(v);
                try {
                  if (!admin)
                    localStorage.setItem("approved", JSON.stringify(v));
                } catch {}
              }}
            />
          )}
          {page === 9 && (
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
          {page === 8 && <Rides />}
          {unmapped && (
            <p role="alert">
              Distance and emission estimates cover mapped stops only.
            </p>
          )}
          {warning && <p role="alert">{warning}</p>}
          {!page && (
            <div className="metrics grid grid-cols-2 md:grid-cols-4 gap-4">
              {cards.map((c) => (
                <button
                  key={c.name}
                  style={{ "--tone": c.color } as React.CSSProperties}
                  className="panel p-4 text-left hover:-translate-y-1 transition"
                  onClick={() => go(c.to)}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <span
                      style={{ background: c.color + "14", color: c.color }}
                      className="p-2 rounded-xl"
                    >
                      <c.icon size={19} />
                    </span>
                    {c.name}
                    <ArrowUpRight
                      className="ml-auto hidden sm:block"
                      size={16}
                    />
                  </div>
                  <b className="block text-2xl md:text-3xl my-2">
                    <Count value={c.value} />
                  </b>
                  <p>{c.sub}</p>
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
                    <XAxis dataKey="bus" fontSize={11} />
                    <YAxis width={40} />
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
          {import.meta.env.PROD && location.protocol !== "file:" && (
            <a
              href="/"
              download="EcoPath.html"
              className="flex gap-2 items-center justify-self-start"
            >
              <Download size={16} />
              Download offline demo
            </a>
          )}
        </article>
      </main>
    </div>
  );
}
