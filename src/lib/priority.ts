import type { Item, MealLog, MenuEntry, Pocket, Purchase, Recipe, RecipeIngredient } from "./types";
import { cycleDay, recipeFor, shortages } from "./menu";
import { MEALS } from "./types";
import { addDays, daysBetween } from "./util";
import type { DueReason } from "./listLogic";

/** Qué tan esencial es el grupo: 0 = comida base, 1 = despensa y mascotas, 2 = aseo y otros */
const ESSENTIAL: Record<string, number> = {
  Proteína: 0, Sustituto: 0, Lácteo: 0, Harina: 0, Verdura: 0, Fruta: 0, Grasa: 0,
  Despensa: 1, Mascotas: 1, Aseo: 2, Otro: 2,
};
const essential = (g: string) => ESSENTIAL[g] ?? 2;

/** Costo esperado: precio de la última compra ajustado a la cantidad sugerida (si la unidad es la misma). */
export function estimatedCost(i: Item, last: Purchase | null): number | null {
  if (!last) return null;
  const price = Number(last.price);
  const qty = Number(last.qty);
  const want = Number(i.buy_qty);
  if (qty > 0 && want > 0 && last.unit === i.unit) return Math.round((price / qty) * want);
  return Math.round(price);
}

/**
 * Artículos que hacen falta para el menú de los próximos días, con el primer día en que faltan
 * (0 = hoy). Va sumando lo que piden las comidas día a día contra lo que hay en la despensa.
 * Hoy solo cuentan las comidas que no se han marcado.
 */
export function menuNeeds(
  plan: MenuEntry[], recipes: Recipe[], ingredients: RecipeIngredient[], items: Item[], stock: Map<string, number>,
  menuStart: string, today: string, mealLogs: MealLog[], horizon = 3,
): Map<string, number> {
  const out = new Map<string, number>();
  if (!plan.length) return out;
  const ids: string[] = [];
  for (let d = 0; d <= horizon; d++) {
    const date = addDays(today, d);
    const day = cycleDay(menuStart, date);
    for (const m of MEALS) {
      if (d === 0 && mealLogs.some((l) => l.log_date === date && l.meal === m.id)) continue;
      const r = recipeFor(plan, recipes, day, m.id);
      if (r) ids.push(r.id);
    }
    for (const s of shortages(ids, ingredients, items, stock)) if (!out.has(s.item.id)) out.set(s.item.id, d);
  }
  return out;
}

export interface Priority {
  item: Item;
  /** 0 lo pide el menú pronto · 1 se acabó o se está acabando · 2 ya toca · 3 nunca se ha comprado */
  tier: 0 | 1 | 2 | 3;
  why: string;
  cost: number | null;
  /** Gasto acumulado del bolsillo hasta este artículo (solo artículos con precio) */
  cumulative: number;
  /** true si cabe en lo que queda del presupuesto; null si no tiene precio */
  fits: boolean | null;
}

const when = (d: number) => (d === 0 ? "hoy" : d === 1 ? "mañana" : `en ${d} días`);

/**
 * Orden sugerido para comprar: primero lo que se necesita antes (tiempo) y, a igual urgencia,
 * lo esencial y lo más barato (valor), para que lo importante quepa en el presupuesto.
 */
export function prioritize(
  toBuy: Item[],
  reason: (i: Item) => DueReason | null,
  lastBought: (i: Item) => Purchase | null,
  nextDue: (i: Item) => string | null,
  needs: Map<string, number>,
  budgetLeft: Record<Pocket, number>,
  today: string,
): Priority[] {
  const rows = toBuy.map((item) => {
    const r = reason(item);
    const need = needs.get(item.id);
    const cost = estimatedCost(item, lastBought(item));
    let tier: Priority["tier"];
    let why: string;
    let urgency = 0; // menor = más urgente dentro del nivel
    if (need !== undefined) {
      tier = 0; why = `lo pide el menú ${when(need)}`; urgency = need;
    } else if (r === "agotado" || r === "acabando") {
      tier = 1; why = r === "agotado" ? "se acabó en la despensa" : "se está acabando o lo agregaron";
    } else if (r === "toca") {
      const due = nextDue(item);
      const late = due ? Math.max(0, daysBetween(due, today)) : 0;
      tier = 2; why = late > 0 ? `ya toca (hace ${late} días)` : "ya toca"; urgency = -late;
    } else {
      tier = 3; why = "nunca se ha comprado";
    }
    return { item, tier, why, cost, urgency };
  });
  rows.sort((a, b) =>
    a.tier - b.tier || a.urgency - b.urgency || essential(a.item.grp) - essential(b.item.grp)
    || (a.cost ?? Infinity) - (b.cost ?? Infinity) || a.item.name.localeCompare(b.item.name, "es"));
  const cum: Record<Pocket, number> = { mercado: 0, mascotas: 0 };
  return rows.map(({ item, tier, why, cost }) => {
    if (cost != null) cum[item.pocket] += cost;
    return { item, tier, why, cost, cumulative: cum[item.pocket], fits: cost == null ? null : cum[item.pocket] <= budgetLeft[item.pocket] };
  });
}
