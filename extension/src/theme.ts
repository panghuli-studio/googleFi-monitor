import { useEffect, useState } from "react";

export type Theme = "system" | "light" | "dark";
const key = "googlefi-theme";
function stored(): Theme {
  const value = localStorage.getItem(key);
  return value === "light" || value === "dark" ? value : "system";
}
export function applyTheme() {
  const theme = stored();
  document.documentElement.style.colorScheme = theme === "system" ? "light dark" : theme;
  document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
}
applyTheme();
export function useTheme() {
  const [theme, update] = useState<Theme>(stored);
  useEffect(() => {
    const sync = () => { applyTheme(); update(stored()); };
    const media = matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", sync); };
  }, []);
  return [theme, (next: Theme) => {
    if (next === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, next);
    applyTheme(); update(next);
  }] as const;
}
