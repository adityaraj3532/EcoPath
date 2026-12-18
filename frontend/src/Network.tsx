import { useEffect } from "react";
import {
  Pause,
  Play,
  Plus,
  Minus,
  School,
  BusFront,
  LocateFixed,
} from "lucide-react";
import { MapContainer, SVGOverlay, useMap } from "react-leaflet";
import { CRS } from "leaflet";
import "leaflet/dist/leaflet.css";

function Controls({ paused, toggle }: { paused: boolean; toggle: () => void }) {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.fitBounds(
        [
          [0, 0],
          [400, 900],
        ],
        { animate: false },
      );
    };
    fit();
    map.on("resize", fit);
    return () => {
      map.off("resize", fit);
    };
  }, [map]);
  return (
    <div className="absolute z-[500] right-3 bottom-3 grid gap-1">
      {[
        [Plus, "Zoom in", () => map.zoomIn()],
        [Minus, "Zoom out", () => map.zoomOut()],
        [
          LocateFixed,
          "Center map",
          () =>
            map.fitBounds([
              [0, 0],
              [400, 900],
            ]),
        ],
        [paused ? Play : Pause, paused ? "Play" : "Pause", toggle],
      ].map(([Icon, title, click]: any) => (
        <button
          key={title}
          className="bg-white shadow rounded-lg p-2"
          aria-label={title}
          onClick={click}
        >
          <Icon size={16} />
        </button>
      ))}
    </div>
  );
}
export function Network({
  fleet,
  paused,
  set,
  preview,
  selected,
  pick,
}: {
  preview: (i: number) => void;
  paused: boolean;
  set: (p: boolean) => void;
  fleet: import("./records").Records["buses"];
  selected: number;
  pick: (i: number) => void;
}) {
  return (
    <MapContainer
      crs={CRS.Simple}
      center={[200, 450]}
      zoom={-0.5}
      zoomSnap={0.25}
      minZoom={-2}
      maxZoom={1}
      zoomControl={false}
      attributionControl={false}
      scrollWheelZoom={false}
      maxBounds={[
        [-200, -400],
        [600, 1300],
      ]}
      style={{ height: 330, background: "var(--map-base, #eaece6)" }}
    >
      <SVGOverlay
        bounds={[
          [0, 0],
          [400, 900],
        ]}
        attributes={{ viewBox: "0 0 900 400" }}
        interactive
      >
        <defs>
          <pattern
            id="blocks"
            patternUnits="userSpaceOnUse"
            width="126"
            height="91"
            patternTransform="rotate(-18)"
          >
            <rect width="126" height="91" fill="#eeeee9" />
            <path
              d="M0 0H126V91H0Z"
              stroke="white"
              strokeWidth="6"
              fill="none"
            />
            <path
              d="M32 0V91M65 0V91M98 0V91M0 46H126"
              stroke="white"
              strokeWidth="2"
            />
            <path fill="#dee3da" d="M7 6h18v18H7zM70 52h21v31H70z" />
          </pattern>
        </defs>
        <rect
          x="-600"
          y="-450"
          width="2200"
          height="1300"
          fill="url(#blocks)"
        />
        <path
          fill="#c5e5be"
          d="M235 30l90-28 28 77-91 24zM611 221l66-22 27 78-65 23zM380 310h54v70h-54zM152 210h68v47h-68zM737 84h75v50h-75z"
        />
        <path
          d="M-200 440Q260 427 63 212T95 -200"
          fill="none"
          stroke="#a8d9ee"
          strokeWidth="46"
        />
        <path
          stroke="white"
          strokeWidth="10"
          fill="none"
          d="M-100 60L310 310H1000M-50 286L980 0M496 -100L330 600M572 -10L934 420"
        />
        {fleet.map(
          (b, i) =>
            b.active && (
              <g
                key={i}
                className="routeLine"
                opacity={selected < 0 || selected === i ? 1 : 0.16}
              >
                <text
                  x={[165, 490, 740, 756, 640, 307, 137, 109][i]}
                  y={[46, 80, 55, 220, 325, 340, 290, 142][i]}
                  fill="#576362"
                  fontSize="16"
                  fontWeight="600"
                >
                  {b.area}
                </text>
                <path d={b.path} stroke="white" strokeWidth="10" fill="none" />
                <path
                  d={b.path}
                  stroke={b.color}
                  strokeWidth={selected === i ? 9 : 5.5}
                  strokeLinejoin="round"
                  fill="none"
                />
                <g
                  style={{
                    offsetPath: 'path("' + b.path + '")',
                    offsetRotate: "0deg",
                    animation: "trip " + (22 + i * 2) + "s linear infinite",
                    animationDelay: "-" + (4 + (i % 3) * 3) + "s",
                    animationPlayState: paused ? "paused" : "running",
                    pointerEvents: "all",
                    cursor: "pointer",
                  }}
                  onMouseEnter={() => preview(i)}
                  onMouseLeave={() => preview(-1)}
                  onClick={() => pick(i)}
                >
                  <circle
                    r="20"
                    fill={b.color}
                    stroke="white"
                    strokeWidth="4"
                  />
                  <circle
                    r="21"
                    className="beacon"
                    fill="none"
                    stroke={b.color}
                    strokeWidth="2"
                    style={{
                      animationPlayState: paused ? "paused" : "running",
                    }}
                  />
                  <BusFront x="-11" y="-11" size={22} color="white" />
                </g>
              </g>
            ),
        )}
        <circle
          cx="464"
          cy="188"
          r="30"
          fill="#143d35"
          stroke="white"
          strokeWidth="5"
        />
        <School x="448" y="172" color="white" size={32} />
      </SVGOverlay>
      <Controls paused={paused} toggle={() => set(!paused)} />
      <span className="absolute z-[500] left-3 bottom-3 bg-white rounded-md px-2 py-1">
        Simulated routes · Noida
      </span>
    </MapContainer>
  );
}
