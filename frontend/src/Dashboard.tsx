import { useState } from "react";
import {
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
import { fleet, students } from "./fleet";
const tabs = [
  "Overview",
  "Students",
  "Fleet",
  "Routes",
  "Analytics",
  "Simulator",
];
const icons = [
  LayoutDashboard,
  Users,
  BusFront,
  Route,
  ChartColumn,
  SlidersHorizontal,
];
export function Dashboard({ exit }: { exit: () => void }) {
  const [page, go] = useState(0),
    [selected, pick] = useState(-1),
    [query, search] = useState(""),
    [metric, change] = useState("Distance (km)"),
    [price, cost] = useState(90),
    [days, period] = useState(1);
  const fuel = fleet.reduce((s, b) => s + b.km / b.mileage, 0);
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
      value: fleet.length,
      sub: "256 seats available in total",
      icon: BusFront,
      to: 2,
      color: "#5265d9",
    },
    {
      name: "Trip distance",
      value: "128 km",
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
    <div className="dash min-h-screen lg:flex bg-[#f4f7f6] text-sm">
      <nav className="bg-[#0a342d] text-white p-4 lg:w-56 lg:h-screen sticky top-0 z-[1100] flex lg:flex-col gap-3 items-center lg:items-stretch overflow-auto">
        <b className="flex gap-2 items-center text-2xl tracking-tight lg:my-5 px-2">
          <Leaf color="#96ecc0" />
          EcoRoute
        </b>
        {tabs.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={name}
              className={page === i ? "active" : ""}
              onClick={() => go(i)}
            >
              <Icon size={18} />
              {name}
            </button>
          );
        })}
        <button className="mt-auto whitespace-nowrap" onClick={exit}>
          <LogOut size={18} />
          Exit demo
        </button>
      </nav>
      <main className="flex-1 min-w-0 p-4 md:px-8 md:py-6 max-w-[1600px] mx-auto">
        <header className="flex items-center gap-2 font-bold mb-7">
          <School size={20} />
          Greenfield School{" "}
          <span className="ml-auto bg-amber-100 text-amber-900 rounded-full px-3 py-1 text-xs">
            Synthetic demo
          </span>
          <span className="hidden sm:block bg-emerald-100 p-2 rounded-full">
            GA
          </span>
        </header>
        <article key={page} className="grid gap-5">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <h2 className="text-3xl font-extrabold tracking-tight">
              {page ? tabs[page] : "Transport overview"}
            </h2>
            <span className="flex items-center gap-2">
              <CloudSun color="#d8911b" />
              Morning pickup · Noida
            </span>
          </div>
          {!page && (
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              {cards.map((c) => (
                <button
                  key={c.name}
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
                  <b className="block text-2xl md:text-3xl my-2">{c.value}</b>
                  <p>{c.sub}</p>
                </button>
              ))}
            </div>
          )}
          {[0, 2, 3].includes(page) && (
            <div
              className={
                "grid gap-5 " + (!page ? "xl:grid-cols-[1.85fr_1fr]" : "")
              }
            >
              {page !== 2 && (
                <section className="panel overflow-hidden">
                  <div className="row">
                    <strong>Route playback</strong>
                    {filters}
                  </div>
                  <Network selected={selected} pick={pick} />
                  {selected >= 0 && (
                    <div className="row">
                      {fleet[selected].area} · {fleet[selected].km} km ·{" "}
                      {fleet[selected].riders} students
                      <button onClick={() => pick(-1)}>Clear</button>
                    </div>
                  )}
                </section>
              )}
              <section className="panel">
                <div className="row">
                  <strong>Fleet occupancy</strong>
                  <b>78.1%</b>
                </div>
                <div className="px-4 pb-3">
                  {fleet.map((b, i) => (
                    <button
                      key={i}
                      onClick={() => {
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
                      <b>{b.id}</b>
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
          {page === 1 && (
            <section className="panel">
              <div className="row flex-wrap">
                <input
                  placeholder="Search student or sector"
                  className="min-w-40"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {filters}
              </div>
              {students
                .filter(
                  (s) =>
                    (selected < 0 || fleet[selected] === s.bus) &&
                    (s.name + s.bus.area)
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                )
                .map((s) => (
                  <div key={s.name} className="row border-t border-gray-100">
                    <b>{s.name}</b>
                    {s.bus.area} · Stop {s.stop}
                    <button
                      onClick={() => {
                        pick(fleet.indexOf(s.bus));
                        go(3);
                      }}
                    >
                      {s.bus.id} ↗
                    </button>
                  </div>
                ))}
              <p className="p-4">End of matching records</p>
            </section>
          )}
          {[0, 4, 5].includes(page) && (
            <div className="grid xl:grid-cols-[1.85fr_1fr] gap-5">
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
                    data={fleet.map((b) => ({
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
              download="EcoRoute.html"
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
