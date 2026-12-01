export type Theme = "sistema" | "claro" | "oscuro";
const KEY = "tema";
const COLORS = { claro: "#F4F1EA", oscuro: "#1A1714" };

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === "claro" || t === "oscuro" ? t : "sistema";
  } catch {
    return "sistema";
  }
}

/** Aplica el tema en <html data-theme> y en la barra del sistema. "sistema" sigue al celular o computador. */
export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "sistema") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t === "oscuro" ? "dark" : "light");
  const dark = t === "oscuro" || (t === "sistema" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? COLORS.oscuro : COLORS.claro));
}

export function setTheme(t: Theme) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* sin almacenamiento: dura esta visita */
  }
  applyTheme(t);
}
