import { useState } from "react";
import type { Child, State } from "./dispatch";
import { clock, minute } from "./planning";
export function Decision({
  p,
  s,
  accept,
}: {
  p: Child;
  s: State;
  accept?: (rejectReason?: string) => void;
}) {
  const [reason, set] = useState(""),
    [checked, C] = useState(false);
  const r = p.request!;
  const can = s.role === "admin" && r.stage === "school" && accept;
  const stop = (s.role === "admin" ? s.stops : s.choices).find(
    (o) => o.id === r.stop,
  );
  const pickup = r.target === "pickup";
  const current = pickup ? p.stop : (p.drop ?? p.stop);
  const currentName = (s.role === "admin" ? s.stops : s.choices).find(o => o.id === current)?.name;
  return (
    <section className="panel grid gap-3 p-5">
      <small>
        {r.origin} request · awaiting {r.stage}
      </small>
      <strong>
        {p.name} · {r.target} → {stop?.name}
      </strong>
      <p>Current {r.target} · {currentName}</p>
      {r.stop === current && <b>Same stop selected. Approval keeps this location.</b>}
      <p>
        {r.name} · {r.grade} {r.note && " · Reason: " + r.note}
      </p>
      <b>
        Pending admin approval{" "}
        {r.preferred && " · Preferred time " + r.preferred}
      </b>
      {can && (
        <>
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => C(e.target.checked)}
            />{" "}
            I verified safe access, route and schedule {pickup && "· " + stop?.time} · Bus{" "}
            {(stop?.bus ?? 0) + 1}
          </label>
          <button
            className="action"
            type="button" disabled={!checked}
            onClick={() => accept()}
          >
            Approve change
          </button>
          <label>Rejection reason
          <input
            value={reason}
            maxLength={120}
            placeholder="Reason for rejection"
            onChange={(e) => set(e.target.value)}
          />
          </label>
          <button type="button" disabled={!reason.trim()} onClick={() => accept(reason.trim())}>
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
        {s.stop && `Bus ${s.stop.bus + 1} · `}
        {m.trip} · {m.available} of {m.capacity} seats free
      </strong>
      <p>
        {m.onboard} onboard · {m.capacity - m.available - m.onboard} reserved ·{" "}
        {m.delay} min delay · One seat held in reserve per bus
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
