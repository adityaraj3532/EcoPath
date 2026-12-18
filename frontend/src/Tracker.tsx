import "leaflet/dist/leaflet.css";
import type { Route as Schedule } from "./planning";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BusFront,
  MapPin,
  Navigation,
  School,
  Check,
  Plus,
  Minus,
  Maximize,
  Play,
  Pause,
  RotateCcw,
  Leaf,
  ChevronRight,
  ArrowLeft,
  Route,
  Clock3,
} from "lucide-react";
import {
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  Circle,
} from "react-leaflet";
import { createPortal } from "react-dom";
import L from "leaflet";
import { offline, type BusInfo, type RouteStop, type State } from "./dispatch";
import { roads, replay, legs, minute, clock } from "./planning";
import { ThemeButton } from "./Theme";

export type Point = [number, number];
type Props = {
  bus: BusInfo;
  route: RouteStop[];
  gps: State["gps"];
  highlight?: number;
};
export function geometry(ids: number[]) {
  const order = [0, ...ids.map((id) => roads.ids.indexOf(id)), 0];
  return order.slice(1).map((n, i) => {
    const path = legs[order[i] + "-" + n] as Point[] | undefined;
    const at = (j: number): Point => [roads.points[j][1], roads.points[j][0]];
    return { path: path ?? [at(order[i]), at(n)], direct: !path };
  });
}
export function Pin({
  point,
  kind,
  children,
  tip,
  select,
  layer = 0,
}: {
  point: Point;
  kind: string;
  children: React.ReactNode;
  tip: string;
  select?: () => void;
  layer?: number;
}) {
  const [node] = useState(() => document.createElement("div"));
  const icon = useMemo(
    () =>
      L.divIcon({
        html: node,
        className: "trackPin " + kind,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      }),
    [node, kind],
  );
  return (
    <Marker
      position={point}
      icon={icon}
      title={tip}
      zIndexOffset={layer}
      eventHandlers={{ click: select ?? (() => {}) }}
    >
      {createPortal(children, node)}
      <Tooltip direction="bottom" offset={[0, 23]}>
        {tip}
      </Tooltip>
    </Marker>
  );
}

