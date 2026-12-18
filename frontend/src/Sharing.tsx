import { useState, useEffect } from "react";
import { CarFront, BusFront, ShieldCheck } from "lucide-react";
import type { Records } from "./records";
import { roads, minute } from "./planning";

export function groups(data: Records) {
  const eligible = data.pupils.filter(
    (p) => !p.archived && p.id % 3 === 1 && roads.ids.includes(p.stop),
  );
  const used = new Set<number>();
  const stop = (id: number) => data.stops.find((s) => s.id === id)!;
  return eligible.flatMap((a) => {
    if (used.has(a.id)) return [];
    const options = eligible
      .filter((b) => b.id !== a.id && !used.has(b.id))
      .map((b) => {
        const i = roads.ids.indexOf(a.stop),
          j = roads.ids.indexOf(b.stop);
        const metres = roads.d[i][j],
          delay = Math.max(0, roads.t[i][j] + roads.t[j][0] - roads.t[i][0]);
        const gap = Math.abs(
          minute(stop(a.stop).time) - minute(stop(b.stop).time),
        );
        return { b, metres, delay, gap, score: metres + delay * 3 + gap * 60 };
      })
      .filter((o) => o.metres <= 1500 && o.delay <= 600 && o.gap <= 10)
      .sort((a, b) => a.score - b.score);
    if (!options.length) return [];
    const { b, metres, delay } = options[0];
    used.add(a.id);
    used.add(b.id);
    return [
      {
        a,
        b,
        metres,
        delay,
        area: stop(a.stop).name,
        key: [
          a.id,
          b.id,
          a.stop,
          b.stop,
          stop(a.stop).time,
          stop(b.stop).time,
        ].join("-"),
      },
    ];
  });
}
export function Pool({
  matches,
  approved,
  update,
}: {
  matches: ReturnType<typeof groups>;
  approved: string[];
  update: (v: string[]) => void;
}) {
  const [checks, set] = useState<string[]>([]);
  return (
    <>
      <section className="panel p-5">
        <strong>
          {matches.length} potential pairs ·{" "}
          {matches.filter((m) => approved.includes(m.key)).length} confirmed
        </strong>
        <p>
          Simulated guardian opt-ins and two-seat verified drivers. Same school,
          within 1.5 km and 10 minutes. Confirm both guardians to include a pair
          in the simulator.
        </p>
      </section>
      <div className="grid lg:grid-cols-2 gap-4">
        {matches.map((m) => {
          const yes = approved.includes(m.key);
          return (
            <section key={m.key} className="panel p-5 grid gap-3">
              <CarFront color="#068469" />
              <strong>
                {m.a.name} + {m.b.name}
              </strong>
              <p>
                {m.area} ·{" "}
                {m.metres ? Math.round(m.metres) + " m apart" : "Shared pickup"}{" "}
                · {Math.ceil(m.delay / 60)} min added driving
              </p>
              {!yes &&
                [0, 1].map((n) => (
                  <label key={n}>
                    <input
                      type="checkbox"
                      checked={checks.includes(m.key + n)}
                      onChange={(e) =>
                        set(
                          e.target.checked
                            ? [...checks, m.key + n]
                            : checks.filter((x) => x !== m.key + n),
                        )
                      }
                    />{" "}
                    Guardian {n + 1} approves
                  </label>
                ))}
              <button
                disabled={
                  !yes && ![0, 1].every((n) => checks.includes(m.key + n))
                }
                className="action"
                onClick={() => {
                  set(checks.filter((k) => !k.startsWith(m.key)));
                  update(
                    yes
                      ? approved.filter((k) => k !== m.key)
                      : [...approved, m.key],
                  );
                }}
              >
                {yes ? "Confirmed · Withdraw" : "Confirm carpool"}
              </button>
            </section>
          );
        })}
      </div>
    </>
  );
}

