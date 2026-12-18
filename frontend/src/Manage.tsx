import { useDriverPlan, type DriverPlan } from "./DriverSchedule";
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
import { absentOn, type State, type Action } from "./dispatch";
import { validate, derive, initial, reg, type Records, type Table } from "./records";
type Props = {
  attendance?: { viewDate?: string; showDate: (date: string) => void; state?: State; busy: boolean; act: (a: Action) => Promise<State | undefined> };
  school?: boolean;
  data: Records;
  save: (d: Records) => string;
  page: number;
  selected: number;
  pick: (i: number) => void;
};
export function Drivers(props: Props & { scope: string }) {
  const plan = useDriverPlan(props.data, props.scope);
  return <Manage {...props} plan={plan} />;
}
export function Manage({
  school,
  data,
  save,
  page,
  selected,
  pick,
  plan,
  attendance,
}: Props & { plan?: DriverPlan }) {
  const [filter, setFilter] = useState("All");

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
  const live = attendance?.state;
  const [absentOnly, filterAbsent] = useState(false);
  const viewDate = attendance?.viewDate;
  const absentIds = new Set(live && viewDate
    ? live.pupils.filter(p => absentOn(p, viewDate, live.date)).map(p => p.id)
    : []);
  const rows = data[table]
    .map((_, index) => {
      const s = data.stops[index],
        p = data.pupils[index],
        b = buses[index];
      if (table === "pupils" && p.archived !== archived) return null;
      const marked = table === "pupils" && !archived && absentIds.has(p.id);
      if (table === "pupils" && absentOnly && live && !marked) return null;
      const bus =
        table === "pupils"
          ? stopFor(p.stop).bus
          : table === "stops"
            ? s.bus
            : index;
      if (table !== "buses" && selected >= 0 && bus !== selected) return null;
      if (plan) {
        const { stops, status, riders } = plan.duties[index];
        if (filter !== "All" && status !== filter) return null;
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
                  "ml-auto chip " + (status === "Running" ? "done" : "off")
                }
              >
                {status === "Running"
                  ? "Running tomorrow"
                  : status === "Standby"
                    ? "Standby · No trip"
                    : status}
              </span>
            </div>
            <p>
              {status === "Pending" ? "—" : riders} / {b.seats} seats · Next
              service {b.service || "not set"}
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
              <p>
                {status === "Pending"
                  ? "Awaiting a feasible schedule"
                  : "No pickups tomorrow"}
              </p>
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
        <button key={index} onClick={() => {setCurrent(!!live && viewDate === live.date); open(index)}} className="record">
          <b style={{ borderLeft: "4px solid " + (marked ? "#ef4444" : buses[bus].color) }}>
            {marked && <small className="absenceBadge">Absent</small>} {fields[0]}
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

  const child = live?.pupils.find(row => row.id === p?.id);
  const [current, setCurrent] = useState(false);
  const date = current ? live?.date : live?.nextDate;
  const active = date === live?.date;
  const locked = active && live?.trips.some(t => t !== "Ready");
  const absent = child && live && date && absentOn(child, date, live.date);
  async function submit(form: FormData) {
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
    if (form.has("attendance") && live && child && attendance && date) {
      const present = read("attendance") === "Present";
      if (present === absent) {
        const issue = validate(next);
        if (issue) return warn(issue);
        const result = await attendance.act({
          action: "attendance", id: child.id, version: live.version,
          pickup_date: date, present,
        });
        if (!result) return warn("Attendance could not be saved. Check the pickup date and trip status.");
        attendance.showDate(date);
        if (name === p.name && read("grade") === p.grade && +read("stop") === p.stop)
          return open(undefined);
      }
    }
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
        {table === "pupils" && live && (
          <label>
            <input type="checkbox" checked={absentOnly}
              onChange={() => {toggle(false); filterAbsent(!absentOnly)}} />{" "}
            Absent · {viewDate}
          </label>
        )}
        {table === "pupils" && (
          <label>
            <input
              type="checkbox"
              checked={archived}
              onChange={() => {filterAbsent(false); toggle(!archived)}}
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
      {plan ? (
        <div className="grid gap-3 px-5 pb-5">
          <strong>
            Tomorrow · {plan.date} ·{" "}
            {plan.problem
              ? "Schedule pending"
              : plan.published
                ? "Published"
                : "Provisional"}
          </strong>
          <p>
            {plan.problem
              ? "No feasible route available. Review routes in Optimize."
              : plan.published
                ? "Published pickup times and passenger counts."
                : plan.session
                  ? "Preview includes reported absences. Final assignments publish at 10 PM IST."
                  : "Preview from saved records. Start attendance in Admin portal to publish at 10 PM IST."}
          </p>
          <div className="flex flex-wrap gap-2">
            {["All", "Running", "Standby", "Maintenance", "Pending"].map(
              (name) => {
                const list = buses.filter(
                  (_, i) => name === "All" || plan.duties[i].status === name,
                );
                if (!list.length && name !== filter) return null;
                return (
                  <button
                    type="button"
                    key={name}
                    className={
                      filter === name ? "action" : "px-3 py-2 rounded-xl border"
                    }
                    aria-pressed={filter === name}
                    onClick={() => setFilter(name)}
                  >
                    {name} · {list.length}
                  </button>
                );
              },
            )}
          </div>
          {["Running", "Standby", "Maintenance"].map((name) => {
            const ids = buses
              .filter((_, i) => plan.duties[i].status === name)
              .map((b) => b.id);
            return ids.length ? (
              <p key={name}>
                <b>{name}</b> · {ids.join(", ")}
              </p>
            ) : null;
          })}
          <small>
            {rows.length} of {buses.length} assignments shown · Driver edits
            apply next dispatch session.
          </small>
        </div>
      ) : (
        <div className="row bg-emerald-50/60">
          <p>{rows.length} records · {school ? "School workspace" : "Synthetic data only · Demo workspace"}</p>
          {!school && <button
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
          </button>}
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
                {p && !p.archived && (live && child ? <>
                  {!live.cutoffClosed && <label>Pickup date
                    <select value={date} onChange={e => setCurrent(e.target.value === live.date)}>
                      <option value={live.nextDate}>Tomorrow · {live.nextDate}</option>
                      <option value={live.date}>Today · {live.date}</option>
                    </select>
                  </label>}
                  <label>Attendance · {date}
                    <select key={date + String(absent)} name="attendance" disabled={locked}
                      defaultValue={absent ? "Absent" : "Present"}>
                      <option>Present</option>
                      <option>Absent</option>
                    </select>
                  </label>
                  {locked && <p>Attendance locked because trips have started.</p>}
                </> : <p>{live ? "Student outside the active roster." : "Start attendance to edit pickup status."}</p>)}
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
            <button disabled={attendance?.busy} className="action justify-center">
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
