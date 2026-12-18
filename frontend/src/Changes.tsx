import { useState } from "react";
import type { Child, State, Action } from "./dispatch";
import { clock, minute } from "./planning";
export function Decision({
  p,
  s,
  act,
  accept,
}: {
  p: Child;
  s: State;
  act: (c: Action) => Promise<State | undefined>;
  accept?: () => void;
}) {
  const [reason, set] = useState(""),
    [checked, C] = useState(false);
  const r = p.request!;
  const can = s.role === "admin" ? r.stage === "school" : r.stage === s.role;
  const stop = (s.role === "admin" ? s.stops : s.choices).find(
    (o) => o.id === r.stop,
  );
  function decide(decision: string) {
    return act({
      action: s.role === "admin" ? "review" : "guardian",
      id: p.id,
      request_id: r.uid,
      decision,
      note: reason.trim(),
    });
  }
  return (
    <section className="panel grid gap-3 p-5">
      <small>
        {r.origin} request · awaiting {r.stage}
      </small>
      <strong>
        {p.name} · {r.target} → {stop?.name}
      </strong>
      <p>
        {r.name} · {r.grade} · {r.note}
      </p>
      <div className="flex gap-3">
        <b className={r.stage === "parent" ? "text-amber-700" : ""}>
          1 Guardian {r.stage === "school" ? "✓" : ""}
        </b>
        → <b>2 School</b>
      </div>
      {can && (
        <>
          {accept && (
            <label>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => C(e.target.checked)}
              />{" "}
              I verified safe access, route and schedule · {stop?.time} · Bus{" "}
              {(stop?.bus ?? 0) + 1}
            </label>
          )}
          <button
            className="action"
            disabled={!!accept && !checked}
            onClick={() => (accept ? accept() : decide("approve"))}
          >
            {accept ? "School approve" : "Parent approve"}
          </button>
          <input
            value={reason}
            maxLength={120}
            placeholder="Reason for rejection"
            onChange={(e) => set(e.target.value)}
          />
          <button disabled={!reason.trim()} onClick={() => decide("reject")}>
            Reject request
          </button>
        </>
      )}
    </section>
  );
}
export function Seats({ s }: { s: State }) {
  const m = s.metrics;
  return (
    <section className="panel p-5 grid gap-3">
      <strong>
        {m.trip} · {m.available} of {m.capacity} seats free
      </strong>
      <p>
        {m.onboard} onboard · {m.capacity - m.available - m.onboard} reserved ·{" "}
        {m.delay} min delay
      </p>
      <progress
        className="w-full accent-emerald-700"
        max={m.capacity || 1}
        value={m.capacity - m.available}
      />
      {s.stop && (
        <p>
          Pickup ETA {clock((minute(s.stop.time) + m.delay - 405) * 60)}{" "}
          (schedule + reported delay) · Return drop-off {s.drop}
        </p>
      )}
      {s.child?.present && s.published && s.child.footprint != null && (
        <p>
          Estimated share of trip emissions · {s.child.footprint.toFixed(2)} kg
          CO₂ per assigned passenger
        </p>
      )}
      {m.segments.map((o) => (
        <p key={o.name}>
          After {o.name} · {o.available} free
        </p>
      ))}
    </section>
  );
}