export function Frame({
  follow,
  position,
  stopFollow,
  points,
  options,
}: {
  follow: boolean;
  position?: Point;
  stopFollow: () => void;
  points: Point[];
  options: L.FitBoundsOptions;
}) {
  const map = useMap();
  const latest = useRef({ position, follow });
  latest.current = { position, follow };
  useEffect(() => {
    const resize = new ResizeObserver(() => {
      map.invalidateSize();
      const { position: bus, follow: locked } = latest.current;
      if (!locked)
        map.fitBounds(bus ? [...points, bus] : points, {
          ...options,
          animate: false,
        });
    });
    resize.observe(map.getContainer());
    map.on("dragstart", stopFollow);
    return () => {
      resize.disconnect();
      map.off("dragstart", stopFollow);
    };
  }, [map, stopFollow, points, options]);
  useEffect(() => {
    if (follow && position) map.panTo(position, { animate: false });
  }, [map, follow, position?.[0], position?.[1]]);
  return null;
}
const boundsOptions = {
  paddingTopLeft: [50, 76] as Point,
  paddingBottomRight: [50, 96] as Point,
  maxZoom: 16,
};
export const replayBounds = {
  ...boundsOptions,
  paddingBottomRight: [50, 155] as Point,
};
const pad = (n: number) => String(n).padStart(2, "0");
function timeOfDay(t: string, delay = 0) {
  const m = minute(t) + delay;
  return pad(Math.floor(m / 60) % 24) + ":" + pad(m % 60);
}
export type Playback = {
  timeline: Schedule;
  locked?: boolean;
  seconds: number;
  point: Point;
  playing: boolean;
  setPlaying: (v: boolean) => void;
  seek: (v: number) => void;
};
export function BusMap(props: Props & { demo?: Playback; compact?: boolean }) {
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    setPreview(false);
  }, [props.bus.id, props.bus.trip]);
  const route = props.route.filter((o) => roads.ids.indexOf(o.id) > 0);
  if (!route.length)
    return (
      <section className="panel p-5">
        No mapped stops on this route yet.
      </section>
    );
  const allow = !props.demo && props.bus.trip !== "Active";
  if (allow && preview) {
    const visits = route.map((o) => [
      roads.ids.indexOf(o.id),
      (minute(o.time) - 405 + props.bus.delay) * 60,
    ]);
    const [first, t] = visits[0],
      [last, end] = visits.at(-1)!;
    const timeline = [
      [0, t - roads.t[0][first]],
      ...visits,
      [0, end + 120 + roads.t[last][0]],
    ];
    return (
      <div className="grid gap-2">
        <button
          className="action justify-self-start"
          type="button"
          onClick={() => setPreview(false)}
        >
          Exit simulation
        </button>
        <RouteReplay
          key={JSON.stringify(timeline)}
          {...props}
          route={route}
          timeline={timeline}
        />
      </div>
    );
  }
  return (
    <Tracker
      preview={allow ? () => setPreview(true) : undefined}
      key={props.bus.id + ":" + route.map((s) => s.id).join()}
      {...props}
      route={route}
    />
  );
}
function Tracker({
  bus,
  route,
  gps,
  highlight,
  demo,
  compact,
  preview,
}: Props & { demo?: Playback; compact?: boolean; preview?: () => void }) {
  const options = demo ? replayBounds : boundsOptions;
  const [map, setMap] = useState<L.Map | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [follow, setFollow] = useState(false);
  const [tiles, setTiles] = useState(offline ? "offline" : "loading");
  const [now, setNow] = useState(Date.now);
  const [paths] = useState(() => geometry(route.map((o) => o.id)));
  const [points] = useState(() => paths.flatMap((x) => x.path));
  const stops = paths.map((o) => o.path[o.path.length - 1]);
  const school = stops[route.length];
  const mine = route.findIndex((o) => o.id === highlight);
  const upcoming = route.findIndex((o) => !o.done);
  const last = route.reduce((a, s, i) => (s.done ? i : a), -1);
  const fix = gps[bus.id];
  const age = fix ? Math.max(0, Math.floor((now - fix.at) / 1000)) : Infinity;
  const live = bus.trip === "Active" && fix && age < 60 ? fix : undefined;
  const point: Point | undefined =
    demo?.point ?? (live ? [live.lat, live.lng] : undefined);
  const source = demo
    ? "Simulated trip"
    : live
      ? (live.simulated ? "Simulated GPS" : "Driver GPS") +
        " · " +
        age +
        "s ago"
      : bus.trip === "Completed"
        ? "Trip complete"
        : bus.trip === "Active"
          ? "GPS unavailable"
          : "Trip not started";
  const stopFollow = useMemo(() => () => setFollow(false), []);
  useEffect(() => {
    if (!fix || demo) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [fix?.at, !!demo]);
  useEffect(() => {
    if (!point) setFollow(false);
  }, [!!point]);
  const centered = useRef(false);
  useEffect(() => {
    if (map && point && !centered.current) {
      centered.current = true;
      if (!map.getBounds().contains(point))
        map.fitBounds([...points, point], options);
    }
  }, [map, !!point]);
  function go(i: number) {
    setFollow(false);
    setFocus(i);
    map?.setView(stops[i], Math.max(16, map.getZoom()), { animate: false });
  }
  function fit() {
    setFollow(false);
    setFocus(null);
    map?.fitBounds(point ? [...points, point] : points, options);
  }
  function followBus() {
    if (!point) return;
    setFocus(null);
    setFollow(!follow);
    if (!follow)
      map?.setView(point, Math.max(16, map.getZoom()), { animate: false });
  }
  const target = mine >= 0 ? mine : upcoming;
  const ahead = route.slice(0, target).filter((o) => !o.done).length;
  const remaining =
    demo && target >= 0
      ? Math.ceil((demo.timeline[target + 1][1] - demo.seconds) / 60)
      : 0;
  const gap =
    point && target >= 0 ? L.latLng(point).distanceTo(stops[target]) : null;
  const destination = target >= 0 ? route[target] : null;
  const status =
    bus.trip === "Completed"
      ? "Trip complete"
      : destination?.done
        ? "Stop passed"
        : !destination
          ? "To school"
          : demo
            ? remaining + " min"
            : timeOfDay(destination.time, bus.delay);
  const schoolName = "School";
  const stopTime = (s: RouteStop) => timeOfDay(s.time, bus.delay);
  const selected = focus !== null ? route[focus] : undefined;
  return (
    <section
      className={compact ? "tracker compactTrack" : "tracker"}
      aria-label="Bus tracking"
    >
      <div className="trackInfo">
        <div className="vehicle">
          <span className="trackGlyph">
            <BusFront size={26} />
          </span>
          <div>
            <h2>{bus.number}</h2>
            <span>{bus.driver}</span>
          </div>
          <b className="trackPill">
            {bus.trip === "Active" ? "On route" : bus.status}
          </b>
        </div>
        <div className="pickup">
          <div>
            <span>
              <Clock3 size={14} />
              {mine >= 0 ? "Your pickup" : "Next stop"}
              {!demo && destination && !destination.done
                ? bus.delay
                  ? " · adjusted"
                  : " · scheduled"
                : ""}
            </span>
            <strong>{status}</strong>
          </div>
          <b>{destination?.name ?? schoolName}</b>
          {destination && !destination.done && (
            <div className="pickDetail">
              {demo && <span>{destination.time} AM</span>}
              <span>
                {ahead
                  ? ahead + " stop" + (ahead === 1 ? "" : "s") + " before yours"
                  : mine >= 0
                    ? "Your stop is next"
                    : "Next pickup"}
              </span>
              {gap !== null && !demo && (
                <span>{(gap / 1000).toFixed(1)} km direct</span>
              )}
            </div>
          )}
          {highlight != null && mine < 0 && (
            <span>Your pickup isn’t on this route.</span>
          )}
        </div>
        <div className="itinerary">
          <h3>
            Route stops{" "}
            <span>
              {route.filter((o) => o.done).length} / {route.length} served
            </span>
          </h3>
          <div className="trackList">
            {route.map((o, i) => (
              <button
                type="button"
                key={o.id}
                aria-pressed={focus === i}
                className={i === mine ? "myRow" : o.done ? "served" : ""}
                onClick={() => {
                  go(i);
                  map?.getContainer().scrollIntoView({ block: "nearest" });
                }}
              >
                <i>{o.done ? <Check size={13} /> : i + 1}</i>
                <div>
                  <b>{o.name}</b>
                  {i === mine && <em>Your stop</em>}
                  {i === upcoming && i !== mine && <em>Next stop</em>}
                </div>
                <time>{stopTime(o)}</time>
              </button>
            ))}
            <button
              type="button"
              aria-pressed={focus === route.length}
              onClick={() => {
                go(route.length);
                map?.getContainer().scrollIntoView({ block: "nearest" });
              }}
            >
              <i>
                <School size={14} />
              </i>
              <b>{schoolName}</b>
              {demo && <time>{clock(demo.timeline.at(-1)![1])}</time>}
            </button>
          </div>
        </div>
      </div>
      <div className="trackCanvas">
        <MapContainer
          ref={setMap}
          bounds={points}
          boundsOptions={options}
          zoomSnap={0.25}
          minZoom={2}
          maxZoom={19}
          scrollWheelZoom={false}
          zoomControl={false}
          zoomAnimation={false}
          style={{ width: "100%", height: "100%" }}
        >
          <Frame
            points={points}
            options={options}
            position={point}
            follow={follow}
            stopFollow={stopFollow}
          />
          {!offline && (
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              eventHandlers={{
                tileload: () => setTiles("ready"),
                tileerror: () =>
                  setTiles((v) => (v === "ready" ? v : "failed")),
              }}
            />
          )}
          {paths.map(({ path }, i) => (
            <Polyline
              key={"halo" + i}
              positions={path}
              interactive={false}
              pathOptions={{ color: "white", weight: 9, opacity: 0.85 }}
            />
          ))}
          {paths.map(({ path, direct }, i) => (
            <Polyline
              key={i}
              positions={path}
              interactive={false}
              pathOptions={{
                color: route[i]?.done ? "#728499" : "#3562f7",
                weight: 5,
                opacity: 1,
                dashArray: direct ? "8 9" : undefined,
              }}
            />
          ))}
          <Pin
            point={school}
            kind="school"
            tip={schoolName}
            select={() => go(route.length)}
            layer={400}
          >
            <span>
              <School size={19} />
            </span>
            <b>School</b>
          </Pin>
          {route.map((o, i) => (
            <Pin
              key={o.id}
              point={stops[i]}
              kind={
                (o.done ? "passed " : "") +
                (i === mine ? "myStop " : "") +
                (i === focus ? "selected" : "")
              }
              tip={o.name + " · " + stopTime(o) + (o.done ? " · Served" : "")}
              select={() => go(i)}
              layer={i === mine ? 500 : 0}
            >
              <span>{o.done ? <Check size={16} /> : i + 1}</span>
              {i === mine && <b>Your stop</b>}
            </Pin>
          ))}
          {point && live?.accuracy != null && (
            <Circle
              center={point}
              radius={live.accuracy}
              interactive={false}
              pathOptions={{ color: "#2461ed", weight: 1, fillOpacity: 0.09 }}
            />
          )}
          {point && (
            <Pin
              point={point}
              kind="vehiclePin"
              tip={bus.number + " · " + source}
              layer={1200}
              select={followBus}
            >
              <span>
                <BusFront size={24} strokeWidth={2.4} />
              </span>
            </Pin>
          )}
        </MapContainer>
        <div className="trackBar">
          <div className="trackSource">
            <i
              className={demo || live?.simulated ? "sim" : live ? "real" : ""}
            />
            {source}
          </div>
          <MapTools map={map} fit={fit} />
        </div>
        <div className="trackBottom">
          {focus !== null && (
            <button type="button" className="trackChoice" onClick={fit}>
              {selected
                ? selected.name + " · " + stopTime(selected)
                : schoolName}{" "}
              · Show route
            </button>
          )}
          {!point && bus.trip === "Active" && (
            <span className="trackChoice">
              {last < 0
                ? "Waiting for driver location"
                : "Last confirmed stop · " + route[last].name}
            </span>
          )}
          <div className="trackActions">
            {preview && (
              <button type="button" onClick={preview}>
                <Play size={15} />
                Preview trip
              </button>
            )}
            {point && (
              <button type="button" aria-pressed={follow} onClick={followBus}>
                <Navigation size={16} />
                {follow ? "Following" : "Follow bus"}
              </button>
            )}
            {mine >= 0 && (
              <button type="button" onClick={() => go(mine)}>
                <MapPin size={17} />
                My stop
              </button>
            )}
          </div>
          {demo && <Scrubber demo={demo} />}
        </div>
      </div>
      {(tiles === "offline" ||
        tiles === "failed" ||
        paths.some((p) => p.direct)) && (
        <span className="trackNote">
          {tiles === "offline" || tiles === "failed"
            ? "Street tiles unavailable. "
            : ""}
          {paths.some((p) => p.direct)
            ? "Dashed lines connect stops without road data."
            : ""}
        </span>
      )}
    </section>
  );
}

// A self-contained replay never writes GPS or attendance to a dispatch session.
const plan = replay.plan.find((r) => r.length >= 6)!,
  begin = plan[0][1],
  end = plan.at(-1)![1],
  speed = 12;
const names: Record<number, string> = {
  19: "Sector 50 · Gate 2",
  14: "Sector 34 · Market",
  11: "Sector 34 · Park",
  12: "Sector 34 · Gate 1",
  16: "Sector 23 · Block A",
  9: "Sector 22 · Crossing",
};
const sample = plan.slice(1, -1).map(([n, t], i) => ({
  id: roads.ids[n],
  name: names[n] ?? "Pickup " + (i + 1),
  bus: 0,
  time: clock(t),
  waiting: 0,
  boarded: 0,
  done: false,
}));
export function measure(timeline: Schedule) {
  return geometry(timeline.slice(1, -1).map(([n]) => roads.ids[n])).map(
    ({ path }) => {
      const distances = [0];
      for (let j = 1; j < path.length; j++)
        distances.push(
          distances[j - 1] + L.latLng(path[j]).distanceTo(path[j - 1]),
        );
      return { path, distances };
    },
  );
}
const segments = measure(plan);
export function interpolate(
  seconds: number,
  plan: Schedule,
  segments: ReturnType<typeof measure>,
): Point {
  seconds = Math.min(plan.at(-1)![1], Math.max(plan[0][1], seconds));
  const i = plan.slice(1).findIndex(([, t]) => t >= seconds);
  const { path, distances } = segments[i];
  const duration = Math.max(1, plan[i + 1][1] - plan[i][1]);
  const distance =
    (distances.at(-1)! * Math.max(0, seconds - plan[i][1])) / duration;
  const k = Math.max(
    1,
    distances.findIndex((d) => d >= Math.min(distance, distances.at(-1)!)),
  );
  const frac =
    (distance - distances[k - 1]) / (distances[k] - distances[k - 1] || 1);
  return [0, 1].map(
    (j) => path[k - 1][j] + frac * (path[k][j] - path[k - 1][j]),
  ) as Point;
}
export function TrackerDemo() {
  const [seconds, seek] = useState(plan[1][1] + 90);
  const [playing, setPlaying] = useState(
    !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(
      () => seek((t) => (t >= end ? begin : Math.min(end, t + speed / 10))),
      100,
    );
    return () => clearInterval(id);
  }, [playing]);
  const route = sample.map((s, i) => ({
    ...s,
    done: seconds >= plan[i + 1][1],
  }));
  const bus: BusInfo = {
    number: "Bus 01",
    id: 0,
    driver: "Amit Sharma",
    phone: "",
    status: "On route",
    departs: clock(begin),
    delay: 0,
    trip: "Active",
    done: route.filter((s) => s.done).length,
    stops: route.length,
    seats: 32,
    riders: 0,
    onboard: 0,
  };
  return (
    <div className="trackDemo">
      <header>
        <div className="trackerLogo">
          <i>
            <Leaf size={23} />
          </i>
          EcoPath
        </div>
        <span>
          <ChevronRight size={16} />
          Student portal
        </span>
        <ThemeButton />
        <a href="#">
          <ArrowLeft size={16} />
          All portals
        </a>
      </header>
      <main>
        <div className="trackHeading">
          <h1>Track my bus</h1>
          <span>
            <Route size={16} />
            Morning pickup · Noida
          </span>
        </div>
        <BusMap
          bus={bus}
          route={route}
          highlight={route[3].id}
          gps={{}}
          demo={{
            seconds,
            playing,
            setPlaying,
            seek,
            point: interpolate(seconds, plan, segments),
            timeline: plan,
          }}
        />
        <footer>
          Demo only · Simulated driver and stops on a recorded OSRM route. No
          device location is collected.
        </footer>
      </main>
    </div>
  );
}

