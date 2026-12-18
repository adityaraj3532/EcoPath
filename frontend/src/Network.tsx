import { useState } from "react";
import { MapContainer, TileLayer, Polyline } from "react-leaflet";
import type L from "leaflet";
import { BusFront, School } from "lucide-react";
import { offline } from "./dispatch";
import type { Records } from "./records";
import { roads, clock, type Plan } from "./planning";
import {
  Frame,
  Pin,
  MapTools,
  Scrubber,
  RouteReplay,
  interpolate,
  measure,
  geometry,
  replayBounds,
  useReplay,
} from "./Tracker";

type Props = {
  plan: Plan;
  data: Records;
  bus: number;
  hover?: number;
  paused: boolean;
  pick: (id: number) => void;
};
export function Network(props: Props) {
  const { plan, bus, data, paused } = props;
  const key = JSON.stringify([bus, plan]);
  if (bus < 0) {
    if (!plan.some((r) => r.length > 2))
      return <div className="p-6">No routes to display.</div>;
    return <FleetMap key={key} {...props} />;
  }
  const timeline = plan[bus],
    b = data.buses[bus];
  if (!timeline || timeline.length <= 2)
    return (
      <div className="p-6">
        No route for {b.id}.{" "}
        <button onClick={() => props.pick(-1)}>Show all buses</button>
      </div>
    );
  const route = timeline.slice(1, -1).map(([n, t]) => ({
    id: roads.ids[n],
    name: data.stops.find((s) => s.id === roads.ids[n])?.name ?? "Stop " + n,
    time: clock(t),
    bus,
    waiting: 0,
    boarded: 0,
    done: false,
  }));
  return (
    <RouteReplay
      compact
      key={key}
      timeline={timeline}
      paused={paused}
      gps={{}}
      route={route}
      bus={{
        id: bus,
        number: b.id,
        driver: b.driver,
        phone: b.phone,
        seats: b.seats,
        status: "Simulation",
        trip: "Replay",
        delay: 0,
        departs: clock(timeline[0][1]),
        done: 0,
        stops: route.length,
        riders: 0,
        onboard: 0,
      }}
    />
  );
}

const noFollow = () => {};
function FleetMap({ plan, data, hover = -1, paused, pick }: Props) {
  const [map, setMap] = useState<L.Map | null>(null);
  const [failed, setFailed] = useState(offline);
  const [fleet] = useState(() =>
    plan.flatMap((r, i) =>
      r.length <= 2
        ? []
        : [
            {
              i,
              r,
              segments: measure(r),
              paths: geometry(r.slice(1, -1).map(([n]) => roads.ids[n])),
            },
          ],
    ),
  );
  const [points] = useState(() =>
    fleet.flatMap((b) => b.paths.flatMap((p) => p.path)),
  );
  const start = Math.min(...fleet.map((b) => b.r[0][1]));
  const finish = Math.max(...fleet.map((b) => b.r.at(-1)![1]));
  const replay = useReplay(
    [
      [0, start],
      [0, finish],
    ],
    paused,
  );
  const direct = fleet.some((b) => b.paths.some((p) => p.direct));
  return (
    <section className="tracker compactTrack" aria-label="Fleet tracking">
      <div className="trackCanvas">
        <MapContainer
          ref={setMap}
          bounds={points}
          boundsOptions={replayBounds}
          zoomSnap={0.25}
          zoomControl={false}
          zoomAnimation={false}
          scrollWheelZoom={false}
          maxZoom={19}
        >
          <Frame
            points={points}
            options={replayBounds}
            follow={false}
            stopFollow={noFollow}
          />
          {!offline && (
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              eventHandlers={{
                tileerror: () => setFailed(true),
                tileload: () => setFailed(false),
              }}
            />
          )}
          {fleet.map(({ i, paths }) =>
            paths.map(({ path, direct }, j) => (
              <Polyline
                key={i + "-" + j}
                positions={path}
                eventHandlers={{ click: () => pick(i) }}
                pathOptions={{
                  weight: hover === i ? 7 : 5,
                  opacity: hover < 0 || hover === i ? 1 : 0.22,
                  color: data.buses[i].color,
                  dashArray: direct ? "7 7" : undefined,
                }}
              />
            )),
          )}
          <Pin point={points[0]} kind="school" tip="School">
            <span>
              <School size={18} />
            </span>
            <b>School</b>
          </Pin>
          {fleet.map(({ i, r, segments }) => {
            const b = data.buses[i],
              moving =
                replay.seconds >= r[0][1] && replay.seconds < r.at(-1)![1];
            return (
              moving && (
                <Pin
                  key={i}
                  kind={
                    "vehiclePin fleetPin" +
                    (hover >= 0 && hover !== i ? " mutedBus" : "")
                  }
                  layer={hover === i ? 1300 : 800}
                  tip={b.id + " · View stops"}
                  point={interpolate(replay.seconds, r, segments)}
                  select={() => pick(i)}
                >
                  <span style={{ borderColor: b.color }}>
                    <BusFront size={16} />
                    {i + 1}
                  </span>
                </Pin>
              )
            );
          })}
        </MapContainer>
        <div className="trackBar">
          <div className="trackSource">
            <i className="sim" />
            Simulated fleet
          </div>
          <MapTools
            map={map}
            fit={() => map?.fitBounds(points, replayBounds)}
          />
        </div>
        <div className="trackBottom">
          <div className="trackChoice">
            {failed ? "Street tiles unavailable. " : ""}
            {direct ? "Dashed lines are estimates. " : ""}Select a bus to follow
            its route
          </div>
          <Scrubber demo={replay} />
        </div>
      </div>
    </section>
  );
}
