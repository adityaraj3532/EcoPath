import { useEffect, useState } from "react";
import { Pane, Polyline, TileLayer } from "react-leaflet";
import type { LatLngTuple } from "leaflet";
import { legs } from "./planning";

const savedRoads = Object.values(legs) as LatLngTuple[][];

// A local HTML launch uses in-memory dispatch, but can still load street tiles.
export function Streets({
  onFallback,
}: {
  onFallback: (failed: boolean) => void;
}) {
  const [revision, refresh] = useState(0);
  const [fallback, showFallback] = useState(!navigator.onLine);
  useEffect(() => {
    const reconnect = () => refresh((n) => n + 1);
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, []);
  useEffect(() => onFallback(fallback), [fallback, onFallback]);

  return (
    <>
      <TileLayer
        key={revision}
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        eventHandlers={{
          tileerror: () => showFallback(true),
          load: ({ target }) => {
            const container: HTMLElement | undefined = target.getContainer();
            if (!container) return;
            const images = Array.from(
              container.querySelectorAll<HTMLImageElement>("img.leaflet-tile"),
            );
            showFallback(!images.some((img) => img.naturalWidth > 0));
          },
        }}
      />
      {fallback && (
        <Pane name="saved-roads" style={{ zIndex: 300, pointerEvents: "none" }}>
          <Polyline
            positions={savedRoads}
            interactive={false}
            pathOptions={{ color: "#82949d", weight: 3, opacity: 0.55 }}
          />
        </Pane>
      )}
    </>
  );
}
