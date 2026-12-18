import { useState, useRef, useEffect } from "react";
import {
  BusFront,
  ContactRound,
  Plus,
  Pencil,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { derive, initial, reg, type Records, type Table } from "./records";
type Props = {
  data: Records;
  save: (d: Records) => string;
  page: number;
  selected: number;
  pick: (i: number) => void;
};
export function Manage({ data, save, page, selected, pick }: Props) {
  const drivers = page === 7;
  const [table, change] = useState<Table>(
      page === 2 || drivers ? "buses" : "pupils",
    ),
    [query, search] = useState(""),
    [archived, toggle] = useState(false),
    [edit, open] = useState<number>(),
    [error, warn] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (edit !== undefined) {
      warn("");
      modal.current?.showModal();
    }
  }, [edit]);
  const { buses } = derive(data);
  const stopFor = (id: number) => data.stops.find((s) => s.id === id)!;
  const rows = data[table]
    .map((_, index) => {
      const s = data.stops[index],
        p = data.pupils[index],
        b = buses[index];
      if (table === "pupils" && p.archived !== archived) return null;
      const bus =
        table === "pupils"
          ? stopFor(p.stop).bus
          : table === "stops"
            ? s.bus
            : index;
      if (table !== "buses" && selected >= 0 && bus !== selected) return null;
      if (drivers) {
        const stops = data.stops
          .filter(
            (o) =>
              o.bus === index &&
              data.pupils.some((p) => !p.archived && p.stop === o.id),
          )
          .sort((a, b) => a.time.localeCompare(b.time));
        const status = !b.active
          ? "Maintenance"
          : b.riders
            ? "In service"
            : "Standby";
        const terms = [
          b.driver,
          b.phone,
          b.id,
          b.area,
          status,
          ...stops.map((o) => o.name),
        ]
          .join(" ")
          .toLowerCase();
        if (
          !terms
            .replace(/\s/g, "")
            .includes(query.toLowerCase().replace(/\s/g, ""))
        )
          return null;
        return (
          <section key={b.id} className="driverCard">
            <div className="flex items-center gap-3">
              <span className="tile">
                <ContactRound size={20} />
              </span>
              <div className="grow min-w-0">
                <strong>{b.driver}</strong>
                <p>{b.phone || "No contact saved"}</p>
              </div>
              <button
                type="button"
                aria-label={"Edit " + b.driver}
                className="p-2"
                onClick={() => open(index)}
              >
                <Pencil size={16} />
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <BusFront size={18} color={b.color} />
              <b>{b.id}</b>
              <span>· {b.area}</span>
              <span
                className={
                  "ml-auto chip " + (status === "In service" ? "done" : "off")
                }
              >
                {status}
              </span>
            </div>
            <p>
              {b.riders} / {b.seats} seats · Next service{" "}
              {b.service || "not set"}
            </p>
            {stops.length ? (
              <details>
                <summary>
                  {stops.length} pickup stops · Starts {stops[0].time}
                </summary>
                {stops.map((o) => (
                  <p key={o.id}>
                    {o.time} · {o.name}
                  </p>
                ))}
              </details>
            ) : (
              <p>No pickups assigned</p>
            )}
          </section>
        );
      }
      const fields =
        table === "pupils"
          ? [
              p.name + " (" + reg(p.id) + ")",
              "Class " + p.grade,
              stopFor(p.stop).name,
              stopFor(p.stop).time,
              buses[bus].id,
            ]
          : table === "stops"
            ? [
                s.name,
                s.time,
                buses[bus].id,
                data.pupils.filter((p) => !p.archived && p.stop === s.id)
                  .length + " students",
              ]
            : [
                b.id,
                b.driver + (b.phone ? " · " + b.phone : ""),
                b.area,
                b.riders + " / " + b.seats + " seats",
                b.active
                  ? "In service · next service " + (b.service || "not set")
                  : "Maintenance",
              ];
      if (!fields.join(" ").toLowerCase().includes(query.toLowerCase().trim()))
        return null;
      return (
        <button key={index} onClick={() => open(index)} className="record">
          <b style={{ borderLeft: "4px solid " + buses[bus].color }}>
            {fields[0]}
          </b>
          {fields.slice(1).map((v, i) => (
            <span key={i}>{v}</span>
          ))}
          <Pencil size={15} />
        </button>
      );
    })
    .filter(Boolean);
  const index = edit ?? -1,
    p = data.pupils[index],
    s = data.stops[index],
    b = buses[index];
  const title = { pupils: "student", stops: "pickup stop", buses: "bus" }[
    table
  ];
  function finish(next: Records) {
    const issue = save(next);
    if (issue) warn(issue);
    else open(undefined);
  }
  function submit(form: FormData) {
    const next = structuredClone(data);
    const read = (k: string) => String(form.get(k) ?? "").trim();
    const name = read("name");
    if (table === "pupils") {
      next.pupils[index < 0 ? next.pupils.length : index] = {
        name,
        id: p?.id ?? next.pupils.length + 1,
        grade: read("grade"),
        stop: +read("stop"),
        archived: false,
      };
    } else if (table === "stops") {
      next.stops[index < 0 ? next.stops.length : index] = {
        id: s?.id ?? Math.max(...data.stops.map((o) => o.id)) + 1,
        name,
        time: read("time"),
        bus: +read("bus"),
      };
    } else if (drivers) {
      next.buses[index].driver = read("driver");
      next.buses[index].phone = read("phone");
    } else
      next.buses[index] = {
        ...b,
        driver: read("driver"),
        phone: read("phone"),
        service: read("service"),
        notes: read("notes"),
        active: form.has("active"),
        seats: +read("seats"),
        mileage: +read("mileage"),
      };
    finish(next);
  }
  return (
    <section className="panel manage">
      <div className="row flex-wrap">
        {page === 1 && (
          <div className="flex gap-3">
            {(["pupils", "stops"] as const).map((t) => (
              <button
                key={t}
                className={
                  t === table
                    ? "font-extrabold text-emerald-700 underline underline-offset-8"
                    : ""
                }
                onClick={() => {
                  change(t);
                  search("");
                }}
              >
                {t === "pupils" ? "Students" : "Pickup stops"}
              </button>
            ))}
          </div>
        )}
        <span className="inline-flex gap-2 items-center text-gray-500">
          <Search size={16} />
          <input
            placeholder={
              drivers ? "Search driver, phone, bus or stop" : "Search records"
            }
            aria-label={drivers ? "Search drivers" : "Search records"}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </span>
        {page === 1 && (
          <select
            aria-label="Filter bus"
            value={selected}
            onChange={(e) => pick(+e.target.value)}
          >
            <option value={-1}>All buses</option>
            {buses.map((o, i) => (
              <option key={i} value={i}>
                {o.id}
              </option>
            ))}
          </select>
        )}
        {table === "pupils" && (
          <label>
            <input
              type="checkbox"
              checked={archived}
              onChange={() => toggle(!archived)}
            />{" "}
            Archived
          </label>
        )}
        {page === 1 && (
          <button className="action" onClick={() => open(-1)}>
            <Plus size={16} />
            Add {title}
          </button>
        )}
      </div>
      {drivers ? (
        <p className="px-5 pb-4">
          {rows.length} of {buses.length} assignments · Edits apply to the next
          dispatch session.
        </p>
      ) : (
        <div className="row bg-emerald-50/60">
          <p>{rows.length} records · Synthetic data only · Demo workspace</p>
          <button
            className="flex gap-1 items-center"
            onClick={() => {
              if (
                confirm(
                  "Discard all demo changes and restore the original 160 students?",
                )
              ) {
                save(initial);
                pick(-1);
                search("");
                toggle(false);
              }
            }}
          >
            <RotateCcw size={14} />
            Reset demo
          </button>
        </div>
      )}
      {rows.length ? (
        drivers ? (
          <div className="driverGrid">{rows}</div>
        ) : (
          rows
        )
      ) : (
        <p className="p-8">
          No matching records. Try another bus or search term.
        </p>
      )}
      {edit !== undefined && (
        <dialog ref={modal} onCancel={() => open(undefined)}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit(new FormData(e.currentTarget));
            }}
          >
            <div className="flex justify-between">
              <strong>
                {index < 0
                  ? "Add"
                  : table === "pupils" && p.archived
                    ? "Restore"
                    : "Edit"}{" "}
                {drivers ? "driver ·" : title} {table === "buses" && b.id}
              </strong>
              <button
                type="button"
                aria-label="Close"
                onClick={() => open(undefined)}
              >
                <X size={20} />
              </button>
            </div>
            {page === 1 && (
              <label>
                Name
                <input
                  name="name"
                  required
                  maxLength={60}
                  defaultValue={table === "pupils" ? p?.name : s?.name}
                />
              </label>
            )}
            {table === "pupils" && (
              <>
                <label>
                  Class
                  <input
                    required
                    name="grade"
                    maxLength={12}
                    defaultValue={p?.grade}
                  />
                </label>
                <label>
                  Bus and pickup stop
                  <select
                    required
                    name="stop"
                    defaultValue={
                      p?.stop ??
                      data.stops.find((o) => o.bus === selected)?.id ??
                      ""
                    }
                  >
                    <option value="">Choose a stop</option>
                    {data.stops.map((o) => (
                      <option
                        value={o.id}
                        key={o.id}
                        disabled={!buses[o.bus].active}
                      >
                        {buses[o.bus].id} · {o.name} · {o.time}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {table === "stops" && (
              <>
                <label>
                  Bus
                  <select
                    name="bus"
                    defaultValue={s?.bus ?? Math.max(0, selected)}
                  >
                    {buses.map((o, i) => (
                      <option key={i} value={i}>
                        {o.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Pickup time
                  <input
                    type="time"
                    name="time"
                    min="06:45"
                    max="08:05"
                    required
                    defaultValue={s?.time}
                  />
                </label>
                <p>Changes apply to every student assigned to this stop.</p>
              </>
            )}
            {table === "buses" && (
              <>
                <label>
                  Driver
                  <input
                    required
                    maxLength={50}
                    name="driver"
                    defaultValue={b.driver}
                  />
                </label>
                <label>
                  Driver contact
                  <input
                    type="tel"
                    maxLength={20}
                    name="phone"
                    pattern="[0-9+ ()-]{6,20}"
                    defaultValue={b.phone}
                  />
                </label>
                {!drivers && (
                  <>
                    <label>
                      Passenger seats
                      <input
                        required
                        type="number"
                        name="seats"
                        min="1"
                        max="100"
                        defaultValue={b.seats}
                      />
                    </label>
                    <label>
                      Diesel mileage (km/L)
                      <input
                        required
                        type="number"
                        name="mileage"
                        min="0.1"
                        max="50"
                        step=".1"
                        defaultValue={b.mileage}
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        name="active"
                        defaultChecked={b.active}
                      />{" "}
                      In service (untick while under maintenance)
                    </label>
                    <label>
                      Next service date
                      <input
                        type="date"
                        name="service"
                        defaultValue={b.service}
                      />
                    </label>
                    <label>
                      Maintenance notes
                      <input
                        maxLength={80}
                        name="notes"
                        placeholder="e.g. brake check booked"
                        defaultValue={b.notes}
                      />
                    </label>
                  </>
                )}
              </>
            )}
            {error && (
              <div role="alert" className="text-red-700">
                {error}
              </div>
            )}
            <button className="action justify-center">
              {table === "pupils" && p?.archived
                ? "Restore student"
                : "Save changes"}
            </button>
            {table === "pupils" && p && !p.archived && (
              <button
                className="text-rose-700"
                type="button"
                onClick={() => {
                  const next = structuredClone(data);
                  next.pupils[index].archived = true;
                  finish(next);
                }}
              >
                Archive student
              </button>
            )}
          </form>
        </dialog>
      )}
    </section>
  );
}
