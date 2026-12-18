import { useEffect, useState } from "react";
import { Pane, Polyline, useMap } from "react-leaflet";
import L, { type LatLngTuple } from "leaflet";
import { legs } from "./planning";

const savedRoads = Object.values(legs) as LatLngTuple[][];

// An HTTP error may contain a perfectly decodable PNG. Check the status
// before drawing anything, and never request public tiles from file://.
class StreetsLayer extends L.TileLayer {
  protected createTile(coords: L.Coords, done: L.DoneCallback) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 256;
    fetch(this.getTileUrl(coords), {
      referrerPolicy: "strict-origin-when-cross-origin",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Map service unavailable");
        const bitmap = await createImageBitmap(await response.blob());
        tile.getContext("2d")!.drawImage(bitmap, 0, 0);
        bitmap.close();
        done(undefined, tile);
      })
      .catch((error) => done(error, tile));
    return tile;
  }
}

export function Streets({
  onFallback,
}: {
  onFallback: (failed: boolean) => void;
}) {
  const map = useMap();
  const local = location.protocol === "file:";
  const [fallback, showFallback] = useState(local || !navigator.onLine);
  useEffect(() => {
    if (local) return;
    const reconnect = () => showFallback(false);
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [local]);
  useEffect(() => {
    onFallback(fallback);
    const credit =
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
    if (fallback) return;
    const layer = new StreetsLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      { maxZoom: 19, attribution: credit },
    );
    const fail = () => showFallback(true);
    layer.on("tileerror", fail).addTo(map);
    return () => {
      layer.off("tileerror", fail);
      layer.remove();
    };
  }, [map, fallback, onFallback]);
  return (
    <>
      {fallback && (
        <Pane name="saved-roads" style={{ zIndex: 300, pointerEvents: "none" }}>
          <Polyline
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
            positions={savedRoads}
            interactive={false}
            pathOptions={{ color: "#82949d", weight: 3, opacity: 0.55 }}
          />
        </Pane>
      )}
    </>
  );
}
