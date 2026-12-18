import type { Records } from "./records";
export type Stop = Records["stops"][number];
export type Role = "admin" | "student" | "parent" | "driver";
export type Child = Omit<Records["pupils"][number], "archived"> & {
  present: boolean;
  status: string;
  events: { text: string; at: number }[];
  request?: { name: string; grade: string; note: string; stop: number };
};
export type GPS = { lat: number; lng: number; at: number };
export type State = {
  role: Role;
  date: string;
  id: number;
  pupils: Child[];
  stops: Stop[];
  drivers: string[];
  version: number;
  published: boolean;
  gps: Record<string, GPS>;
  child: Child;
  stop: Stop;
  driver: string;
  choices: Stop[];
  key?: string;
  token?: string;
};
export const offline = location.protocol === "file:";
export const label = (i: number) => "Bus " + String(i + 1).padStart(2, "0");
export type Action = {
  action: string;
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
      stops: data.stops,
      seats: data.buses.map((b) => (b.active ? b.seats : 0)),
    });
  drill = {
    key: "admin",
    role: "admin",
    date: new Date().toLocaleDateString(),
    drivers,
    pupils: pupils.map((p) => ({
      ...p,
      present: false,
      status: "Waiting",
      events: [],
    })),
    stops: data.stops,
    version: 0,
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
            log(p, label(s.bus) + " assigned · " + s.time);
          });
        break;
      case "submit":
        child.request = {
          name: c.name!,
          grade: c.grade!,
          stop: c.stop!,
          note: c.note!,
        };
        log(child, "Profile submitted");
        break;
      case "review":
        delete child.request;
        log(child, "School reviewed profile");
        break;
      case "ride":
        child.status = c.status!;
        log(child, c.status!);
        break;
    }
  if (role === "admin") return structuredClone(d);
  if (role === "driver")
    return structuredClone({
      ...d,
      role,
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
    stop,
    driver: d.drivers[stop.bus],
    choices: d.stops,
  });
}

export async function offlinePortal(role: Exclude<Role, "admin">) {
  if (!offline) throw Error("Use a school invitation.");
  if (!drill) {
    const { initial } = await import("./records");
    await start(initial);
    await dispatch("admin", { action: "mark", ids: [1], present: true });
  }
  const pupil = drill!.pupils.find((p) => p.present) ?? drill!.pupils[0];
  const bus = drill!.stops.find((s) => s.id === pupil.stop)!.bus;
  return role + "/" + (role === "driver" ? bus : pupil.id);
}
