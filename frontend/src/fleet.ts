export const fleet = [
  "Gandhare",
  "Khadakpada",
  "Rambaug",
  "Shivaji Chowk",
  "Kalyan Station",
  "Lokgram",
  "Shahad",
  "Gauripada",
  "Adharwadi",
  "Birla College Road",
].map((area, i) => ({
  area,
  id: "Bus " + String(i + 1).padStart(2, "0"),
  color: [
    "#009977",
    "#6961ed",
    "#e58414",
    "#167ad8",
    "#da597e",
    "#078f9e",
    "#9259c5",
    "#608c28",
    "#db8265",
    "#5372aa",
  ][i],
  // Physical capacity. The optimizer reserves one spare seat on each bus.
  seats: [20,25,20,25,25,20,20,25,25,25][i],
  riders: 16,
  stops: i < 8 ? 4 : 3,
  mileage: [6, 6.2, 5.8, 6.5, 6.3, 6, 5.7, 6.4, 6.1, 6.2][i],
  km: 0,
  path: "",
}));
const first =
  "Aarav Aditi Atharva Ananya Om Isha Soham Sai Vedant Riya Pranav Neha Sahil Pooja Yash Tanvi Aditya Anushka Rohit Sneha Nikhil Sanika Kunal Sakshi Akash Meera Arjun Kavya Mihir Ayesha Rohan Gauri Kabir Saanvi Shreyas Amruta Dhruv Vaidehi Aman Zoya".split(
    " ",
  );
const last =
  "Patil Deshmukh Shinde Pawar More Joshi Kale Chavan Naik Kulkarni Jadhav Thakur Shah Iyer Sheikh Khan Sawant Desai Kadam Gupta Singh Nair Mane Bhosale Salvi Kamble Jain Mehta Soni Gaikwad".split(
    " ",
  );
function demoName(i: number) {
  const n = (i * 337 + 113) % (first.length * last.length);
  return first[n % first.length] + " " + last[Math.floor(n / first.length)];
}
export const students = fleet
  .flatMap((bus) =>
    Array.from({ length: bus.riders }, (_, i) => ({
      bus,
      stop: 1 + (i % bus.stops),
    })),
  )
  .map((s, i) => ({ ...s, name: demoName(i) }));
