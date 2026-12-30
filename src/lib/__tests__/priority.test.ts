import { describe, expect, it } from "vitest";
import { estimatedCost, menuNeeds, prioritize } from "../priority";
import type { Item, MenuEntry, Purchase, Recipe, RecipeIngredient } from "../types";
import type { DueReason } from "../listLogic";

const item = (id: string, grp: string, over: Partial<Item> = {}): Item => ({
  id, household_id: "h", name: id, grp, unit: "g", buy_qty: 1000, buy_label: "", every_days: 15, pocket: "mercado",
  running_low: false, skip_until: null, place: "D1", note: "", min_stock: 0, sort: 1, active: true, ...over,
});
const buy = (item_id: string, price: number, qty = 1000): Purchase => ({
  id: item_id, household_id: "h", trip_id: "t", item_id, name: item_id, grp: "x", qty, unit: "g", price, pocket: "mercado",
  place: "D1", purchased_on: "2026-12-01", created_by: null, created_at: "",
});

describe("costo esperado", () => {
  it("ajusta el precio de la última compra a la cantidad sugerida", () => {
    expect(estimatedCost(item("carne", "Proteína", { buy_qty: 1400 }), buy("carne", 31917, 1000))).toBe(44684);
    expect(estimatedCost(item("x", "Otro"), null)).toBeNull();
  });
});

describe("orden sugerido", () => {
  const items = [item("jabon", "Aseo"), item("arroz", "Harina"), item("huevos", "Sustituto"), item("carne", "Proteína"), item("cafe", "Despensa")];
  const reasons: Record<string, DueReason> = { jabon: "toca", arroz: "toca", huevos: "agotado", carne: "toca", cafe: "nunca" };
  const due: Record<string, string> = { jabon: "2026-12-10", arroz: "2026-12-20", carne: "2026-12-20" };
  const prices: Record<string, number> = { jabon: 10000, arroz: 9500, huevos: 18000, carne: 32000, cafe: 22000 };
  const run = (needs = new Map<string, number>(), left = 60000) =>
    prioritize(items, (i) => reasons[i.id], (i) => buy(i.id, prices[i.id]), (i) => due[i.id] ?? null, needs, { mercado: left, mascotas: 0 }, "2026-12-29");

  it("primero el menú, luego lo agotado, luego lo más atrasado; a igual atraso, lo esencial y lo barato", () => {
    const p = run(new Map([["carne", 1]]));
    expect(p.map((x) => x.item.id)).toEqual(["carne", "huevos", "jabon", "arroz", "cafe"]);
    expect(p[0].why).toBe("lo pide el menú mañana");
    expect(p[2].why).toBe("ya toca (hace 19 días)");
  });

  it("marca hasta dónde alcanza el presupuesto", () => {
    const p = run();
    expect(p.map((x) => [x.item.id, x.fits])).toEqual([["huevos", true], ["jabon", true], ["arroz", true], ["carne", false], ["cafe", false]]);
    expect(p[2].cumulative).toBe(37500);
  });
});

describe("lo que pide el menú", () => {
  const recipes = [{ id: "r1", household_id: "h", name: "Huevos", meal: "desayuno", minutes: 5, steps: "" }] as Recipe[];
  const plan: MenuEntry[] = Array.from({ length: 14 }, (_, k) => ({ household_id: "h", day: k + 1, meal: "desayuno", recipe_id: "r1" }));
  const ing: RecipeIngredient[] = [{ id: "i", household_id: "h", recipe_id: "r1", item_id: "huevos", qty_m: 1, qty_a: 1 }];
  const items = [item("huevos", "Sustituto", { unit: "unidad" })];
  it("dice el primer día en que falta", () => {
    expect(menuNeeds(plan, recipes, ing, items, new Map([["huevos", 5]]), "2026-11-30", "2026-12-29", []).get("huevos")).toBe(2);
    expect(menuNeeds(plan, recipes, ing, items, new Map([["huevos", 0]]), "2026-11-30", "2026-12-29", []).get("huevos")).toBe(0);
  });
  it("no cuenta las comidas de hoy que ya se marcaron", () => {
    const logs = [{ id: "l", household_id: "h", log_date: "2026-12-29", meal: "desayuno", recipe_id: "r1", who: "ambos", title: "", created_by: null, created_at: "" }] as never[];
    expect(menuNeeds(plan, recipes, ing, items, new Map([["huevos", 1]]), "2026-11-30", "2026-12-29", logs).get("huevos")).toBe(1);
  });
});
