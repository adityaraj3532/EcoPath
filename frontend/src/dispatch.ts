import { distance } from "./planning";
import type { Records } from "./records";
export type Stop = Records["stops"][number];
export type Role = "admin" | "student" | "parent" | "driver";
export type Child = Omit<Records["pupils"][number], "archived"> & {
  present: boolean;
  status: string;
  events: { text: string; at: number }[];
  drop?: number;
  stopTime?: string;
  dropTime?: string;
  consent?: boolean;
  footprint?: number;
  shared?: boolean;
  pair?: { uid: string; offering: boolean; metres: number; accepted: boolean };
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
export type GPS = { lat: number; lng: number; at: number };
export type State = {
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
  key?: string;
  token?: string;
};
export const offline = location.protocol === "file:";
export const label = (i: number) => "Bus " + String(i + 1).padStart(2, "0");
export type Action = {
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
  lat?: number;
  lng?: number;
};
const api = "/api/v1/dispatch";
class AccessExpired extends Error {}
async function send(token: string, body?: object) {
  const res = await fetch(api + (token && body ? "/action" : ""), {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Dispatch": token },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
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
// Offline mode is a single-tab rehearsal. No GPS collection or sharing.
let drill: State | undefined;
export async function start(data: Records) {
  const pupils = data.pupils.filter((p) => !p.archived),
    drivers = data.buses.map((b) => b.driver);
  if (!offline)
    return send("", {
      pupils,
      drivers,
      mileage: data.buses.map((b) => b.mileage),
      stops: data.stops,
      seats: data.buses.map((b) => (b.active ? b.seats : 0)),
    });
  drill = {
    key: "admin",
    buses: data.buses,
    role: "admin",
    date: new Date().toLocaleDateString(),
    drivers,
    pupils: pupils.map((p) => ({
      ...p,
      drop: p.stop,
      present: false,
      status: "Waiting",
      events: [],
    })),
    stops: data.stops,
    version: 0,
    trips: Array(8).fill("Ready"),
    delays: Array(8).fill(0),
    audit: [],
    published: false,
    gps: {},
  } as unknown as State;
  return structuredClone(drill);
}
export async function dispatch(key: string, c?: Action): Promise<State> {
  if (!offline) return send(key, c);
  if (!drill) throw Error("Start a new attendance session.");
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
  if (
    c &&
    ["mark", "publish"].includes(c.action) &&
    d.trips.some((x) => x !== "Ready")
  )
    throw Error("Trip started");
  if (
    c &&
    ["ride", "end", "report"].includes(c.action) &&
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
      case "mark":
        d.pupils
          .filter((p) => c.ids?.includes(p.id))
          .forEach((p) => {
            p.present = !!c.present;
            log(p, p.present ? "Present" : "Absent");
          });
        d.version++;
        d.published = false;
        break;
      case "publish":
        d.stops = c.stops!;
        d.version++;
        d.published = true;
        d.pupils
          .filter((p) => p.present)
          .forEach((p) => {
            const s = d.stops.find((v) => v.id === p.stop)!;
            if (c.plan)
              p.footprint =
                (distance(c.plan[s.bus]) * 2.68) /
                d.buses[s.bus].mileage /
                group(s.bus).length;
            log(p, label(s.bus) + " assigned · " + s.time);
          });
        break;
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
            ).length >= d.buses[bus].seats
          )
            throw Error("No available seats for that stop.");
          child[field === "stop" ? "stopTime" : "dropTime"] = req.preferred;
          if (req.target === "pickup") {
            child.stop = req.stop;
            d.version++;
            d.published = false;
          } else child.drop = req.stop;
          child.name = req.name;
          child.grade = req.grade;
          delete child.request;
        }
        log(
          child,
          role + " · " + c.decision + " · " + req.target + " " + (c.note || ""),
        );
        d.audit.unshift({ child: child.id, text: child.events[0].text, at });
        break;
      }
      case "consent":
        child.consent = c.decision === "approve";
        log(child, "Sharing consent " + c.decision);
        break;
      case "begin":
        if (!d.published || !group(id).length) throw Error("Publish first");
        d.trips[id] = "Active";
        group(id).forEach((p) => log(p, "Trip started"));
        break;
      case "end":
        if (group(id).some((p) => ["Waiting", "Boarded"].includes(p.status)))
          throw Error("Account for every passenger first");
        d.trips[id] = "Completed";
        group(id).forEach((p) => log(p, "Trip completed"));
        break;
      case "report":
        d.delays[id] = c.delay!;
        group(id).forEach((p) => log(p, c.note + " · " + c.delay + " min"));
        break;
      case "ride":
        child.status = c.status!;
        log(child, c.status!);
        break;
    }
  if (role === "admin") return structuredClone(d);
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
    choices: d.stops.map((o) => ({
      ...o,
      available:
        d.buses[o.bus].seats -
        group(o.bus).filter((p) => ["Waiting", "Boarded"].includes(p.status))
          .length,
    })),
  });
}

export async function openDemoRole(role: Exclude<Role, "admin">) {
  const storage = "ecoroute.dispatch.demo";
  let key = offline ? (drill ? "admin" : "") : sessionStorage.getItem(storage);
  let state: State | undefined;
  if (key) {
    try {
      state = await dispatch(key);
    } catch (e) {
      if (!(e instanceof AccessExpired)) throw e;
    }
  }
  if (!state) {
    const { initial } = await import("./records");
    state = await start(initial);
    key = state.key!;
    if (!offline) sessionStorage.setItem(storage, key);
    state = await dispatch(key, {
      action: "mark",
      ids: [state.pupils[0].id],
      present: true,
      version: state.version,
    });
  }
  const pupil = state.pupils.find((p) => p.present) ?? state.pupils[0];
  const id =
    role === "driver"
      ? state.stops.find((o) => o.id === pupil.stop)!.bus
      : pupil.id;
  if (offline) return role + "/" + id;
  const slot = storage + "." + role;
  const cached = sessionStorage.getItem(slot);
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
  sessionStorage.setItem(slot, key + "." + id + "." + token);
  return token;
}
