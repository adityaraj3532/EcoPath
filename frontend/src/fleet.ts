export const fleet = [
  "Sector 12",
  "Sector 22",
  "Sector 34",
  "Sector 50",
  "Sector 44",
  "Sector 37",
  "Sector 18",
  "Sector 15",
].map((area, i) => ({
  area,
  id: "Bus 0" + (i + 1),
  color: [
    "#009977",
    "#6961ed",
    "#e58414",
    "#167ad8",
    "#da597e",
    "#078f9e",
    "#9259c5",
    "#608c28",
  ][i],
  seats: [32, 32, 35, 30, 30, 32, 35, 30][i],
  // About 60% full, as fixed school routes often run: 140 students in all,
  // which the optimizer fits on fewer buses.
  riders: [20, 18, 22, 15, 18, 16, 18, 13][i],
  // Pickup stops on each route (38 in all, matching the road network).
  stops: [5, 5, 6, 4, 5, 4, 5, 4][i],
  km: [16, 14, 20, 18, 12, 15, 17, 16][i],
  mileage: [6, 6.2, 5.8, 6.5, 6.3, 6, 5.7, 6.4][i],
  path: [
    "M135 72L250 72 308 130 406 130 464 188",
    "M555 40L555 104 500 104 500 152 464 188",
    "M818 80L720 80 660 140 558 140 510 188 464 188",
    "M848 238L745 238 700 193 610 193 570 233 509 233 464 188",
    "M733 348L648 348 570 270 520 270 464 214 464 188",
    "M365 364L365 300 446 300 446 206 464 188",
    "M118 318L240 318 305 253 360 253 425 188 464 188",
    "M75 162L185 162 228 205 315 205 332 188 464 188",
  ][i],
}));
export const students = fleet
  .flatMap((bus) =>
    Array.from({ length: bus.riders }, (_, i) => ({
      bus,
      stop: 1 + (i % bus.stops),
    })),
  )
  .map((s, i) => ({ ...s, name: "Student " + String(i + 1).padStart(3, "0") }));
