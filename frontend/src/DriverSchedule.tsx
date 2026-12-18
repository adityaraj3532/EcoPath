import { useState, useEffect, useMemo } from "react";
import { pickupClock, WINDOW, type State } from "./dispatch";
import { useLive } from "./Portals";
import { useTomorrow } from "./Plan";
import {
  check,
  clock,
  inputs,
  lean,
  load,
  orders,
  perBus,
  roads,
  schedule,
} from "./planning";
import type { Records } from "./records";

type Duty = {
  status: string;
  riders: number;
  stops: { id: number; name: string; time: string }[];
};
export type DriverPlan = {
  date: string;
  published: boolean;
  duties: Duty[];
  problem: boolean;
  session: boolean;
};

function dutiesFor(
  data: Records,
  live: State | undefined,
  down: number[],
  date: string,
): DriverPlan {
  const published = live?.date === date && live.published;
  const buses = data.buses.map((b, i) => ({
    ...b,
    active: live ? live.fleet[i].seats > 0 : b.active,
    seats: live?.fleet[i].seats ?? b.seats,
  }));
  const base = { date, published, session: !!live };
  const empty = (status: string): Duty => ({ status, riders: 0, stops: [] });
  const idle = (i: number) =>
    empty(buses[i].active ? "Standby" : "Maintenance");
  const failed = () => ({
    ...base,
    problem: true,
    duties: buses.map((b, i) => (b.active ? empty("Pending") : idle(i))),
  });
  if (live && live.date === date) {
    if (!live.published) return failed();
    return {
      ...base,
      problem: false,
      duties: live.routes.map((stops, i) =>
        stops.length
          ? { status: "Running", riders: live.fleet[i].riders, stops }
          : idle(i),
      ),
    };
  }
  // Rebuild tomorrow from the roster, excluding only dated absence reports.
  // Today's boarded/absent status must not carry forward.
  down.forEach((i) => {
    if (buses[i]) buses[i].active = false;
  });
  const roster = {
    buses,
    stops: live?.stops ?? data.stops,
    pupils: live
      ? live.pupils
          .filter((p) => p.absence_date !== date)
          .map((p) => ({ ...p, archived: false }))
      : data.pupils,
  };
  try {
    const sc = { ...inputs(roster), window: WINDOW, vehicle_cost: perBus };
    if (live?.usual)
      sc.times = roads.ids.slice(1).map((id, i) => {
        const t = live.usual?.[id];
        return t
          ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
          : sc.times[i];
      });
    if (
      sc.demand.reduce((a, b) => a + b, 0) !==
      roster.pupils.filter((p) => !p.archived).length
    )
      return failed();
    if (!sc.demand.some(Boolean))
      return { ...base, problem: false, duties: buses.map((_, i) => idle(i)) };
    const current = orders(roster, sc).map((path) => schedule(path, sc));
    const plan = lean(sc, current);
    if (check(plan, sc)) return failed();
    return {
      ...base,
      problem: false,
      duties: plan.map((path, i) => {
        if (path.length <= 2) return idle(i);
        const stops = path.slice(1, -1).map(([n, t]) => {
          const stop = roster.stops.find((o) => o.id === roads.ids[n])!;
          return { id: stop.id, name: stop.name, time: clock(t) };
        });
        return {
          status: "Running",
          riders: load(
            path.map(([n]) => n),
            sc,
          ),
          stops,
        };
      }),
    };
  } catch {
    return failed();
  }
}

export function useDriverPlan(data: Records, scope: string) {
  const live = useLive(scope);
  const [settings] = useTomorrow();
  const [nextDate, setDate] = useState(() => pickupClock().nextDate);
  useEffect(() => {
    const timer = setInterval(() => setDate(pickupClock().nextDate), 10000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(
    () => dutiesFor(data, live, settings.down, live?.nextDate ?? nextDate),
    [data, live, settings, nextDate],
  );
}
