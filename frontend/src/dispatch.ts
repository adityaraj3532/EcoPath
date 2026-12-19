import {
  distance,
  roads,
  schedule,
  clock,
  minute,
  lean,
  check,
  perBus,
  type Plan,
} from "./planning";
import type { Records } from "./records";
export type Stop = Records["stops"][number];
export type Role = "admin" | "student" | "parent" | "driver";
export type Child = Omit<Records["pupils"][number], "archived"> & {
  present: boolean;
  status: string;
  events: { text: string; at: number }[];
  drop?: number;
  custom_drop?: boolean;
  beforeMerge?: number;
  last_review?: { text: string; date: string };
  stopTime?: string;
  dropTime?: string;
  footprint?: number;
  /** Set while a parent has cancelled today's ride. */
  cancelled?: boolean;
  leaves?: Record<string, "Admin" | "Parent">;
  request?: {
    uid: string;
    stage: string;
    preferred?: string;
    origin: string;
    target: string;
    name: string;
    grade: string;
    note: string;
    stop: number;
  };
};
export type GPS = {
  lat: number;
  lng: number;
  at: number;
  simulated?: boolean;
  accuracy?: number | null;
};
export type BusStatus = "Scheduled" | "On route" | "Scheduled later";
export type BusInfo = {
  id: number;
  number: string;
  driver: string;
  phone: string;
  seats: number;
  status: string;
  departs: string;
  trip: string;
  delay: number;
  stops: number;
  done: number;
  riders: number;
  onboard: number;
};
export type RouteStop = Stop & {
  done: boolean;
  waiting: number;
  boarded: number;
};
export type State = {
  originalStops?: Stop[];
  schoolMode?: boolean;
  role: Role;
  trips: string[];
  delays: number[];
  audit: { at: number; text: string; child?: number }[];
  drop: string;
  metrics: {
    capacity: number;
    available: number;
    onboard: number;
    delay: number;
    trip: string;
    segments: { name: string; available: number }[];
  };
  date: string;
  nextDate: string;
  cutoffClosed: boolean;
  id: number;
  pupils: Child[];
  stops: Stop[];
  drivers: string[];
  buses: Records["buses"];
  version: number;
  published: boolean;
  gps: Record<string, GPS>;
  child: Child;
  stop: Stop;
  driver: string;
  choices: (Stop & { available: number })[];
  bus: BusInfo;
  route: RouteStop[];
  fleet: BusInfo[];
  routes: RouteStop[][];
  /** Admin only: today's published plan and each stop's usual time. */
  plan?: Plan | null;
  usual?: Record<string, string>;
  replanned?: {
    at: number;
    reason: string;
    buses: number;
    window: number;
  } | null;
  /** Driver only: the latest schedule notice for this bus. */
  notice?: { at: number; text: string } | null;
  key?: string;
  token?: string;
};
export function absentOn(p: Child, date: string, activeDate: string) {
  return date === activeDate
    ? !p.present || p.status === "Absent" || !!p.cancelled
    : !!p.leaves?.[date];
}

export const offline =
  location.protocol === "file:" ||
  new URLSearchParams(location.search).get("standalone") === "1";
