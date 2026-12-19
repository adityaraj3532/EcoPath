// Demo drive: moves a bus along its cached road geometry, sending GPS fixes
// and stop updates exactly as a driver's phone would. Runs outside React so
// it keeps going while the user switches to the student or parent portal.
import { dispatch, type RouteStop } from "./dispatch";
import { roads, legs } from "./planning";

type Point = [number, number];
const runs = new Map<string, () => void>();
const listeners = new Set<() => void>();
const at = (n: number): Point => [roads.points[n][1], roads.points[n][0]];
const notify = () => listeners.forEach((f) => f());

export const driving = (token: string) => runs.has(token);
export function subscribe(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export function stopDrive(token: string) {
  runs.get(token)?.();
}
export function startDrive(
  token: string,
  route: RouteStop[],
  tell: (text: string) => void,
  tick = 1500,
) {
  stopDrive(token);
  const mapped = route.filter((o) => roads.ids.indexOf(o.id) > 0);
  const done = mapped.filter((o) => o.done);
  const ahead = mapped.filter((o) => !o.done);
  const from = done.length ? roads.ids.indexOf(done.at(-1)!.id) : 0;
  const order = [from, ...ahead.map((o) => roads.ids.indexOf(o.id)), 0];
  const path: Point[] = [];
  const marks: { k: number; stop?: RouteStop }[] = [];
  order.slice(1).forEach((n, i) => {
    const leg = (legs[order[i] + "-" + n] as Point[] | undefined) ?? [
      at(order[i]),
      at(n),
    ];
    path.push(...(path.length ? leg.slice(1) : leg));
    marks.push({ k: path.length - 1, stop: ahead[i] });
  });
  // About 25 updates per leg, so a five-stop route takes a few minutes.
  const step = Math.max(1, Math.ceil(path.length / (marks.length * 25)));
  let k = 0,
    alive = true,
    timer: ReturnType<typeof setTimeout>;
  runs.set(token, () => {
    alive = false;
    clearTimeout(timer);
    runs.delete(token);
    notify();
  });
  notify();
  async function board(stop: RouteStop | undefined) {
    const s = await dispatch(token);
    const next = stop ? "Boarded" : "Arrived at school";
    for (const p of s.pupils)
      if (
        stop
          ? p.stop === stop.id && p.status === "Waiting"
          : p.status === "Boarded"
      )
        await dispatch(token, { action: "ride", id: p.id, status: next });
  }
  async function move() {
    if (!alive) return;
    const mark = marks.find((m) => m.k >= k)!;
    k = Math.min(mark.k, k + step);
    try {
      const reached = k === mark.k ? mark.stop : undefined;
      const point = reached ? at(roads.ids.indexOf(reached.id)) : path[k];
      const updated = await dispatch(token, {
        action: "gps",
        stop: reached?.id,
        simulated: true,
        lat: point[0],
        lng: point[1],
      });
      if (!alive) return;
      if (k === mark.k) {
        if (mark.stop) {
          if (!updated.route.some(o => o.id === reached?.id && o.done))
            throw Error("Demo paused. Check the next route stop.");
          await board(mark.stop);
          tell("Reached " + mark.stop.name + " · students boarded");
        } else {
          await board(undefined);
          tell("Arrived at school · you can end the trip");
          return stopDrive(token);
        }
        k++;
      }
    } catch (e) {
      tell(String(e));
      return stopDrive(token);
    }
    if (alive) timer = setTimeout(move, tick);
  }
  move();
}
