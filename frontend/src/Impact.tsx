import { useMemo, useState } from "react";
import { initial } from "./records";
import {
  inputs,
  orders,
  schedule,
  check,
  lean,
  refine,
  summary,
  used,
  perBus,
} from "./planning";
import { WINDOW } from "./dispatch";

// Use a reproducible, nested sample. Both plans transport exactly the same riders.
function compare(percent: number) {
  const total = initial.pupils.length;
  const count = Math.round((total * percent) / 100);
  const pupils = initial.pupils.filter((_, i) => (i * 97 + 13) % total < count);
  const data = { ...initial, pupils };
  const scenario = { ...inputs(data), window: WINDOW, vehicle_cost: perBus };
  const original = orders(data, scenario).map((p) => schedule(p, scenario));
  if (check(original, scenario)) return;
  try {
    const candidate = refine(
      lean(scenario, original),
      scenario,
      data.buses.map((b) => b.mileage),
    );
    if (check(candidate, scenario)) return;
    const a = summary(original, data),
      b = summary(candidate, data);
    return {
      count,
      a,
      b,
      from: used(original),
      to: used(candidate),
      stops: scenario.demand.filter(Boolean).length,
    };
  } catch {
    return;
  }
}

export function Impact({ price }: { price: number }) {
  const [percent, set] = useState(100);
  const result = useMemo(() => compare(percent), [percent]);
  const liters = result ? result.a.fuel - result.b.fuel : 0;
  const money = (v: number) =>
    "₹" + Math.round(v * price).toLocaleString("en-IN");
  return (
    <section className="panel p-5 grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="eyebrow">Kalyan · Attendance simulation</span>
          <h2 className="text-xl font-bold">
            Original fleet vs optimized routes
          </h2>
        </div>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Simulated attendance"
        >
          {[100, 80, 60, 40].map((n) => (
            <button
              key={n}
              aria-pressed={percent === n}
              onClick={() => set(n)}
              className={
                percent === n ? "action" : "px-3 py-2 rounded-xl border"
              }
            >
              {n}%
            </button>
          ))}
        </div>
      </div>
      {!result ? (
        <p>No feasible comparison for this attendance.</p>
      ) : (
        <div aria-live="polite" className="grid gap-4">
          <p>
            {result.count} of {initial.pupils.length} students · {result.stops} stops · Same riders
            on both plans · Free-flow traffic
          </p>
          <div className="grid md:grid-cols-2 gap-5 items-center">
            <div className="grid gap-3">
              {[result.a, result.b].map((r, i) => (
                <div key={i}>
                  <div className="flex flex-wrap justify-between gap-1 text-sm mb-2">
                    <b>
                      {i ? "Optimized" : "Original"} ·{" "}
                      {i ? result.to : result.from} buses
                    </b>
                    <span>
                      {r.km.toFixed(1)} km · {r.fuel.toFixed(2)} L
                    </span>
                  </div>
                  <div
                    className="h-3 rounded-full"
                    style={{ background: "var(--surface2)" }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width:
                          (100 * r.fuel) /
                            Math.max(result.a.fuel, result.b.fuel) +
                          "%",
                        background: i ? "var(--accent)" : "#8592b2",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div
              className="p-4 rounded-2xl"
              style={{ background: "var(--accent-soft)" }}
            >
              <strong
                className="text-3xl"
                style={{ color: "var(--accent-text)" }}
              >
                {((100 * Math.abs(liters)) / result.a.fuel).toFixed(1)}%{" "}
                {liters >= 0 ? "less" : "more"} diesel
              </strong>
              <p className="mt-1">
                {Math.abs(liters).toFixed(2)} L · {money(Math.abs(liters))} ·{" "}
                {Math.abs(result.a.co2 - result.b.co2).toFixed(2)} kg CO₂{" "}
                {liters >= 0 ? "saved" : "extra"} per morning
              </p>
            </div>
          </div>
          <div>
            <strong>
              If repeated for 220 mornings · {money(Math.abs(liters) * 220)}{" "}
              {liters >= 0 ? "saved" : "extra"} ·{" "}
              {Math.round(Math.abs(result.a.co2 - result.b.co2) * 220)} kg CO₂{" "}
              {liters >= 0 ? "avoided" : "added"}
            </strong>
            <p className="text-sm">
              Estimates at ₹{price}/L using the original demo routes. Pickup
              changes within ±{WINDOW} min, planned arrival by 7:55 AM.
              Simulation only. Your saved schedule stays unchanged.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
