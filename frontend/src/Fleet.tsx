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
