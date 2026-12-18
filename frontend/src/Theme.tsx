import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import "./theme.css";

const key = "ecopath.theme";
const root = document.documentElement;
function initialTheme() {
  try {
    const saved = localStorage.getItem(key);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* Storage may be disabled in standalone mode. */
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
root.dataset.theme = initialTheme();

export function ThemeButton() {
  const [dark, setDark] = useState(root.dataset.theme === "dark");
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  function toggle() {
    const theme = dark ? "light" : "dark";
    root.dataset.theme = theme;
    setDark(!dark);
    try {
      localStorage.setItem(key, theme);
    } catch {
      /* Keep this tab's choice. */
    }
  }
  return (
    <button
      type="button"
      className="themeButton"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {dark ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  );
}
