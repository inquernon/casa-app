import type { Unit } from "./types";
import { parseQty } from "./util";

/** Unidad en que se escribe: kg o L para cantidades grandes, g o ml para pequeñas. */
export const BIG: Record<Exclude<Unit, "unidad">, string> = { g: "kg", ml: "L" };

export interface QtyState {
  text: string;
  big: boolean;
}

/** Estado inicial: si la cantidad es de 1 kg / 1 L o más, se muestra en kg / L. */
export function initialQty(unit: Unit, base: number | null | undefined): QtyState {
  const b = Number(base) || 0;
  const big = unit !== "unidad" && (b >= 1000 || b === 0);
  return { text: b ? String(big ? b / 1000 : b).replace(".", ",") : "", big };
}

/** Cantidad en la unidad base (g, ml o unidades). NaN si no es un número. */
export function qtyValue(unit: Unit, s: QtyState): number {
  if (!s.text.trim()) return 0;
  const n = parseQty(s.text);
  return unit !== "unidad" && s.big ? Math.round(n * 1000 * 1000) / 1000 : n;
}

/** Aviso si la cantidad parece escrita en la unidad equivocada (1 g de leche por $20.000). */
export function qtyWarning(unit: Unit, base: number, price: number): string | null {
  if (unit === "unidad" || !(base > 0) || !(price > 0)) return null;
  const perKg = (price / base) * 1000;
  if (base < 20 && perKg > 1000000) return `Son solo ${base} ${unit}. Si fueron ${base} ${BIG[unit]}, cambia la unidad a ${BIG[unit]}.`;
  return null;
}

