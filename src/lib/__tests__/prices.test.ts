import { describe, expect, it } from "vitest";
import { compareByPlace, itemsWithHistory, outliers, priceHistory, scorePlaces, tripBars } from "../prices";
import type { Purchase } from "../types";

let n = 0;
const p = (item_id: string, place: string, price: number, qty: number, trip_id = "t1", purchased_on = "2026-12-01", unit: Purchase["unit"] = "g"): Purchase => ({
  id: `p${++n}`, household_id: "h", trip_id, item_id, name: item_id, grp: "x", qty, unit, price, pocket: "mercado", place, purchased_on, created_by: null, created_at: "",
});

describe("comparación por lugar", () => {
  const ps = [
    p("arroz", "D1", 9000, 2500), p("arroz", "Supermu", 9500, 2500),          // D1 3.600/kg, Supermu 3.800/kg
    p("leche", "D1", 3300, 1000, "t1", "2026-12-01", "ml"), p("leche", "Supermu", 2900, 1000, "t2", "2026-12-15", "ml"),
    p("aceite", "Supermu", 24000, 500, "t1", "2026-12-01", "ml"), p("aceite", "D1", 20000, 1000, "t2", "2026-12-15", "ml"), // más barato en D1 aunque el valor total es parecido
    p("solo-uno", "D1", 1000, 1),
  ];
  const cmp = compareByPlace(ps);
  it("compara precio por kg o litro, no el valor pagado", () => {
    const aceite = cmp.find((c) => c.name === "aceite")!;
    expect(aceite.cheapest).toBe("D1");
    expect(aceite.quotes.map((q) => [q.place, q.unit])).toEqual([["D1", 20000], ["Supermu", 48000]]);
    expect(aceite.label).toBe("/L");
  });
  it("deja por fuera lo comprado en un solo lugar", () => {
    expect(cmp.map((c) => c.name).sort()).toEqual(["aceite", "arroz", "leche"]);
  });
  it("resume qué lugar sale más barato", () => {
    const s = scorePlaces(cmp);
    expect(s[0].place).toBe("D1");
    expect(s.find((x) => x.place === "D1")).toMatchObject({ compared: 3, wins: 2 });
    expect(s.find((x) => x.place === "Supermu")!.overpay).toBeGreaterThan(0.4);
  });
});

describe("mercados como unidad", () => {
  it("suma cada mercado aunque se haya comprado en varios lugares", () => {
    const ps = [p("a", "D1", 10000, 1, "t1"), p("b", "Supermu", 5000, 1, "t1"), p("c", "D1", 2000, 1, "t1"), p("d", "D1", 7000, 1, "t2")];
    const bars = tripBars(ps, [{ id: "t2", trip_date: "2026-12-15" }, { id: "t1", trip_date: "2026-12-01" }]);
    expect(bars.map((b) => [b.date, b.total])).toEqual([["2026-12-01", 17000], ["2026-12-15", 7000]]);
    expect(bars[0].byPlace).toEqual([{ place: "D1", total: 12000 }, { place: "Supermu", total: 5000 }]);
  });
});

describe("historial de un artículo", () => {
  it("lista cada compra con su precio por kg", () => {
    const ps = [p("x", "D1", 3000, 500, "t1", "2026-12-10"), p("x", "Supermu", 4000, 1000, "t1", "2026-12-01")];
    expect(itemsWithHistory(ps).map((e) => e.key)).toEqual(["x|g"]);
    expect(priceHistory(ps, "x|g").map((h) => [h.place, h.unit])).toEqual([["Supermu", 4000], ["D1", 6000]]);
  });
});

describe("cantidades mal escritas", () => {
  it("deja fuera la compra de 1 ml de leche por $23.200", () => {
    const bad = p("leche", "Importadora", 23200, 1, "t9", "2026-12-20", "ml");
    const ps = [p("leche", "D1", 3867, 1000, "t1", "2026-12-01", "ml"), p("leche", "Supermu", 4100, 1000, "t2", "2026-12-10", "ml"), bad];
    expect([...outliers(ps)]).toEqual([bad.id]);
    const c = compareByPlace(ps).find((x) => x.name === "leche")!;
    expect(c.quotes.map((q) => q.place)).toEqual(["D1", "Supermu"]);
    expect(priceHistory(ps, "leche|ml")).toHaveLength(2);
  });
});
