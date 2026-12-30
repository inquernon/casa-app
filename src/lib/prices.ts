import type { Purchase, Unit } from "./types";
import { unitPrice } from "./util";

const keyOf = (p: Purchase) => p.item_id ?? `extra:${p.name.toLowerCase()}`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface PlaceQuote {
  place: string;
  /** Precio por kg, L o unidad (mediana de las últimas 3 compras en ese lugar) */
  unit: number;
  n: number;
}

export interface ItemComparison {
  key: string;
  name: string;
  unit: Unit;
  label: string;
  quotes: PlaceQuote[];
  cheapest: string;
  /** Cuánto más caro es el lugar más caro que el más barato (0,25 = 25 %) */
  spread: number;
}

/**
 * Compara el precio por kg, litro o unidad de cada artículo entre lugares.
 * Solo entran artículos comprados en al menos 2 lugares con la misma unidad y cantidad registrada.
 */
export function compareByPlace(purchases: Purchase[]): ItemComparison[] {
  const groups = new Map<string, Purchase[]>();
  for (const p of purchases) {
    if (!p.trip_id || !p.place || !(Number(p.qty) > 0) || !(Number(p.price) > 0)) continue;
    const k = `${keyOf(p)}|${p.unit}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const out: ItemComparison[] = [];
  for (const [k, list] of groups) {
    const byPlace = new Map<string, Purchase[]>();
    for (const p of list) byPlace.set(p.place, [...(byPlace.get(p.place) ?? []), p]);
    if (byPlace.size < 2) continue;
    const quotes: PlaceQuote[] = [...byPlace].map(([place, ps]) => {
      const recent = [...ps].sort((a, b) => b.purchased_on.localeCompare(a.purchased_on)).slice(0, 3);
      return { place, unit: median(recent.map((p) => unitPrice(Number(p.price), Number(p.qty), p.unit)!.value)), n: ps.length };
    }).sort((a, b) => a.unit - b.unit);
    const last = [...list].sort((a, b) => b.purchased_on.localeCompare(a.purchased_on))[0];
    out.push({
      key: k, name: last.name, unit: last.unit, label: unitPrice(1, 1, last.unit)!.label, quotes,
      cheapest: quotes[0].place, spread: quotes[quotes.length - 1].unit / quotes[0].unit - 1,
    });
  }
  return out.sort((a, b) => b.spread - a.spread || a.name.localeCompare(b.name, "es"));
}

export interface PlaceScore {
  place: string;
  /** Artículos comparados donde este lugar aparece */
  compared: number;
  /** En cuántos fue el más barato */
  wins: number;
  /** Sobreprecio promedio frente al más barato de cada artículo (0 = siempre el más barato) */
  overpay: number;
}

/** Resumen por lugar: dónde conviene comprar, según los artículos comparables. */
export function scorePlaces(cmp: ItemComparison[]): PlaceScore[] {
  const m = new Map<string, { compared: number; wins: number; over: number }>();
  for (const c of cmp) {
    const best = c.quotes[0].unit;
    for (const q of c.quotes) {
      const s = m.get(q.place) ?? { compared: 0, wins: 0, over: 0 };
      s.compared += 1;
      if (q.place === c.cheapest) s.wins += 1;
      s.over += q.unit / best - 1;
      m.set(q.place, s);
    }
  }
  return [...m]
    .map(([place, s]) => ({ place, compared: s.compared, wins: s.wins, overpay: s.over / s.compared }))
    .sort((a, b) => a.overpay - b.overpay || b.wins - a.wins);
}

export interface TripBar {
  tripId: string;
  date: string;
  total: number;
  byPlace: { place: string; total: number }[];
}

/** Cada mercado guardado es una unidad, aunque se haya comprado en varios lugares. */
export function tripBars(purchases: Purchase[], trips: { id: string; trip_date: string }[]): TripBar[] {
  const out: TripBar[] = [];
  for (const t of trips) {
    const ps = purchases.filter((p) => p.trip_id === t.id);
    if (!ps.length) continue;
    const m = new Map<string, number>();
    for (const p of ps) m.set(p.place || "Sin lugar", (m.get(p.place || "Sin lugar") ?? 0) + Number(p.price));
    const byPlace = [...m].map(([place, total]) => ({ place, total })).sort((a, b) => b.total - a.total);
    out.push({ tripId: t.id, date: t.trip_date, total: byPlace.reduce((a, x) => a + x.total, 0), byPlace });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Historial de precio por unidad de un artículo: una entrada por compra. */
export function priceHistory(purchases: Purchase[], key: string) {
  return purchases
    .filter((p) => p.trip_id && `${keyOf(p)}|${p.unit}` === key && Number(p.qty) > 0)
    .map((p) => ({ id: p.id, date: p.purchased_on, place: p.place || "Sin lugar", unit: unitPrice(Number(p.price), Number(p.qty), p.unit)!.value, price: Number(p.price), qty: Number(p.qty) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Claves de artículos con al menos 2 compras (para el selector del historial). */
export function itemsWithHistory(purchases: Purchase[]) {
  const m = new Map<string, { key: string; name: string; n: number }>();
  for (const p of purchases) {
    if (!p.trip_id || !(Number(p.qty) > 0)) continue;
    const k = `${keyOf(p)}|${p.unit}`;
    const e = m.get(k) ?? { key: k, name: p.name, n: 0 };
    e.n += 1;
    m.set(k, e);
  }
  return [...m.values()].filter((e) => e.n >= 2).sort((a, b) => a.name.localeCompare(b.name, "es"));
}
