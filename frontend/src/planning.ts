import roads from "../../data/roads.json";
import replay from "../../data/replay.json";
// The server's plan for the demo day: a starting point offline.
import seed from "../../data/seed.json";
import type { Records } from "./records";
export { roads, replay };
export type Scenario = Pick<typeof replay.scenario,"demand"|"seats"|"times"|"traffic"|"limit">;
export type Route = number[][];
export type Plan = Route[];
export const legs: Record<string, number[][]> = replay.legs;
export const minute = (v: string) => +v.slice(0, 2) * 60 + +v.slice(3);
export function clock(seconds: number) {
  const n = Math.floor(seconds / 60) + 405;
  return [Math.floor(n / 60), n % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export function inputs(
  data: Records,
  traffic = 1,
  limit = 60,
  offline = -1,
  extra = 0,
) {
  const stops = roads.ids
    .slice(1)
    .map((id) => data.stops.find((s) => s.id === id)!);
  const demand = stops.map(
    (s) => data.pupils.filter((p) => !p.archived && p.stop === s.id).length,
  );
  for (let k = 0; k < extra; k++) demand[k % demand.length]++;
  return {
    demand,
    times: stops.map((s) => minute(s.time)),
    seats: data.buses.map((b, i) => (b.active && i !== offline ? Math.max(0,b.seats - 1) : 0)),
    traffic,
    limit,
  };
}
export function orders(data: Records, s: Scenario) {
  return data.buses.map((_, bus) =>
    data.stops
      .filter((o) => o.bus === bus)
      .sort((a, b) => minute(a.time) - minute(b.time))
      .map((o) => roads.ids.indexOf(o.id))
      .filter((i) => i > 0 && s.demand[i - 1]),
  );
}
export function load(path: number[], s: Scenario) {
  return path.reduce((sum, n) => sum + (s.demand[n - 1] || 0), 0);
}
/** Minutes a pickup may move from its usual time (daily plans use 10). */
export const span = (s: Scenario) =>
  (s as Scenario & { window?: number }).window ?? 25;
/** School starts at 08:00; buses arrive at least BUFFER minutes earlier. */
export const SCHOOL = "08:00";
export const BUFFER = 5;
/** Seconds after 06:45 by which buses reach school. */
export const bell = (s: Scenario) =>
  (((s as Scenario & { school?: number }).school ?? minute(SCHOOL)) - BUFFER - 405) * 60;
function travel(a: number, b: number, s: Scenario) {
  return Math.ceil(roads.t[a][b] * s.traffic) + (a ? 120 : 0);
}
export function schedule(path: number[], s: Scenario) {
  let t = bell(s);
  const result = [[0, t]];
  let next = 0;
  for (const n of [...path].reverse()) {
    t = Math.min(
      Math.min((s.times[n - 1] + span(s) - 405) * 60, bell(s)),
      t - travel(n, next, s),
    );
    result.unshift([n, t]);
    next = n;
  }
  return [[0, t - travel(0, next, s)], ...result];
}
export function distance(route: Route) {
  return (
    route
      .slice(1)
      .reduce((total, [n], j) => total + roads.d[route[j][0]][n], 0) / 1000
  );
}
export function check(plan: Plan, s: Scenario) {
  const seen = new Set<number>();
  for (const [i, route] of plan.entries()) {
    const end = route.at(-1)!,
      start = route[0];
    if (
      load(
        route.map((p) => p[0]),
        s,
      ) > s.seats[i]
    )
      return "Bus " + String(i + 1).padStart(2,"0") + " exceeds available seats.";
    if (end[1] > bell(s))
      return "Bus " + String(i + 1).padStart(2,"0") + " reaches school less than " + BUFFER + " min before " + SCHOOL + ".";
    if (start[1] < 0 || end[1] - start[1] > s.limit * 60)
      return "Bus " + String(i + 1).padStart(2,"0") + " exceeds its time limit.";
    for (let j = 1; j < route.length; j++) {
      const [n, t] = route[j],
        [prev, depart] = route[j - 1];
      if (t - depart < travel(prev, n, s)) return "Travel time conflict.";
      if (!n) continue;
      if (t > bell(s) || Math.abs(t - (s.times[n - 1] - 405) * 60) > span(s) * 60)
        return "Pickup window missed on Bus " + String(i + 1).padStart(2,"0") + ".";
      if (seen.has(n) || !s.demand[n - 1]) return "Unexpected pickup.";
      seen.add(n);
    }
  }
  return seen.size === s.demand.filter(Boolean).length
    ? ""
    : "Unassigned pickups.";
}
export function summary(plan: Plan, data: Records) {
  const km = plan.reduce((a, r) => a + distance(r), 0);
  const fuel = plan.reduce(
    (a, r, i) => a + distance(r) / data.buses[i].mileage,
    0,
  );
  return { km, fuel, co2: fuel * 2.68 };
}
// Local insertion search for offline changes. Keep each pickup group together.
export function local(s: Scenario, base: Plan) {
  const candidates = [base, replay.plan].filter((p) => !check(p, s));
  for (let round = 0; round < 12; round++) {
    const paths: number[][] = s.seats.map(() => []);
    const nodes = s.demand.map((_, j) => j + 1).filter((j) => s.demand[j - 1]);
    nodes.sort(
      (a, b) =>
        s.demand[b - 1] - s.demand[a - 1] ||
        ((a * 17 + round * 7) % 41) - ((b * 17 + round * 7) % 41),
    );
    for (const n of nodes) {
      let best = Infinity;
      let move: undefined | { bus: number; path: number[] };
      for (const [bus, path] of paths.entries()) {
        if (load([...path, n], s) > s.seats[bus]) continue;
        const old = distance(schedule(path, s));
        for (let j = 0; j <= path.length; j++) {
          const copy = path.slice();
          copy.splice(j, 0, n);
          const route = schedule(copy, s);
          if (
            route[0][1] < bell(s) - s.limit * 60 ||
            route.slice(1, -1).some(([k, t]) => t < (s.times[k - 1] - 405 - span(s)) * 60)
          )
            continue;
          const delta = distance(route) - old;
          if (delta < best) {
            best = delta;
            move = { bus, path: copy };
          }
        }
      }
      if (!move) break;
      paths[move.bus] = move.path;
    }
    const plan = paths.map((p) => schedule(p, s));
    if (!check(plan, s)) candidates.push(plan);
  }
  const cost = (p: Plan) => p.reduce((a, r) => a + distance(r), 0);
  if (!candidates.length)
    throw Error(
      "No feasible offline plan found. Try restoring a bus or easing traffic.",
    );
  return candidates.sort((a, b) => cost(a) - cost(b))[0];
}
/** Buses that leave the depot in a plan. */
export const used = (plan: Plan) => plan.filter((r) => r.length > 2).length;
/** Metres-equivalent charged per bus in service when consolidating routes. */
export const perBus = 15000;
/** True when one bus's route keeps its seats, trip limit and pickup windows. */
function fits(route: Route, seats: number, s: Scenario) {
  const start = route[0],
    end = route.at(-1)!;
  if (
    load(
      route.map((p) => p[0]),
      s,
    ) > seats
  )
    return false;
  if (start[1] < 0 || end[1] > bell(s) || end[1] - start[1] > s.limit * 60)
    return false;
  for (let j = 1; j < route.length; j++) {
    const [n, t] = route[j],
      [prev, depart] = route[j - 1];
    if (t - depart < travel(prev, n, s)) return false;
    if (n && (t > bell(s) || Math.abs(t - (s.times[n - 1] - 405) * 60) > span(s) * 60))
      return false;
  }
  return true;
}
/** Move each stop into the route where it adds the least distance. */
function insert(s: Scenario, paths: number[][], stops: number[]) {
  const next = paths.map((p) => p.slice());
  for (const n of stops.sort((a, b) => s.demand[b - 1] - s.demand[a - 1])) {
    let best = Infinity,
      move: undefined | { bus: number; path: number[] };
    for (const [bus, path] of next.entries()) {
      if (!s.seats[bus] || load([...path, n], s) > s.seats[bus]) continue;
      const old = distance(schedule(path, s));
      for (let j = 0; j <= path.length; j++) {
        const copy = path.slice();
        copy.splice(j, 0, n);
        const route = schedule(copy, s);
        if (!fits(route, s.seats[bus], s)) continue;
        const delta = distance(route) - old;
        if (delta < best) {
          best = delta;
          move = { bus, path: copy };
        }
      }
    }
    if (!move) return undefined;
    next[move.bus] = move.path;
  }
  const plan = next.map((p) => schedule(p, s));
  return check(plan, s) ? undefined : plan;
}
const paths = (plan: Plan) => plan.map((r) => r.slice(1, -1).map((p) => p[0]));
/**
 * Start from a plan that may no longer fit (students absent, a bus in
 * maintenance): drop empty stops and move stops off unavailable buses.
 */
function repair(s: Scenario, base: Plan) {
  const kept = paths(base).map((p, bus) =>
    s.seats[bus] ? p.filter((n) => s.demand[n - 1]) : [],
  );
  const placed = new Set(kept.flat());
  const loose = s.demand
    .map((_, j) => j + 1)
    .filter((n) => s.demand[n - 1] && !placed.has(n));
  return insert(s, kept, loose);
}
/** Relocate single stops to cheaper positions until nothing improves. */
function polish(s: Scenario, plan: Plan) {
  const cost = (p: Plan) => p.reduce((a, r) => a + distance(r), 0);
  let best = plan;
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const n of paths(best).flat()) {
      const without = paths(best).map((p) => p.filter((x) => x !== n));
      const next = insert(s, without, [n]);
      if (next && cost(next) < cost(best) - 1e-6 && used(next) <= used(best)) {
        best = next;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return best;
}
// Offline fleet reduction: greedily park the lightest bus while a feasible
// plan exists and distance plus per-bus cost improves. Parking first tries
// moving that bus's stops into the other routes, then a full rebuild.
export function lean(s: Scenario, base: Plan) {
  const score = (p: Plan) =>
    p.reduce((a, r) => a + distance(r), 0) * 1000 + perBus * used(p);
  const starts = [repair(s, base), repair(s, replay.plan), repair(s, seed.plan)];
  try {
    starts.push(local(s, base));
  } catch {}
  const ok = starts.filter((p): p is Plan => !!p);
  if (!ok.length) return local(s, base);
  let best = ok.map((p) => polish(s, p)).sort((a, b) => score(a) - score(b))[0],
    seats = s.seats.slice();
  for (let improved = true; improved;) {
    improved = false;
    const order = best
      .map((r, bus) => ({
        bus,
        load: load(
          r.map((p) => p[0]),
          s,
        ),
      }))
      .filter((o) => o.load)
      .sort((a, b) => a.load - b.load);
    for (const { bus } of order) {
      const trial = seats.map((n, i) => (i === bus ? 0 : n));
      const demand = s.demand.reduce((a, n) => a + n, 0);
      if (trial.reduce((a, n) => a + n, 0) < demand) continue;
      const reduced = { ...s, seats: trial };
      const tries = [
        insert(
          reduced,
          paths(best).map((p, i) => (i === bus ? [] : p)),
          paths(best)[bus],
        ),
      ];
      try {
        tries.push(local(reduced, best));
      } catch {}
      const plan = tries
        .filter((p): p is Plan => !!p && !check(p, s))
        .sort((a, b) => score(a) - score(b))[0];
      if (plan && score(polish(s, plan)) < score(best)) {
        best = polish(s, plan);
        seats = trial;
        improved = true;
        break;
      }
    }
  }
  return polish(s, best);
}
/**
 * Fewest-bus plan that keeps pickups as close to their usual time as
 * possible: try the scenario's window first, widen only if nothing fits.
 */
export function leanWithin(s: Scenario, base: Plan) {
  const first = span(s);
  let error: unknown;
  for (const window of [first, 15, 25].filter((w, i, a) => w >= first && a.indexOf(w) === i)) {
    try {
      return { plan: lean({ ...s, window } as Scenario, base), window };
    } catch (e) {
      error = e;
    }
  }
  throw error;
}
/** Straight-line walking metres between two road-matrix nodes. */
export function walk(a: number, b: number) {
  const [x1, y1] = roads.points[a],
    [x2, y2] = roads.points[b];
  return Math.hypot((y1 - y2) * 111000, (x1 - x2) * 105000);
}
export type Merge = {
  s: Scenario;
  /** For every node (index n - 1) the node its students now board at. */
  into: number[];
  stops: number;
  students: number;
  avg: number;
  max: number;
};
// Combine nearby pickups: busier stops absorb neighbours within `radius`
// metres while the combined group still fits the smallest bus in service.
// Fewer stops mean shorter loops and fewer boarding halts.
export function combine(s: Scenario, radius: number): Merge {
  const cap = Math.min(...s.seats.filter((n) => n > 0));
  const demand = s.demand.slice();
  const into = s.demand.map((_, i) => i + 1);
  const hubs = new Set<number>();
  const nodes = demand
    .map((_, i) => i + 1)
    .filter((n) => demand[n - 1])
    .sort((a, b) => demand[b - 1] - demand[a - 1] || a - b);
  for (const hub of nodes) {
    if (into[hub - 1] !== hub) continue;
    const near = nodes
      .filter(
        (j) =>
          j !== hub &&
          into[j - 1] === j &&
          !hubs.has(j) &&
          walk(hub, j) <= radius,
      )
      .sort((a, b) => walk(hub, a) - walk(hub, b));
    for (const j of near)
      if (demand[hub - 1] + demand[j - 1] <= cap) {
        demand[hub - 1] += demand[j - 1];
        demand[j - 1] = 0;
        into[j - 1] = hub;
        hubs.add(hub);
      }
  }
  let students = 0,
    total = 0,
    max = 0,
    stops = 0;
  into.forEach((hub, i) => {
    if (hub === i + 1) return;
    const m = walk(hub, i + 1),
      n = s.demand[i];
    stops++;
    students += n;
    total += m * n;
    max = Math.max(max, m);
  });
  return {
    s: { ...s, demand },
    into,
    stops,
    students,
    avg: students ? total / students : 0,
    max,
  };
}

/** Exchange stops even when neither full bus could take another group first.
 * Then minimize diesel over all feasible assignments of loops to vehicles.
 */
export function refine(plan: Plan, s: Scenario, mileage: number[]): Plan {
  if (check(plan, s)) return plan;
  const loops = plan.slice();
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    const stops = paths(loops);
    for (let i = 0; i < loops.length; i++)
      for (let j = i; j < loops.length; j++) {
        const a = stops[i],
          b = stops[j];
        for (let x = 0; x < a.length; x++)
          for (let y = i === j ? x + 1 : 0; y < b.length; y++) {
            [a[x], b[y]] = [b[y], a[x]];
            const u = schedule(a, s),
              v = schedule(b, s);
            if (
              distance(u) + distance(v) <
                distance(loops[i]) + distance(loops[j]) - 1e-6 &&
              fits(u, s.seats[i], s) &&
              fits(v, s.seats[j], s)
            ) {
              loops[i] = u;
              loops[j] = v;
              changed = true;
            } else [a[x], b[y]] = [b[y], a[x]];
          }
      }
    if (!changed) break;
  }
  // Ten vehicles give at most 1,024 subsets. Keep the original assignment on ties.
  const active = loops
    .map((r, i) => ({
      i,
      km: distance(r),
      riders: load(
        r.map(([n]) => n),
        s,
      ),
    }))
    .filter((o) => o.riders);
  const memo = new Map<number, { fuel: number; buses: number[] }>();
  function assign(k: number, mask: number): { fuel: number; buses: number[] } {
    if (k === active.length) return { fuel: 0, buses: [] };
    const cached = memo.get(mask);
    if (cached) return cached;
    const { i, km, riders } = active[k];
    let best = { fuel: Infinity, buses: [] as number[] };
    for (let offset = 0; offset < s.seats.length; offset++) {
      const bus = (i + offset) % s.seats.length;
      if (mask & (1 << bus) || riders > s.seats[bus]) continue;
      const rest = assign(k + 1, mask | (1 << bus));
      const fuel = km / mileage[bus] + rest.fuel;
      if (fuel < best.fuel - 1e-8) best = { fuel, buses: [bus, ...rest.buses] };
    }
    memo.set(mask, best);
    return best;
  }
  const result = loops.map(() => schedule([], s));
  assign(0, 0).buses.forEach((bus, k) => {
    result[bus] = loops[active[k].i];
  });
  const fuel = (p: Plan) =>
    p.reduce((sum, r, i) => sum + distance(r) / mileage[i], 0);
  return !check(result, s) && fuel(result) < fuel(plan) - 1e-8 ? result : plan;
}
