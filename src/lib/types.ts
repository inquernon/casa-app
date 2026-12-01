export type Unit = "g" | "ml" | "unidad";
export type Pocket = "mercado" | "mascotas";

export const GROUPS = ["Proteína", "Sustituto", "Lácteo", "Harina", "Verdura", "Fruta", "Grasa", "Despensa", "Aseo", "Mascotas", "Otro"] as const;
export const PLACES = ["D1", "Supermu", "Makro", "PriceSmart", "Éxito", "Olímpica"];

/** Posición del grupo en GROUPS (los desconocidos van al final). */
export const groupIndex = (g: string) => {
  const i = (GROUPS as readonly string[]).indexOf(g);
  return i < 0 ? GROUPS.length : i;
};

export interface Household {
  id: string;
  name: string;
  invite_code: string;
  budget_food: number;
  budget_pets: number;
  menu_start: string;
}

export interface Member {
  household_id: string;
  user_id: string;
  display_name: string;
}

export interface Item {
  id: string;
  household_id: string;
  name: string;
  grp: string;
  unit: Unit;
  buy_qty: number;
  buy_label: string;
  /** Cada cuántos días se compra; null = "cuando se acabe" */
  every_days: number | null;
  pocket: Pocket;
  /** Alguien lo marcó como "se está acabando" */
  running_low: boolean;
  /** "Quitado de este mercado": no vuelve a la lista hasta esta fecha (incluida) */
  skip_until: string | null;
  place: string;
  note: string;
  min_stock: number;
  sort: number;
  active: boolean;
}

export interface Purchase {
  id: string;
  household_id: string;
  trip_id: string | null;
  item_id: string | null;
  name: string;
  grp: string;
  qty: number;
  unit: Unit;
  price: number;
  pocket: Pocket;
  place: string;
  purchased_on: string;
  created_by: string | null;
  created_at: string;
}

export interface Trip {
  id: string;
  household_id: string;
  trip_date: string;
  total: number;
  item_count: number;
  places: string[];
  created_by: string | null;
  created_at: string;
}

export interface Movement {
  id: string;
  household_id: string;
  item_id: string;
  delta: number;
  reason: "compra" | "preparacion" | "consumo" | "ajuste";
  ref_id: string | null;
  note: string;
  created_by: string | null;
  created_at: string;
}

/** Bolsillo del presupuesto según el grupo (para artículos extra) */
export const pocketForGroup = (grp: string): Pocket => (grp === "Mascotas" ? "mascotas" : "mercado");

export type TxKind = "ingreso" | "gasto";
export type TxMethod = "efectivo" | "debito" | "credito" | "transferencia";
export const METHODS: { id: TxMethod; label: string }[] = [
  { id: "credito", label: "Tarjeta de crédito" },
  { id: "debito", label: "Débito" },
  { id: "efectivo", label: "Efectivo" },
  { id: "transferencia", label: "Transferencia" },
];
export const EXPENSE_CATS = ["Mercado", "Vivienda", "Servicios", "Transporte", "Vehículo", "Salud", "Educación", "Ocio", "Ropa", "Mascotas", "Deudas", "Regalos", "Otro"];
export const INCOME_CATS = ["Salario", "Honorarios", "Ventas", "Otro"];

export interface MoneyTx {
  id: string;
  household_id: string;
  user_id: string;
  kind: TxKind;
  amount: number;
  category: string;
  method: TxMethod;
  note: string;
  tx_date: string;
  trip_id: string | null;
  created_at: string;
}

/** Totales por persona que devuelve household_money (sin detalle). */
export interface MemberTotals {
  user_id: string;
  display_name: string;
  ingresos: number;
  gastos: number;
}

export type Meal = "desayuno" | "media_manana" | "almuerzo" | "media_tarde" | "cena";
export const MEALS: { id: Meal; label: string }[] = [
  { id: "desayuno", label: "Desayuno" },
  { id: "media_manana", label: "Media mañana" },
  { id: "almuerzo", label: "Almuerzo" },
  { id: "media_tarde", label: "Media tarde" },
  { id: "cena", label: "Cena" },
];
/** Para quién se preparó: define qué porción se descuenta */
export type Who = "ambos" | "mariana" | "alex";

export interface Recipe {
  id: string;
  household_id: string;
  name: string;
  meal: Meal | "tanda";
  minutes: number;
  steps: string;
}

export interface RecipeIngredient {
  id: string;
  household_id: string;
  recipe_id: string;
  item_id: string;
  qty_m: number;
  qty_a: number;
}

export interface MenuEntry {
  household_id: string;
  day: number;
  meal: Meal;
  recipe_id: string;
}

export interface MealLog {
  id: string;
  household_id: string;
  log_date: string;
  meal: Meal;
  recipe_id: string | null;
  who: Who;
  /** Nombre de lo que se preparó (receta del menú u otra cosa) */
  title: string;
  created_by: string | null;
  created_at: string;
}

export type EventKind = "pago" | "mercado" | "tarea" | "recordatorio";
export type Repeat = "no" | "semanal" | "quincenal" | "mensual" | "anual";
export const REPEATS: { id: Repeat; label: string }[] = [
  { id: "no", label: "No se repite" },
  { id: "semanal", label: "Cada semana" },
  { id: "quincenal", label: "Cada 15 días" },
  { id: "mensual", label: "Cada mes" },
  { id: "anual", label: "Cada año" },
];

export interface CalEvent {
  id: string;
  household_id: string;
  kind: EventKind;
  title: string;
  start_date: string;
  repeat: Repeat;
  until_date: string | null;
  amount: number | null;
  amount_fixed: boolean;
  category: string;
  assignee: string | null;
  private: boolean;
  note: string;
  active: boolean;
  created_by: string;
  created_at: string;
}

export interface EventDone {
  id: string;
  household_id: string;
  event_id: string;
  occurrence: string;
  done_by: string | null;
  done_on: string;
  amount: number | null;
  money_tx_id: string | null;
}

export interface HouseLog {
  id: string;
  household_id: string;
  log_date: string;
  kind: "mercado" | "acabando" | "agotado" | "preparacion";
  text: string;
  ref_id: string | null;
  created_at: string;
}
