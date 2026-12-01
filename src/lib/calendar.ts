import type { CalEvent, EventDone } from "./types";
import { addDays, daysBetween } from "./util";

const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Fecha de la repetición n-ésima (n = 0 es la primera). Mensual y anual se ajustan al último día del mes (31 → 30, 29 feb → 28). */
export function nth(e: Pick<CalEvent, "start_date" | "repeat">, n: number): string {
  const [y, m, d] = parts(e.start_date);
  switch (e.repeat) {
    case "semanal": return addDays(e.start_date, 7 * n);
    case "quincenal": return addDays(e.start_date, 15 * n);
    case "mensual": {
      const mm = m - 1 + n;
      const yy = y + Math.floor(mm / 12);
      const mo = (mm % 12) + 1;
      return iso(yy, mo, Math.min(d, lastDay(yy, mo)));
    }
    case "anual": return iso(y + n, m, Math.min(d, lastDay(y + n, m)));
    default: return e.start_date;
  }
}

/** Fechas del evento entre from y to (incluidas). */
export function occurrences(e: Pick<CalEvent, "start_date" | "repeat" | "until_date" | "active">, from: string, to: string): string[] {
  if (!e.active || to < e.start_date) return [];
  const end = e.until_date && e.until_date < to ? e.until_date : to;
  if (e.repeat === "no") return e.start_date >= from && e.start_date <= end ? [e.start_date] : [];
  // Salta directo cerca de "from" para no recorrer años de repeticiones
  let n = 0;
  if (from > e.start_date) {
    const gap = daysBetween(e.start_date, from);
    n = e.repeat === "semanal" ? Math.floor(gap / 7) : e.repeat === "quincenal" ? Math.floor(gap / 15)
      : e.repeat === "mensual" ? Math.max(0, Math.floor(gap / 31) - 1) : Math.max(0, Math.floor(gap / 366) - 1);
  }
  const out: string[] = [];
  for (let guard = 0; guard < 1000; guard++, n++) {
    const d = nth(e, n);
    if (d > end) break;
    if (d >= from) out.push(d);
  }
  return out;
}

export type OccStatus = "hecho" | "vencido" | "hoy" | "pendiente";
export interface Occurrence {
  event: CalEvent;
  date: string;
  done?: EventDone;
  status: OccStatus;
}

/** Todas las repeticiones del rango con su estado, ordenadas por fecha. */
export function agenda(events: CalEvent[], done: EventDone[], from: string, to: string, today: string): Occurrence[] {
  const doneMap = new Map(done.map((d) => [`${d.event_id}|${d.occurrence}`, d]));
  const out: Occurrence[] = [];
  for (const e of events) {
    for (const date of occurrences(e, from, to)) {
      const dn = doneMap.get(`${e.id}|${date}`);
      out.push({ event: e, date, done: dn, status: dn ? "hecho" : date < today ? "vencido" : date === today ? "hoy" : "pendiente" });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.event.title.localeCompare(b.event.title));
}

/** Semanas del mes para la cuadrícula (lunes a domingo); los días fuera del mes van como null. */
export function monthGrid(key: string): (string | null)[][] {
  const [y, m] = key.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = domingo
  const lead = (first + 6) % 7;
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= lastDay(y, m); d++) cells.push(iso(y, m, d));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
