import { fleet, students } from "./fleet";
import { useState } from "react";

export const initial = {
  buses: fleet.map((b, i) => ({
    ...b,
    driver: "Driver " + String(i + 1).padStart(2,"0"),
    phone: "+91 98100 0" + String(1001 + i * 111).slice(-4),
    active: true,
    service: "2027-0" + (1 + (i % 3)) + "-" + String(10 + i * 2),
    notes: "",
  })),
  stops: fleet.flatMap((b, bus) =>
    Array.from({ length: b.stops }, (_, i) => ({
      id: bus * 100 + i,
      bus,
      name: b.area + " · Stop " + (i + 1),
      time: "07:" + String(20 + i * 6).padStart(2, "0"),
    })),
  ),
  pupils: students.map((s, i) => ({
    id: i + 1,
    name: s.name,
    grade: String((i % 10) + 1) + "A",
    stop: fleet.indexOf(s.bus) * 100 + s.stop - 1,
    archived: false,
  })),
};
export type Records = typeof initial;
/** Synthetic registration number derived from the record id. */
export const reg = (id: number) => "EP26-" + String(id).padStart(4, "0");
export type Table = keyof Records;
// v3: mixed 20- and 25-seat demo fleet. Older saved rosters remain separate.
const key = "ecopath.kalyan.v3";
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null") as Records;
    if (!saved) return initial;
    // Older saves predate driver contact and maintenance fields.
    saved.buses = saved.buses.map((b, i) => ({ ...initial.buses[i], ...b }));
    return saved;
  } catch {
    return initial;
  }
}
export function derive(data: Records) {
  const pupils = data.pupils.filter((p) => !p.archived);
  const buses = data.buses.map((b, i) => ({
    ...b,
    riders: pupils.filter((p) =>
      data.stops.some((s) => s.id === p.stop && s.bus === i),
    ).length,
  }));
  return { pupils, buses };
}
export function validate(data: Records) {
  const { buses } = derive(data);
  for (const [i, b] of buses.entries()) {
    if (
      !b.driver.trim() ||
      b.mileage <= 0 ||
      !Number.isInteger(b.seats) ||
      b.seats < 1
    )
      return "Enter valid driver, mileage and capacity.";
    if (b.riders > b.seats || (!b.active && b.riders))
      return (
        b.id +
        " has " +
        b.riders +
        " riders. Reassign students before exceeding capacity or starting maintenance."
      );
    if (
      b.active &&
      buses.some(
        (other, j) =>
          j !== i &&
          other.active &&
          other.driver.trim().toLowerCase() === b.driver.trim().toLowerCase(),
      )
    )
      return "Each active bus needs its own driver.";
  }
  for (const s of data.stops) {
    if (!s.name.trim() || s.time < "06:45" || s.time >= "08:00")
      return "Choose a named stop with a pickup between 06:45 and 07:59, before school starts at 08:00.";
    if (
      data.stops.some(
        (o) =>
          s.id !== o.id &&
          s.bus === o.bus &&
          (s.time === o.time ||
            s.name.trim().toLowerCase() === o.name.trim().toLowerCase()),
      )
    )
      return "Use a distinct stop name and pickup time on this bus.";
  }
  if (
    data.pupils.some(
      (p) =>
        !p.name.trim() ||
        !p.grade.trim() ||
        !data.stops.some((s) => s.id === p.stop),
    )
  )
    return "Enter a name, class and valid stop.";
  return "";
}
export type Admin = {
  id: string;
  logout: () => void;
  name: string;
  records: Records;
  persist: (r: Records) => Promise<void>;
};
export function useRecords(admin?: Admin) {
  const [data, set] = useState(() => admin?.records ?? load()),
    [warning, warn] = useState("");
  function save(next: Records) {
    const error = validate(next);
    if (error) return error;
    try {
      if (!admin) localStorage.setItem(key, JSON.stringify(next));
      warn("");
    } catch {
      warn("Storage unavailable. Changes last only until refresh.");
    }
    set(next);
    return "";
  }
  return { data, save, warning };
}
