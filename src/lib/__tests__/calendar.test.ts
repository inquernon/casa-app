import { describe, expect, it } from "vitest";
import { agenda, monthGrid, nth, occurrences } from "../calendar";
import type { CalEvent, EventDone } from "../types";

const ev = (p: Partial<CalEvent>): CalEvent => ({
  id: "e", household_id: "h", kind: "pago", title: "Arriendo", start_date: "2026-12-05", repeat: "mensual", until_date: null,
  amount: 1_200_000, amount_fixed: true, category: "Vivienda", assignee: null, private: false, note: "", active: true, created_by: "u", created_at: "", ...p,
});

describe("calendar", () => {
  it("mensual el 31 cae el último día de los meses cortos", () => {
    const e = ev({ start_date: "2026-01-31" });
    expect([1, 2, 3].map((n) => nth(e, n))).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("anual del 29 de febrero cae el 28 en años no bisiestos", () => {
    expect(nth(ev({ start_date: "2028-02-29", repeat: "anual" }), 1)).toBe("2029-02-28");
  });

  it("lista las fechas del rango y respeta la fecha final", () => {
    expect(occurrences(ev({}), "2026-12-01", "2027-03-31")).toEqual(["2026-12-05", "2027-01-05", "2027-02-05", "2027-03-05"]);
    expect(occurrences(ev({ until_date: "2027-01-31" }), "2026-12-01", "2027-03-31")).toEqual(["2026-12-05", "2027-01-05"]);
    expect(occurrences(ev({ repeat: "quincenal" }), "2026-12-01", "2026-12-31")).toEqual(["2026-12-05", "2026-12-20"]);
    expect(occurrences(ev({ repeat: "no" }), "2027-01-01", "2027-01-31")).toEqual([]);
  });

  it("salta rápido a rangos lejanos sin perder fechas", () => {
    expect(occurrences(ev({ start_date: "2020-01-31" }), "2026-02-01", "2026-03-31")).toEqual(["2026-02-28", "2026-03-31"]);
    expect(occurrences(ev({ start_date: "2020-01-01", repeat: "semanal" }), "2026-11-30", "2026-12-06")).toHaveLength(1);
  });

  it("no muestra eventos pausados", () => {
    expect(occurrences(ev({ active: false }), "2026-12-01", "2026-12-31")).toEqual([]);
  });

  it("marca hecho, vencido, hoy y pendiente", () => {
    const done: EventDone[] = [{ id: "d", household_id: "h", event_id: "e", occurrence: "2026-12-05", done_by: "u", done_on: "2026-12-05", amount: null, money_tx_id: null }];
    const a = agenda([ev({}), ev({ id: "f", title: "Internet", start_date: "2026-12-10" }), ev({ id: "g", title: "Luz", start_date: "2026-12-12" }), ev({ id: "k", title: "Gas", start_date: "2026-12-20" })], done, "2026-12-01", "2026-12-31", "2026-12-12");
    expect(a.map((o) => `${o.event.title}:${o.status}`)).toEqual(["Arriendo:hecho", "Internet:vencido", "Luz:hoy", "Gas:pendiente"]);
  });

  it("arma la cuadrícula de diciembre 2026 empezando en martes", () => {
    const g = monthGrid("2026-12");
    expect(g[0]).toEqual([null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    const last = g[g.length - 1].filter(Boolean);
    expect(last[last.length - 1]).toBe("2026-12-31");
  });
});