export function MapTools({ map, fit }: { map: L.Map | null; fit: () => void }) {
  return (
    <div className="trackTools">
      <button
        type="button"
        onClick={fit}
        title="Fit route"
        aria-label="Fit route"
      >
        <Maximize size={18} />
      </button>
      <button type="button" onClick={() => map?.zoomIn()} aria-label="Zoom in">
        <Plus size={20} />
      </button>
      <button
        type="button"
        onClick={() => map?.zoomOut()}
        aria-label="Zoom out"
      >
        <Minus size={20} />
      </button>
    </div>
  );
}
export function Scrubber({ demo }: { demo: Omit<Playback, "point"> }) {
  return (
    <div className="playback">
      <button
        type="button"
        disabled={demo.locked}
        onClick={() => demo.setPlaying(!demo.playing)}
        aria-label={demo.playing ? "Pause replay" : "Play replay"}
      >
        {demo.playing ? (
          <Pause size={17} fill="currentColor" />
        ) : (
          <Play size={17} fill="currentColor" />
        )}
      </button>
      <time>{clock(demo.seconds)} AM</time>
      <input
        aria-label="Trip time"
        type="range"
        min={demo.timeline[0][1]}
        max={demo.timeline.at(-1)![1]}
        value={demo.seconds}
        onChange={(e) => demo.seek(+e.target.value)}
      />
      <b>{speed}×</b>
      <button
        type="button"
        onClick={() => demo.seek(demo.timeline[0][1])}
        aria-label="Restart replay"
      >
        <RotateCcw size={17} />
      </button>
    </div>
  );
}