export const label = (i: number) => "Bus " + String(i + 1).padStart(2, "0");
export type Action = {
  pickup_date?: string;
  action: string;
  seats?: number;
  target?: string;
  preferred?: string;
  decision?: string;
  request_id?: string;
  checked?: boolean;
  delay?: number;
  ids?: number[];
  id?: number;
  version?: number;
  present?: boolean;
  role?: Role;
  stops?: Stop[];
  plan?: number[][][];
  status?: string;
  stop?: number;
  note?: string;
  name?: string;
  grade?: string;
  simulated?: boolean;
  accuracy?: number;
  lat?: number;
  lng?: number;
  bus_status?: BusStatus;
  departs?: string;
  /** adopt: pupils moved to a combined stop, buses parked for maintenance. */
  reset?: boolean;
  moves?: [number, number][];
  down?: number[];
};
const api = "/api/v1/dispatch";
class AccessExpired extends Error {}
let schoolToken: (() => Promise<string>) | undefined;
export function setSchoolToken(getToken?: () => Promise<string>) {
  schoolToken = getToken;
}
export async function planningHeaders(): Promise<Record<string,string>> {
  const bearer = await schoolToken?.();
  return {"Content-Type":"application/json", ...(bearer ? {Authorization:"Bearer "+bearer} : {})};
}
async function send(token: string, body?: object) {
  const headers: Record<string,string> = {"Content-Type":"application/json", "X-Dispatch": token};
  if (token==="school" || (!token && schoolToken)) {
    const bearer = await schoolToken?.();
    if (!bearer) throw Error("Sign in again to access school dispatch.");
    headers.Authorization = "Bearer " + bearer;
  }
  const res = await fetch(api + (token && body ? "/action" : ""), {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const detail = (await res.json()).detail;
    if (res.status === 403) throw new AccessExpired(detail);
    throw Error(
      typeof detail === "string" ? detail : "Check the submitted fields.",
    );
  }
  return (await res.json()) as State;
}
// Offline mode is a single-tab rehearsal. Device GPS stays in this tab.
type Drill = State & {
  phones: string[];
  status: string[];
  departs: string[];
  done: number[][];
  planned: number[][];
  usual: Record<string, string>;
  failed?: number;
  notices: ({ at: number; text: string } | null)[];
};
let drill: Drill | undefined;
/** Daily plans keep each pickup within this many minutes of its usual time. */
export const WINDOW = 10;
// Offline twin of the server's automatic re-plan: fewest buses for the
// students still riding, pickups near their usual time.
function replan(d: Drill, reason: string) {
  if (d.trips.some((x) => x !== "Ready") || d.failed === d.version) return;
  const rides = (p: Child) => p.present && p.status !== "Absent";
  const ids = roads.ids.slice(1);
  const demand = ids.map(
    (id) => d.pupils.filter((p) => rides(p) && p.stop === id).length,
  );
  if (demand.reduce((a, b) => a + b, 0) !== d.pupils.filter(rides).length) {
    d.audit.unshift({
      text: "Unmapped pickup needs admin review",
      at: Date.now(),
    });
    return;
  }
  const s = {
    demand,
    times: ids.map((id) => minute(d.usual[id] ?? "07:20")),
    seats: d.buses.map((b) => (b.active ? Math.max(0, b.seats - 1) : 0)),
    traffic: 1,
    limit: 60,
    vehicle_cost: perBus,
    window: WINDOW,
  };
  const current = d.buses.map((_, bus) =>
    schedule(
      d.stops
        .filter((o) => o.bus === bus)
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((o) => roads.ids.indexOf(o.id))
        .filter((n) => n > 0 && demand[n - 1]),
      s,
    ),
  );
  let plan: Plan, window: number;
  try {
    window = WINDOW;
    plan = demand.some(Boolean)
      ? lean(s, current)
      : d.buses.map(() => [
          [0, 0],
          [0, 0],
        ]);
    const problem = check(plan, s);
    if (problem) throw Error(problem);
  } catch (e) {
    d.failed = d.version;
    d.audit.unshift({ text: "Automatic re-plan failed: " + e, at: Date.now() });
    return;
  }
  const at = Date.now();
  const before = new Map(d.stops.map((o) => [o.id, o.bus + " " + o.time]));
  plan.forEach((path, bus) => {
    path.slice(1, -1).forEach(([n, t]) => {
      const stop = d.stops.find((o) => o.id === roads.ids[n]);
      if (stop) Object.assign(stop, { bus, time: clock(t) });
    });
    d.planned[bus] = path.slice(1, -1).map(([n]) => roads.ids[n]);
    d.done[bus] = [];
    if (d.buses[bus].active)
      d.status[bus] = path.length > 2 ? "Scheduled" : "Not needed today";
  });
  d.pupils.filter(rides).forEach((p) => {
    const o = d.stops.find((v) => v.id === p.stop)!;
    const group = d.pupils.filter(
      (q) => rides(q) && d.stops.find((v) => v.id === q.stop)!.bus === o.bus,
    ).length;
    p.footprint =
      (distance(plan[o.bus]) * 2.68) / d.buses[o.bus].mileage / group;
    if (!d.plan || before.get(o.id) !== o.bus + " " + o.time)
      p.events.unshift({
        at,
        text: label(o.bus) + " assigned · " + o.time + " · " + o.name,
      });
  });
  const buses = plan.filter((r) => r.length > 2).length;
  d.plan = plan;
  d.published = true;
  d.version++;
  d.replanned = { at, reason, buses, window };
  d.audit.unshift({
    text:
      "Routes re-planned automatically · " +
      reason +
      " · " +
      buses +
      " buses · pickups within " +
      window +
      " min",
    at,
  });
}
export function pickupClock() {
  const india = new Date(Date.now() + 330 * 60000);
  const cutoffClosed = india.getUTCHours() >= 22;
  const nextDate = new Date(+india + 86400000).toISOString().slice(0, 10);
  return {
    date: cutoffClosed ? nextDate : india.toISOString().slice(0, 10),
    nextDate,
    cutoffClosed,
  };
}

function advance(d: Drill) {
  const clock = pickupClock();
  const changed = clock.date > d.date;
  Object.assign(d, clock);
  if (!changed) return;
  Object.assign(d, {
    gps: {},
    trips: Array(10).fill("Ready"),
    delays: Array(10).fill(0),
    departs: Array(10).fill(""),
    done: d.buses.map(() => []),
    planned: d.buses.map(() => []),
    plan: null,
    published: false,
    replanned: null,
    version: d.version + 1,
  });
  for (const p of d.pupils) {
    p.present = true;
    p.events = [];
    p.status = "Waiting";
    delete p.cancelled;
    delete p.footprint;
    const source = p.leaves?.[d.date];
    if (source) {
      if (source === "Parent") p.cancelled = true;
      p.status = "Absent";
      p.events.push({
        text: source + " reported absence for " + d.date,
        at: Date.now(),
      });
    }
    for (const date of Object.keys(p.leaves ?? {}))
      if (date <= d.date) delete p.leaves![date];
  }
  replan(d, "10 PM schedule · " + d.date);
  const at = Date.now();
  d.notices = d.planned.map((ids, i) => {
    const first = d.stops.find((o) => o.id === ids[0]);
    return {
      at,
      text:
        d.date +
        " · " +
        label(i) +
        " · " +
        (!d.published
          ? "Awaiting admin review"
          : first
            ? "First pickup " + first.time
            : "No pickups"),
    };
  });
  for (const p of d.pupils.filter((p) => !p.cancelled)) {
    const o = d.stops.find((o) => o.id === p.stop)!;
    p.events.unshift({
      at,
      text:
        "New schedule from school · " +
        d.date +
        " · " +
        (d.published
          ? label(o.bus) + " · " + o.time + " · " + o.name
          : "Awaiting admin review"),
    });
  }
}

export async function start(data: Records) {
  const pupils = data.pupils.filter((p) => !p.archived),
    drivers = data.buses.map((b) => b.driver);
  if (!offline)
    return send("", {
      reserve: 1,
      pupils,
      drivers,
      phones: data.buses.map((b) => b.phone ?? ""),
      mileage: data.buses.map((b) => b.mileage),
      stops: data.stops,
      seats: data.buses.map((b) => (b.active ? b.seats : 0)),
    });
  drill = {
    key: "admin",
    buses: data.buses,
    role: "admin",
    ...pickupClock(),
    drivers,
    pupils: pupils.map((p) => ({
      ...p,
      drop: p.stop,
      // Everyone rides unless a parent reports an absence.
      present: true,
      status: "Waiting",
      events: [],
    })),
    stops: data.stops,
    originalStops: structuredClone(data.stops),
    version: 0,
    trips: Array(10).fill("Ready"),
    delays: Array(10).fill(0),
    audit: [],
    published: false,
    gps: {},
    phones: data.buses.map((b) => b.phone ?? ""),
    status: data.buses.map((b) => (b.active ? "Scheduled" : "Not in service")),
    departs: Array(10).fill(""),
    done: Array.from({ length: 10 }, () => []),
    planned: Array.from({ length: 10 }, () => []),
    usual: Object.fromEntries(data.stops.map((o) => [o.id, o.time])),
    plan: null,
    replanned: null,
    notices: Array(10).fill(null),
  } as unknown as Drill;
  drill.stops = structuredClone(drill.stops);
  replan(drill, "daily plan");
  return structuredClone(drill);
}
export async function dispatch(key: string, c?: Action): Promise<State> {
  if (!offline) return send(key, c);
  if (!drill) throw Error("Start a new attendance session.");
  advance(drill);
  const d = drill,
    [kind, code] = key.split("/"),
    role = kind as Role,
    id = +code;
  const child = d.pupils.find((p) => p.id === (c?.id ?? id))!;
  const at = Date.now();
  function log(p: Child, text: string) {
    p.events.unshift({ at, text });
  }
  const assigned = (p: Child) => d.stops.find((s) => s.id === p.stop)!.bus;
  const group = (bus: number) =>
    d.pupils.filter((p) => p.present && assigned(p) === bus);
  const routed = (p: Child) => p.present && p.status !== "Absent";
  const routeStops = (bus: number) => {
    const used = d.published
      ? d.planned[bus]
      : group(bus)
          .filter(routed)
          .map((p) => p.stop);
    return d.stops
      .filter((o) => o.bus === bus && used.includes(o.id))
      .sort((a, b) => a.time.localeCompare(b.time));
  };
  const info = (bus: number): BusInfo => ({
    id: bus,
    number: label(bus),
    driver: d.drivers[bus],
    phone: d.phones[bus],
    seats: d.buses[bus].active ? d.buses[bus].seats : 0,
    status: d.status[bus],
    departs: d.departs[bus],
    trip: d.trips[bus],
    delay: d.delays[bus],
    stops: routeStops(bus).length,
    done: d.done[bus].length,
    riders: group(bus).filter((p) => p.status !== "Absent").length,
    onboard: group(bus).filter((p) => p.status === "Boarded").length,
  });
  const route = (bus: number): RouteStop[] =>
    routeStops(bus).map((o) => ({
      ...o,
      done: d.done[bus].includes(o.id),
      waiting: group(bus).filter(
        (p) => p.stop === o.id && p.status === "Waiting",
      ).length,
      boarded: group(bus).filter(
        (p) =>
          p.stop === o.id &&
          ["Boarded", "Arrived at school"].includes(p.status),
      ).length,
    }));
  if (
    c &&
    ["mark", "publish", "adopt"].includes(c.action) &&
    d.trips.some((x) => x !== "Ready")
  )
    throw Error("Trip started");
  if (
    c &&
    ["ride", "end", "report", "stopdone", "gps"].includes(c.action) &&
    d.trips[id] !== "Active"
  )
    throw Error("Trip inactive");
  if (c)
    switch (c.action) {
      case "close":
        drill = undefined;
        return d;
      case "invite":
        return { ...d, token: c.role + "/" + c.id };
      case "attendance": {
        const p = d.pupils.find(p => p.id === c.id);
        if (!p || role !== "admin" || c.version !== d.version)
          throw Error("Refresh attendance and retry.");
        if (c.pickup_date === d.date) {
          if (d.trips.some(t => t !== "Ready")) throw Error("Trip started");
          p.present = true;
          p.status = c.present ? "Waiting" : "Absent";
          delete p.cancelled;
          d.version++;
          d.published = false;
          replan(d, "attendance changed");
        } else {
          if (!c.pickup_date || c.pickup_date <= d.date) throw Error("Invalid pickup date");
          p.leaves ??= {};
          if (c.present) delete p.leaves[c.pickup_date];
          else p.leaves[c.pickup_date] = "Admin";
        }
        const text = "Admin marked " + (c.present ? "present" : "absent") + " for " + c.pickup_date;
        log(p, text);
        d.audit.unshift({child:p.id, text, at});
        break;
      }
      case "mark":
        d.pupils
          .filter((p) => c.ids?.includes(p.id))
          .forEach((p) => {
            if (p.present !== !!c.present) {
              p.status = "Waiting";
              delete p.cancelled;
            }
            p.present = !!c.present;
            log(p, p.present ? "Present" : "Absent");
          });
        d.version++;
        d.published = false;
        replan(d, "attendance changed");
        break;
      case "publish":
        d.stops = c.stops!;
        d.version++;
        d.published = true;
        if (c.plan) d.plan = c.plan;
        c.plan?.forEach((path, bus) => {
          d.planned[bus] = path.slice(1, -1).map(([n]) => roads.ids[n]);
          d.done[bus] = [];
          if (d.buses[bus].active && d.trips[bus] === "Ready")
            d.status[bus] = path.length > 2 ? "Scheduled" : "Not needed today";
        });
        d.pupils.filter(routed).forEach((p) => {
          const s = d.stops.find((v) => v.id === p.stop)!;
          if (c.plan)
            p.footprint =
              (distance(c.plan[s.bus]) * 2.68) /
              d.buses[s.bus].mileage /
              group(s.bus).length;
          log(p, label(s.bus) + " assigned · " + s.time);
        });
        break;
      case "adopt": {
        // Offline twin of the server's adopt: the admin applied a schedule.
        if (c.version !== d.version)
          throw Error(
            "A parent changed attendance. The plan was refreshed: apply again.",
          );
        const plan = c.plan!,
          down = c.down ?? [];
        const before = new Map(
          d.pupils.map((p) => {
            const o = d.stops.find((v) => v.id === p.stop)!;
            return [p.id, [o.bus, o.time] as const];
          }),
        );
        for (const [k, stop] of c.moves ?? []) {
          const p = d.pupils.find((q) => q.id === k);
          if (p) {
            if (c.reset) delete p.beforeMerge;
            else p.beforeMerge ??= p.stop;
            if (!p.custom_drop && p.drop === p.stop) p.drop = stop;
            p.stop = stop;
          }
        }
        d.buses = structuredClone(d.buses);
        down.forEach((bus) => {
          d.buses[bus].active = false;
          d.status[bus] = "In maintenance";
        });
        plan.forEach((path, bus) => {
          path.slice(1, -1).forEach(([n, t]) => {
            const stop = d.stops.find((o) => o.id === roads.ids[n]);
            if (stop) {
              Object.assign(stop, { bus, time: clock(t) });
              d.usual[stop.id] = stop.time;
            }
          });
          d.planned[bus] = path.slice(1, -1).map(([n]) => roads.ids[n]);
          d.done[bus] = [];
          if (d.buses[bus].active)
            d.status[bus] = path.length > 2 ? "Scheduled" : "Not needed today";
        });
        // Every stop has its new bus now, so rider counts are final.
        plan.forEach((path, bus) => {
          const first =
            path.length > 2 &&
            d.stops.find((o) => o.id === roads.ids[path[1][0]]);
          d.notices[bus] = {
            at,
            text: down.includes(bus)
              ? "Your bus is in maintenance. No route today."
              : !first
                ? "New schedule from school: your bus is not needed today."
                : "New schedule from school · " +
                  (path.length - 2) +
                  " stops · " +
                  group(bus).filter(routed).length +
                  " riders · first pickup " +
                  first.time,
          };
        });
        d.pupils.filter(routed).forEach((p) => {
          const o = d.stops.find((v) => v.id === p.stop)!;
          const [bus, time] = before.get(p.id)!;
          p.footprint =
            (distance(plan[o.bus]) * 2.68) /
            d.buses[o.bus].mileage /
            group(o.bus).filter(routed).length;
          log(
            p,
            "New schedule from school · " +
              label(o.bus) +
              " · " +
              o.time +
              " · " +
              o.name +
              " · " +
              (bus === o.bus && time === o.time
                ? "no change to bus or time"
                : "was " + label(bus) + " at " + time),
          );
        });
        const buses = plan.filter((r) => r.length > 2).length;
        d.plan = plan;
        d.published = true;
        d.version++;
        d.replanned = {
          at,
          reason: c.reset ? "optimization reset" : "schedule applied by admin",
          buses,
          window: WINDOW,
        };
        d.audit.unshift({
          text:
            "Schedule applied by admin · " +
            buses +
            " buses · all portals updated",
          at,
        });
        break;
      }
      case "submit":
        if (child.request) throw Error("Request pending");
        if (role === "student" && !c.note?.trim())
          throw Error("Enter a reason");
        child.request = {
          preferred: c.preferred,
          uid: String(at),
          name: c.name!,
          grade: c.grade!,
          stop: c.stop!,
          note: c.note!,
          origin: role,
          target: c.target!,
          stage: "school",
        };
        log(
          child,
          role +
            " requested " +
            c.target +
            " · awaiting " +
            child.request.stage,
        );
        break;
      case "review": {
        const req = child.request;
        if (
          !req ||
          req.uid !== c.request_id ||
          role !== "admin" ||
          req.stage !== "school"
        )
          throw Error("Invalid approval stage");
        if (c.decision === "reject") {
          if (!c.note) throw Error("Provide a reason");
          delete child.request;
        } else {
          if (!c.checked || d.trips.some((x) => x !== "Ready"))
            throw Error("Review before starting trips");
          const bus = d.stops.find((o) => o.id === req.stop)!.bus;
          const field = req.target === "pickup" ? "stop" : "drop";
          if (
            d.pupils.filter(
              (p) =>
                p !== child &&
                d.stops.find((o) => o.id === p[field])?.bus === bus,
            ).length >= d.buses[bus].seats - 1
          )
            throw Error("No available seats for that stop.");
          child[field === "stop" ? "stopTime" : "dropTime"] = req.preferred;
          if (req.target === "pickup") {
            delete child.beforeMerge;
            child.stop = req.stop;
            d.version++;
            d.published = false;
            replan(d, "pickup changed");
          } else {
            child.drop = req.stop;
            child.custom_drop = true;
          }
          child.name = req.name;
          child.grade = req.grade;
          delete child.request;
        }
        const text = c.decision === "reject"
          ? "Admin rejected " + req.target + ": " + c.note
          : "School approved " + req.target + " · " + d.stops.find(o => o.id === req.stop)?.name
            + (req.preferred ? " · preferred " + req.preferred : "");
        child.last_review = { text, date: d.date };
        log(child, text);
        d.audit.unshift({ child: child.id, text: child.events[0].text, at });
        break;
      }
      case "begin":
        if (!d.published || !group(id).length) throw Error("Publish first");
        d.trips[id] = "Active";
        d.status[id] = "On route";
        d.done[id] = [];
        group(id).forEach((p) => log(p, "Trip started"));
        break;
      case "end":
        if (group(id).some((p) => ["Waiting", "Boarded"].includes(p.status)))
          throw Error("Account for every passenger first");
        delete d.gps[id];
        d.trips[id] = "Completed";
        d.status[id] = "Completed";
        group(id).forEach((p) => log(p, "Trip completed"));
        break;
      case "report":
        d.delays[id] = c.delay!;
        group(id).forEach((p) => log(p, c.note + " · " + c.delay + " min"));
        break;
      case "gps": {
        const previous = d.gps[id];
        const fix: GPS = {
          simulated: !!c.simulated,
          accuracy: c.accuracy,
          lat: c.lat!,
          lng: c.lng!,
          at,
        };
        d.gps[id] = fix;
        const stop = routeStops(id).find((o) => !d.done[id].includes(o.id));
        if (
          !stop ||
          !previous ||
          at - previous.at < 3000 ||
          at - previous.at > 15000
        )
          break;
        const index = roads.ids.indexOf(stop.id);
        if (index <= 0) break;
        const [x, y] = roads.points[index];
        const nearby = (point: GPS) =>
          !point.simulated &&
          point.accuracy != null &&
          point.accuracy <= 30 &&
          Math.hypot((point.lng - x) * 105000, (point.lat - y) * 111000) <= 50;
        if (nearby(previous) && nearby(fix)) {
          d.done[id].push(stop.id);
          group(id)
            .filter((p) => p.stop === stop.id)
            .forEach((p) =>
              log(p, label(id) + " reached " + stop.name + " · GPS"),
            );
        }
        break;
      }
      case "stop":
        delete d.gps[id];
        break;
      case "ride":
        child.status = c.status!;
        log(child, c.status!);
        break;
      case "cancel": {
        const date = c.pickup_date;
        if (role !== "parent" || !date || date <= d.date)
          throw Error("Changes close at 10 PM IST the night before pickup.");
        const p = d.pupils.find((p) => p.id === id)!;
        p.leaves ??= {};
        if (c.status === "Absent") p.leaves[date] = "Parent";
        else delete p.leaves[date];
        log(p, (p.leaves[date] ? "Parent reported absence for " : "Parent withdrew absence for ") + date);
        d.audit.unshift({ child: id, text: p.events[0].text, at });
        break;
      }
      case "busstatus": {
        const bus = c.id!;
        if (d.trips[bus] === "Completed")
          throw Error("Trip already completed.");
        d.status[bus] = c.bus_status!;
        d.departs[bus] = c.departs ?? "";
        const text =
          label(bus) +
          " · " +
          c.bus_status +
          (c.departs ? " · departs " + c.departs : "");
        group(bus).forEach((p) => log(p, text));
        d.audit.unshift({ text, at });
        break;
      }
      case "stopdone": {
        const stop = routeStops(id).find((o) => o.id === c.stop);
        if (!stop) throw Error("Stop is not on this bus route.");
        if (c.status === "Completed") {
          if (!d.done[id].includes(stop.id)) d.done[id].push(stop.id);
          group(id)
            .filter((p) => p.stop === stop.id)
            .forEach((p) => log(p, label(id) + " reached " + stop.name));
        } else d.done[id] = d.done[id].filter((x) => x !== stop.id);
        break;
      }
    }
  if (role === "admin")
    return structuredClone({
      ...d,
      fleet: d.buses.map((_, i) => info(i)),
      routes: d.buses.map((_, i) => route(i)),
    });
  const bus = role === "driver" ? id : assigned(child);
  const passengers = group(bus);
  const capacity = d.buses[bus].seats;
  const reserved = passengers.filter((p) =>
    ["Waiting", "Boarded"].includes(p.status),
  );
  let available = capacity;
  const segments = d.stops
    .filter((o) => o.bus === bus && passengers.some((p) => p.stop === o.id))
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((o) => ({
      name: o.name,
      available: (available -= reserved.filter((p) => p.stop === o.id).length),
    }));
  const metrics = {
    capacity,
    available,
    onboard: passengers.filter((p) => p.status === "Boarded").length,
    delay: d.delays[bus],
    trip: d.trips[bus],
    segments,
  };
  if (role === "driver")
    return structuredClone({
      ...d,
      role,
      metrics,
      id,
      pupils: d.pupils.filter(
        (p) => p.present && d.stops.find((s) => s.id === p.stop)?.bus === id,
      ),
      stops: d.stops.filter((s) => s.bus === id),
      bus: info(id),
      route: route(id),
      notice: d.notices?.[id] ?? null,
    });
  const stop = d.stops.find((s) => s.id === child.stop)!;
  return structuredClone({
    ...d,
    role,
    id,
    child,
    metrics,
    drop: d.stops.find((o) => o.id === child.drop)!.name,
    stop,
    driver: d.drivers[stop.bus],
    bus: info(stop.bus),
    route: route(stop.bus),
    choices: d.stops.map((o) => ({
      ...o,
      available:
        d.buses[o.bus].seats -
        group(o.bus).filter((p) => ["Waiting", "Boarded"].includes(p.status))
          .length,
    })),
  });
}

// The synthetic demo session is shared by every tab of this browser, so a
// driver tab and a student tab see the same bus. Real invitations are not.
// One demo session start at a time, shared by a background warm-up and a click.
let starting: Promise<{ key: string; state: State }> | undefined;
async function demoSession(storage: string) {
  let key = offline ? (drill ? "admin" : "") : localStorage.getItem(storage);
  if (key) {
    try {
      return { key, state: await dispatch(key) };
    } catch (e) {
      if (!(e instanceof AccessExpired)) throw e;
    }
  }
  starting ??= (async () => {
    const { initial } = await import("./records");
    const first = await start(initial);
    const made = first.key!;
    if (!offline) localStorage.setItem(storage, made);
    // Everyone rides by default and the server publishes the daily plan.
    return { key: made, state: await dispatch(made) };
  })().finally(() => (starting = undefined));
  return starting;
}
// Portal links prepared in the background while the account chooser shows.
const prepared = new Map<string, { token: string; at: number }>();
/** Open the demo session and portal links ahead of a click. */
export async function warmDemo() {
  if (offline) return;
  for (const role of ["student", "parent", "driver"] as const) {
    const token = await openDemoRole(role, false);
    prepared.set(role, { token, at: Date.now() });
  }
}
export async function openDemoRole(role: Exclude<Role, "admin">, reuse = true) {
  const storage = "ecopath.kalyan.dispatch.v3.demo";
  const ready = prepared.get(role);
  // A link prepared in the last minute opens without another round trip.
  if (reuse && ready && Date.now() - ready.at < 60000) {
    prepared.delete(role);
    return ready.token;
  }
  let { key, state } = await demoSession(storage);
  const pupil = state.pupils.find((p) => p.present) ?? state.pupils[0];
  const id =
    role === "driver"
      ? state.stops.find((o) => o.id === pupil.stop)!.bus
      : pupil.id;
  if (offline) return role + "/" + id;
  const slot = storage + "." + role;
  const cached = localStorage.getItem(slot);
  if (cached?.startsWith(key + "." + id + ".")) {
    const token = cached.split(".")[2];
    try {
      await dispatch(token);
      return token;
    } catch (e) {
      if (!(e instanceof AccessExpired)) throw e;
    }
  }
  const token = (await dispatch(key!, { action: "invite", role, id })).token!;
  localStorage.setItem(slot, key + "." + id + "." + token);
  return token;
}
