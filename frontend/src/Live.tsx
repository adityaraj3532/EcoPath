import { useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  CircleMarker,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import { Phone, Radio } from "lucide-react";
import { offline, type BusInfo, type RouteStop, type State } from "./dispatch";
import { roads, legs } from "./planning";

type Point = [number, number];
const at = (n: number): Point => [roads.points[n][1], roads.points[n][0]];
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
  "Ride cancelled": "off",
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
// Leaflet measures its box once; re-measure after the portal layout settles.
function Resize() {
  const map = useMap();
  useEffect(() => {
    const id = setTimeout(() => map.invalidateSize(), 150);
    const watch = new ResizeObserver(() => map.invalidateSize());
    watch.observe(map.getContainer());
    return () => {
      clearTimeout(id);
      watch.disconnect();
    };
  }, [map]);
  return null;
}
function Follow({ pos }: { pos: Point }) {
  const map = useMap();
  useEffect(() => {
    map.panTo(pos);
  }, [pos[0], pos[1], map]);
  return null;
}
/**
 * Route of one bus with its stops coloured completed / awaiting and the bus
 * marker at the latest GPS fix, or estimated from the driver's stop updates.
 */
export function BusMap({
  bus,
  route,
  gps,
  highlight,
  height = 320,
}: {
  bus: BusInfo;
  route: RouteStop[];
  gps: State["gps"];
  highlight?: number;
  height?: number;
}) {
  const stops = route.filter((o) => roads.ids.indexOf(o.id) > 0);
  const order = [0, ...stops.map((o) => roads.ids.indexOf(o.id)), 0];
  const coords = order.map(at);
  const fix = gps[bus.id];
  const live = fix && Date.now() - fix.at < 60000;
  const last = stops.reduce((n, o, i) => (o.done ? i + 1 : n), 0);
  const estimate: Point =
    bus.trip === "Active" && last ? coords[last] : coords[0];
  const position: Point = live ? [fix.lat, fix.lng] : estimate;
  const source = live
    ? "Live GPS · " + new Date(fix.at).toLocaleTimeString()
    : bus.trip === "Active"
      ? last
        ? "Estimated · last completed stop " + stops[last - 1].name
        : "Estimated · leaving school"
      : bus.trip === "Completed"
        ? "Trip completed · at school"
        : "At school · " + busLabel(bus);
  return (
    <section className="panel overflow-hidden">
      <div className="row flex-wrap">
        <strong className="flex items-center gap-2">
          <Radio size={18} />
          {bus.number} live map
        </strong>
        <Chip text={bus.trip === "Active" ? "On route" : bus.status} />
        <span>{source}</span>
      </div>
      {stops.length ? (
        <MapContainer
          key={bus.id + ":" + stops.map((o) => o.id).join()}
          bounds={coords}
          boundsOptions={{ padding: [30, 30] }}
          scrollWheelZoom={false}
          style={{ height, width: "100%" }}
        >
          <Resize />
          {!offline && (
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution="© OpenStreetMap contributors"
            />
          )}
          {live && <Follow pos={position} />}
          {order.slice(1).map((n, i) => {
            const path = legs[order[i] + "-" + n] as Point[] | undefined;
            const done = i < last;
            return (
              <Polyline
                key={i}
                positions={path || [coords[i], coords[i + 1]]}
                pathOptions={{
                  weight: done ? 6 : 4,
                  color: done ? "#0a8f63" : "#7c8f8a",
                  dashArray: path ? undefined : "6 4",
                }}
              />
            );
          })}
          <CircleMarker
            center={coords[0]}
            radius={9}
            fillOpacity={1}
            color="#163f35"
            fillColor="#163f35"
          >
            <Tooltip>School</Tooltip>
          </CircleMarker>
          {stops.map((o, i) => (
            <CircleMarker
              key={o.id}
              center={coords[i + 1]}
              radius={o.id === highlight ? 12 : 8}
              weight={o.id === highlight ? 4 : 2}
              fillOpacity={1}
              color={o.id === highlight ? "#e07b00" : "#163f35"}
              fillColor={o.done ? "#0a8f63" : "#ffffff"}
            >
              <Tooltip permanent={o.id === highlight}>
                {i + 1} · {o.time} · {o.name} ·{" "}
                {o.done ? "Completed" : "Awaiting"}
              </Tooltip>
            </CircleMarker>
          ))}
          <Marker
            position={position}
            zIndexOffset={1000}
            icon={L.divIcon({
              className: "",
              iconSize: [30, 30],
              iconAnchor: [15, 15],
              html:
                '<b class="pin busPin" style="background:' +
                (live ? "#e04f2f" : "#057755") +
                '">' +
                (bus.id + 1) +
                "</b>",
            })}
          >
            <Tooltip>
              {bus.number} · {bus.driver} · {source}
            </Tooltip>
          </Marker>
        </MapContainer>
      ) : (
        <p className="p-5">No mapped stops on this route yet.</p>
      )}
      <p className="p-4">
        Green stops are completed · white stops are awaiting
        {highlight != null && " · orange ring is your stop"}.{" "}
        {offline
          ? "Offline map without tiles."
          : "© OpenStreetMap contributors."}
      </p>
    </section>
  );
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
              <td>{i + 1}</td>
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
