import { useState } from "react";
import { roads } from "./planning";
import type { Records } from "./records";
type Row = { name: string; grade: string; id: number; metres: number };
export function Import({
  data,
  save,
}: {
  data: Records;
  save: (v: Records) => string;
}) {
  const [rows, set] = useState<Row[]>([]),
    [msg, M] = useState("");
  async function parse(file: File) {
    try {
      if (file.size > 100000) throw Error("Use a file under 100 KB.");
      const [header, ...lines] = (await file.text()).trim().split(/\r?\n/);
      if (
        header.trim().toLowerCase() !== "name,class,latitude,longitude" ||
        !lines.length ||
        lines.length > 500
      )
        throw Error("Expected the four headers and 1–500 students.");
      const parsed = lines.map((line, i) => {
        const [name, grade, y, x, ...rest] = line
          .split(",")
          .map((s) => s.trim());
        if (
          !name ||
          name.length > 60 ||
          !grade ||
          grade.length > 12 ||
          !x ||
          !y ||
          rest.length ||
          !Number.isFinite(+x) ||
          !Number.isFinite(+y)
        )
          throw Error("Check row " + (i + 2));
        const nearest = roads.points
          .map(([lng, lat], k) => ({
            id: roads.ids[k],
            metres: Math.round(
              Math.hypot(110900 * (lat - Number(y)), 105000 * (lng - Number(x))),
            ),
          }))
          .filter((p) => p.id >= 0)
          .sort((a, b) => a.metres - b.metres)[0];
        if (nearest.metres > 500)
          throw Error("No mapped pickup within 500 m for row " + (i + 2));
        return { name, grade, ...nearest };
      });
      set(parsed);
      M("");
    } catch (e) {
      set([]);
      M(String(e));
    }
  }
  return (
    <details className="panel p-5">
      <summary className="cursor-pointer font-bold">
        Import locations and group nearby students
      </summary>
      <p>
        Simple CSV with headers name,class,latitude,longitude. Use synthetic
        data only. We group nearby students at mapped stops within 500 m in a
        straight line. Confirm safe walking access and road safety manually.
      </p>
      <input
        type="file"
        accept=".csv"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) parse(f);
          e.target.value = "";
        }}
      />
      {rows.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = structuredClone(data);
            let id = Math.max(0, ...data.pupils.map((p) => p.id));
            for (const r of rows)
              next.pupils.push({
                id: ++id,
                name: r.name,
                grade: r.grade,
                stop: r.id,
                archived: false,
              });
            const error = save(next);
            M(error || "Import complete");
            if (!error) set([]);
          }}
        >
          <p>
            {rows.length} students · {new Set(rows.map((o) => o.id)).size}{" "}
            shared pickup points
          </p>
          {rows.map((r, i) => (
            <div className="row flex-wrap" key={i}>
              {r.name} · nearest {r.metres} m
              <select
                value={r.id}
                onChange={(e) =>
                  set(
                    rows.map((v, j) =>
                      j === i ? { ...v, id: +e.target.value } : v,
                    ),
                  )
                }
              >
                {data.stops
                  .filter((s) => roads.ids.includes(s.id))
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </select>
            </div>
          ))}
          <label>
            <input required type="checkbox" /> I verified safe access to these
            stops.
          </label>
          <button className="action">Import students</button>
        </form>
      )}
      <p role="status">{msg}</p>
    </details>
  );
}