export function useReplay(timeline: Schedule, locked = false) {
  const start = timeline[0][1],
    finish = timeline.at(-1)![1];
  const [seconds, seek] = useState(start + (finish - start) * 0.23);
  const [playing, setPlaying] = useState(
    !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (!playing || locked) return;
    const timer = setInterval(
      () =>
        seek((t) => (t >= finish ? start : Math.min(finish, t + speed / 10))),
      100,
    );
    return () => clearInterval(timer);
  }, [playing, locked, start, finish]);
  return {
    seconds,
    seek,
    playing: playing && !locked,
    setPlaying,
    timeline,
    locked,
  };
}
export function RouteReplay({
  timeline,
  paused,
  compact,
  ...props
}: Props & { timeline: Schedule; paused?: boolean; compact?: boolean }) {
  const replay = useReplay(timeline, paused);
  const [segments] = useState(() => measure(timeline));
  const route = props.route.map((o, i) => ({
    ...o,
    done: timeline[i + 1][1] <= replay.seconds,
  }));
  return (
    <BusMap
      {...props}
      compact={compact}
      bus={{ ...props.bus, trip: "Replay", status: "Simulation" }}
      route={route}
      demo={{
        ...replay,
        point: interpolate(replay.seconds, timeline, segments),
      }}
    />
  );
}
