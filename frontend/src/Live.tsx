import { Phone } from "lucide-react";
import type { BusInfo, RouteStop } from "./dispatch";
export { BusMap } from "./Tracker";
const tones: Record<string, string> = {
  "On route": "go",
  Completed: "done",
  "Scheduled later": "later",
  Scheduled: "plan",
  "Not needed today": "off",
  "Not in service": "off",
  Boarded: "go",
  "Arrived at school": "done",
  Waiting: "later",
  "Waiting at stop": "later",
  "Reported absent": "off",
  Absent: "off",
  "Not present": "off",
  Awaiting: "plan",
  Available: "go",
  "Your stop": "done",
  Assigned: "go",
  Confirmed: "go",
  Full: "later",
  "Under maintenance": "off",
};
/** Coloured status badge used in every transport table. */
export function Chip({ text }: { text: string }) {
  return <span className={"chip " + (tones[text] ?? "plan")}>{text}</span>;
}
export function busLabel(b: BusInfo) {
  return b.status === "Scheduled later" && b.departs
    ? "Scheduled later · " + b.departs
    : b.status;
}
/** Bus number, driver, contact and status card. */
export function BusCard({ bus }: { bus: BusInfo }) {
  return (
    <section className="panel p-5 grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="text-lg">{bus.number}</strong>
        <Chip text={bus.trip === "Active" ? "On route" : bus.status} />
        {bus.departs && <span>Departs {bus.departs}</span>}
      </div>
      <div className="facts">
        <div>
          <small>Driver</small>
          <b>{bus.driver}</b>
        </div>
        <div>
          <small>Driver contact</small>
          {bus.phone ? (
            <a className="flex gap-1 items-center" href={"tel:" + bus.phone}>
              <Phone size={14} />
              {bus.phone}
            </a>
          ) : (
            <b>—</b>
          )}
        </div>
        <div>
          <small>Seats</small>
          <b>{bus.seats}</b>
        </div>
        <div>
          <small>Stops completed</small>
          <b>
            {bus.done} / {bus.stops}
          </b>
        </div>
        <div>
          <small>Delay</small>
          <b>{bus.delay} min</b>
        </div>
      </div>
    </section>
  );
}
/** Stop timetable of one bus; drivers get completed / awaiting toggles. */
export function StopTable({
  route,
  delay = 0,
  highlight,
  toggle,
}: {
  route: RouteStop[];
  delay?: number;
  highlight?: number;
  toggle?: (o: RouteStop) => void;
}) {
  const late = (t: string) => {
    const n = +t.slice(0, 2) * 60 + +t.slice(3) + delay;
    return (
      String(Math.floor(n / 60)).padStart(2, "0") +
      ":" +
      String(n % 60).padStart(2, "0")
    );
  };
  if (!route.length) return <p>No stops on this route yet.</p>;
  return (
    <div className="overflow-auto">
      <table className="data">
        <thead>
          <tr>
            <th>#</th>
            <th>Stop</th>
            <th>Scheduled</th>
            {delay > 0 && <th>Expected</th>}
            <th>Students</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {route.map((o, i) => (
            <tr key={o.id} className={o.id === highlight ? "mine" : ""}>
              <td><span className={o.done ? "chip done" : ""}>{i + 1}</span></td>
              <td>
                <b>{o.name}</b>
                {o.id === highlight && " · your stop"}
              </td>
              <td>{o.time}</td>
              {delay > 0 && <td>{late(o.time)}</td>}
              <td>
                {o.boarded} boarded · {o.waiting} waiting
              </td>
              <td>
                {toggle ? (
                  <button
                    className={o.done ? "chip done" : "chip plan"}
                    onClick={() => toggle(o)}
                    title={o.done ? "Mark as awaiting" : "Mark as completed"}
                  >
                    {o.done ? "Completed ✓" : "Awaiting · mark done"}
                  </button>
                ) : (
                  <Chip text={o.done ? "Completed" : "Awaiting"} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
