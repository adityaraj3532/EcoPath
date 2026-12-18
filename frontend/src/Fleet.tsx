import { useState } from "react";
import { Wrench } from "lucide-react";
import { Chip } from "./Live";
import { distance, inputs, orders, schedule } from "./planning";
import { derive, type Records } from "./records";

const today = () => new Date().toISOString().slice(0, 10);
/** Fleet register: route, availability, maintenance and seats per bus. */
export function FleetTable({
  data,
  pick,
}: {
  data: Records;
  pick: (i: number) => void;
}) {
  const { buses } = derive(data);
  const base = inputs(data),
    paths = orders(data, base);
  const soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const total = buses.reduce((n, b) => n + (b.active ? b.seats : 0), 0);
  const riders = buses.reduce((n, b) => n + b.riders, 0);
  return (
    <section className="panel p-5 grid gap-3">
      <div className="flex flex-wrap gap-3 items-center">
        <strong>Fleet register</strong>
        <span>
          {buses.filter((b) => b.active).length} of {buses.length} buses
          available · {total} seats in service · {riders} assigned ·{" "}
          {total - riders} free
        </span>
      </div>
      <div className="overflow-auto">
        <table className="data">
          <thead>
            <tr>
              <th>Bus</th>
              <th>Driver</th>
              <th>Route</th>
              <th>Total seats</th>
              <th>Assigned</th>
              <th>Free seats</th>
              <th>Availability</th>
              <th>Maintenance</th>
            </tr>
          </thead>
          <tbody>
            {buses.map((b, i) => {
              const stops = data.stops
                .filter((o) => o.bus === i)
                .sort((a, c) => a.time.localeCompare(c.time));
              const km = distance(schedule(paths[i], base));
              const due = !!b.service && b.service <= soon;
              const availability = !b.active
                ? "Under maintenance"
                : b.riders >= b.seats
                  ? "Full"
                  : "Available";
              return (
                <tr key={i} onClick={() => pick(i)} className="cursor-pointer">
                  <td>
                    <b
                      style={{ borderLeft: "4px solid " + b.color }}
                      className="pl-2"
                    >
                      {b.id}
                    </b>
                  </td>
                  <td>
                    {b.driver}
                    <br />
                    <small>{b.phone}</small>
                  </td>
                  <td>
                    {b.area} · {stops.length} stops
                    <br />
                    <small>
                      {stops.length
                        ? stops[0].time + " → " + stops.at(-1)!.time + " · "
                        : ""}
                      {km.toFixed(1)} km
                    </small>
                  </td>
                  <td>{b.seats}</td>
                  <td>{b.riders}</td>
                  <td>{b.active ? b.seats - b.riders : 0}</td>
                  <td>
                    <Chip text={availability} />
                  </td>
                  <td>
                    {b.active ? (
                      <span className="flex items-center gap-1">
                        {due && <Wrench size={14} />}
                        {due
                          ? (b.service < today() ? "Overdue · " : "Due · ") +
                            b.service
                          : "Next service " + (b.service || "not set")}
                      </span>
                    ) : (
                      "In workshop"
                    )}
                    {b.notes && (
                      <>
                        <br />
                        <small>{b.notes}</small>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Select a bus to see its route. Edit driver, contact, seats and
        maintenance in the list below.
      </p>
    </section>
  );
}

export type FleetRow = {
  id: string;
  area: string;
  color: string;
  seats: number;
  riders: number;
  active: boolean;
  km: number;
};
/**
 * Seat use by bus: one bar per bus, its length the bus's seats on a shared
 * scale, split into assigned (accent) and free (neutral) seats. Hover for the
 * exact numbers; the fleet register below is the table view.
 */
export function FleetChart({
  fleet,
  selected,
  preview,
  pick,
  compact,
}: {
  fleet: FleetRow[];
  selected: number;
  preview: (i: number) => void;
  pick: (i: number) => void;
  compact?: boolean;
}) {
  const [tip, setTip] = useState(-1);
  const max = Math.max(1, ...fleet.map((b) => b.seats));
  const live = fleet.filter((b) => b.active);
  const seats = live.reduce((n, b) => n + b.seats, 0),
    assigned = live.reduce((n, b) => n + b.riders, 0);
  const use = seats ? Math.round((100 * assigned) / seats) : 0;
  const ticks = [0, 10, 20, 30].filter((v) => v <= max);
  return (
    <section className={"panel fleetchart" + (compact ? " compact" : "")}>
      <header>
        <div>
          <strong>Seat use by bus</strong>
          <p>
            {seats
              ? use + "% of seats in service are taken"
              : "No buses in service"}
          </p>
        </div>
        <ul className="fc-legend" aria-label="Legend">
          <li>
            <i className="fc-assigned" /> Assigned
          </li>
          <li>
            <i className="fc-free" /> Free
          </li>
          {fleet.some((b) => !b.active) && (
            <li>
              <i className="fc-off" /> In maintenance
            </li>
          )}
        </ul>
      </header>
      {!compact && (
        <div className="fc-kpis">
          <div>
            <b>{use}%</b>
            <span>Seat use</span>
          </div>
          <div>
            <b>{assigned}</b>
            <span>Students assigned</span>
          </div>
          <div>
            <b>{seats - assigned}</b>
            <span>Free seats</span>
          </div>
          <div>
            <b>
              {live.length} / {fleet.length}
            </b>
            <span>Buses in service</span>
          </div>
        </div>
      )}
      <div className="fc-rows">
        {fleet.map((b, i) => {
          const free = Math.max(b.seats - b.riders, 0);
          return (
            <button
              key={i}
              className="fc-row"
              aria-pressed={selected === i}
              aria-label={
                b.id +
                (b.active
                  ? ": " + b.riders + " of " + b.seats + " seats assigned"
                  : ": in maintenance")
              }
              onMouseEnter={() => {
                setTip(i);
                if (b.active) preview(i);
              }}
              onMouseLeave={() => {
                setTip(-1);
                preview(-1);
              }}
              onFocus={() => setTip(i)}
              onBlur={() => setTip(-1)}
              onClick={() => pick(i)}
            >
              <span className="fc-name">
                <i style={{ background: b.color }} />
                <b>{b.id}</b>
                {!compact && <small>{b.area}</small>}
              </span>
              <span className="fc-lane">
                <span
                  className="fc-bar"
                  style={{ width: (100 * b.seats) / max + "%" }}
                >
                  {b.active ? (
                    <>
                      {b.riders > 0 && (
                        <span
                          className="fc-assigned"
                          style={{ flexGrow: b.riders }}
                        />
                      )}
                      {free > 0 && (
                        <span className="fc-free" style={{ flexGrow: free }} />
                      )}
                    </>
                  ) : (
                    <span className="fc-off" style={{ flexGrow: 1 }} />
                  )}
                </span>
              </span>
              <span className="fc-value">
                {b.active ? (
                  <>
                    {b.riders} / {b.seats}
                    <small>{Math.round((100 * b.riders) / b.seats)}%</small>
                  </>
                ) : (
                  <small>In maintenance</small>
                )}
              </span>
              {tip === i && (
                <span className="fc-tip" role="tooltip">
                  <b>
                    {b.id} · {b.area}
                  </b>
                  {b.active ? (
                    <>
                      <span>
                        <i className="fc-assigned" /> Assigned{" "}
                        <em>{b.riders}</em>
                      </span>
                      <span>
                        <i className="fc-free" /> Free <em>{free}</em>
                      </span>
                      <span>
                        Seats <em>{b.seats}</em>
                      </span>
                      <span>
                        Morning route <em>{b.km.toFixed(1)} km</em>
                      </span>
                    </>
                  ) : (
                    <span>Under maintenance · no route</span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="fc-axis" aria-hidden>
        <span />
        <span className="fc-ticks">
          {ticks.map((v) => (
            <i key={v} style={{ left: (100 * v) / max + "%" }}>
              {v}
            </i>
          ))}
        </span>
        <span>seats</span>
      </div>
    </section>
  );
}