type Trip = {
  id: string;
  mode: string;
  operator?: string;
  capacity: number;
  available: number;
  ticket?: string;
};
const local = location.protocol === "file:";
async function call(
  path: string,
  method = "GET",
  body?: object,
  headers: Record<string, string> = {},
) {
  const res = await fetch("/api/v1/returns" + path, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw Error((await res.json()).detail || "Trip unavailable");
  return (await res.json()) as Trip;
}
export function Rides({ guest = "" }: { guest?: string }) {
  const key = "ecoroute.trip.2" + guest;
  const [trip, set] = useState<Trip | undefined>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      return undefined;
    }
  });
  const [checks, C] = useState<boolean[]>([]),
    [count, N] = useState(1),
    [error, E] = useState(""),
    [busy, W] = useState(false);
  function commit(t: Trip) {
    set(t);
    try {
      localStorage.setItem(key, JSON.stringify(t));
    } catch {
      E("Browser storage unavailable. Keep this tab open.");
    }
  }
  const open = trip?.mode === "Public";
  const ready = [0, 1, 2].every((i) => checks[i]);
  useEffect(() => {
    if (local || (!guest && !trip)) return;
    let active = true;
    const refresh = () =>
      call("/" + (guest || trip?.id))
        .then((t) => {
          if (active)
            set({
              ...t,
              operator: trip?.operator,
              ticket: t.mode === "Public" ? trip?.ticket : undefined,
            });
        })
        .catch(() => {
          if (active) E("Unable to refresh. Check the demo API.");
        });
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [trip?.id, trip?.ticket, trip?.mode, guest]);
  async function act(action: string) {
    W(true);
    E("");
    try {
      if (!trip) {
        commit(
          local
            ? { id: "offline", mode: "School", capacity: 32, available: 32 }
            : await call("", "POST"),
        );
        return;
      }
      const path = "/" + trip.id;
      if (action === "mode" && ready && !guest) {
        const t = local
          ? { ...trip, mode: open ? "School" : "Public", available: 32 }
          : await call(
              path + "/transition",
              "POST",
              {
                empty: true,
                inspected: true,
                schedule_clear: true,
                expected: trip.mode,
              },
              { "x-operator": trip.operator! },
            );
        commit({ ...t, operator: trip.operator, ticket: undefined });
        C([]);
      } else if (
        action === "reserve" &&
        open &&
        !trip.ticket &&
        count <= trip.available
      ) {
        const t = local
          ? {
              ...trip,
              available: trip.available - count,
              ticket:
                "DEMO-" +
                crypto.getRandomValues(new Uint32Array(1))[0].toString(16),
            }
          : await call(path + "/tickets", "POST", { seats: count });
        commit({ ...t, operator: trip.operator });
      } else if (action === "cancel" && trip.ticket) {
        const t = local
          ? { ...trip, available: 32 }
          : await call(path + "/tickets", "DELETE", undefined, {
              "x-ticket": trip.ticket,
            });
        commit({ ...t, ticket: undefined, operator: trip.operator });
      }
    } catch (e) {
      E(String(e));
    } finally {
      W(false);
    }
  }
  return (
    <fieldset className="grid gap-5 min-w-0" disabled={busy}>
      <section className="panel p-6 grid gap-4">
        <small>
          Return service · {local ? "Offline role-play" : "Isolated demo trip"}
        </small>
        <strong>Sector 18 Metro → Botanical Garden</strong>
        <p>09:00 – 09:25 · Direct ride · Next school duty 13:30 · No payment</p>
        {!trip && !guest && (
          <button className="action" onClick={() => act("create")}>
            Start school duty simulation
          </button>
        )}
        {trip && (
          <div className="flex items-center gap-3">
            <BusFront />
            {trip.mode} mode ·{" "}
            {open ? trip.available + " seats left" : "Bookings locked"}
          </div>
        )}
      </section>
      {error && <p role="alert">{error}</p>}
      {trip && !guest && (
        <section className="panel p-6 grid gap-4">
          <strong>Operator safety checklist</strong>
          {[
            open
              ? "Public trip completed and all passengers off"
              : "School drop-off completed and zero students onboard",
            "Cabin inspected and cleared",
            "Authorized and sufficient time before next duty",
          ].map((x, i) => (
            <label key={i}>
              <input
                type="checkbox"
                checked={!!checks[i]}
                onChange={(e) => {
                  const c = checks.slice();
                  c[i] = e.target.checked;
                  C(c);
                }}
              />{" "}
              {x}
            </label>
          ))}
          <button
            disabled={!ready}
            className="action"
            onClick={() => act("mode")}
          >
            <ShieldCheck />
            {open
              ? "Complete trip and close bookings"
              : "Release for public rides"}
          </button>
          {open && !local && (
            <a target="_blank" rel="noopener" href={"#ride/" + trip.id}>
              Open passenger view ↗
            </a>
          )}
        </section>
      )}
      {trip && open && (
        <section className="panel p-6 grid gap-4">
          <strong>Passenger booking</strong>
          {trip.ticket ? (
            <>
              <p>Ticket reference · {trip.ticket}</p>
              <button className="action" onClick={() => act("cancel")}>
                Cancel booking
              </button>
            </>
          ) : (
            <>
              <label>
                Seats
                <select value={count} onChange={(e) => N(+e.target.value)}>
                  {Array.from({ length: 8 }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              </label>
              <button
                disabled={count > trip.available}
                className="action"
                onClick={() => act("reserve")}
              >
                Reserve seats
              </button>
            </>
          )}
        </section>
      )}
    </fieldset>
  );
}
