import { useState } from "react";
import { useData } from "../lib/store";
import { supabase } from "../lib/supabase";
import { GROUPS, groupIndex, pocketForGroup, type Item, type Purchase, type Unit } from "../lib/types";
import { buildList, REASON_LABEL, spentByPocket } from "../lib/listLogic";
import { menuNeeds, prioritize, type Priority } from "../lib/priority";
import { matchScore, sameItem, search } from "../lib/search";
import { QtyInput } from "../components/QtyInput";
import { initialQty, qtyValue, qtyWarning } from "../lib/qty";
import { addDays, errorText, fmtDate, fmtQty, money, monthOf, parseMoney, parseQty, todayCO, unitLabel } from "../lib/util";
import { PlacesDatalist, Sheet, Switch } from "../components/Sheet";
import { BudgetCard } from "../components/BudgetCard";
import { MoveSheet } from "../components/MoveSheet";

type BuyTarget = {
  item: Pick<Item, "id" | "name" | "grp" | "unit" | "buy_qty" | "place" | "pocket"> | null;
  extraName?: string;
  extraGrp?: string;
  extraUnit?: Unit;
  existing?: Purchase;
};
type GroupBy = "tienda" | "grupo" | "prioridad";

export function Lista({ onError }: { onError: (msg: string | null) => void }) {
  const { items, purchases, stock, refresh, household, plan, recipes, ingredients, mealLogs } = useData();
  const [buy, setBuy] = useState<BuyTarget | null>(null);
  const [consume, setConsume] = useState<Item | null>(null);
  const [extraOpen, setExtraOpen] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [options, setOptions] = useState<Item | null>(null);
  const [skippedNow, setSkippedNow] = useState<{ item: Item; until: string } | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupBy>(() => {
    try {
      return (localStorage.getItem("lista-agrupar") as GroupBy) || "tienda";
    } catch {
      return "tienda";
    }
  });

  const today = todayCO();
  const { pending, pendingByItem, extras, toBuy, reason, upToDate, whenOut, remaining, nextDue, lastBought, pendingTotal, lastPlace, skipped } =
    buildList(items, purchases, stock, today);

  // Orden sugerido: tiempo (menú, agotado, atraso) y valor (esencial y barato primero, hasta donde alcance)
  const month = monthOf(today);
  const spent = spentByPocket(purchases, month.start, month.end);
  const left = { mercado: (Number(household.budget_food) || 0) - spent.mercado, mascotas: (Number(household.budget_pets) || 0) - spent.mascotas };
  const needs = menuNeeds(plan, recipes, ingredients, items, stock, household.menu_start, today, mealLogs);
  const order = prioritize(toBuy.filter((i) => !pendingByItem.has(i.id)), reason, lastBought, nextDue, needs, left, today);

  function changeGroupBy(g: GroupBy) {
    setGroupBy(g);
    try {
      localStorage.setItem("lista-agrupar", g);
    } catch {
      /* sin almacenamiento local: solo dura esta visita */
    }
  }

  async function unmark(purchase: Purchase) {
    const { error } = await supabase.from("purchases").delete().eq("id", purchase.id);
    onError(error ? errorText(error) : null);
    await refresh();
  }

  async function setRunningLow(i: Item, on: boolean) {
    const { error } = await supabase.from("items").update(on ? { running_low: true, skip_until: null, active: true } : { running_low: false }).eq("id", i.id);
    onError(error ? errorText(error) : null);
    await refresh();
  }

  async function saveTrip() {
    setSaving(true);
    const { error } = await supabase.rpc("save_trip", { p_household: household.id });
    setSaving(false);
    setConfirmSave(false);
    onError(error ? errorText(error) : null);
    await refresh();
  }

  const openBuy = (i: Item | null, pend?: Purchase) =>
    i ? setBuy({ item: i, existing: pend }) : pend && setBuy({ item: null, existing: pend, extraName: pend.name, extraGrp: pend.grp, extraUnit: pend.unit });

  /** Fila para comprar: interruptor, nombre, cantidad sugerida, motivo y lugar */
  /** "Esta vez no": sale de la lista hasta su próximo ciclo; se puede deshacer */
  const skipNow = async (i: Item) => {
    const until = addDays(today, i.every_days ?? 15);
    const { error } = await supabase.from("items").update({ skip_until: until, running_low: false }).eq("id", i.id);
    if (error) return onError(errorText(error));
    setSkippedNow({ item: i, until });
    await refresh();
  };
  const undoSkip = async () => {
    if (!skippedNow) return;
    const { item } = skippedNow;
    const { error } = await supabase.from("items").update({ skip_until: item.skip_until, running_low: item.running_low }).eq("id", item.id);
    if (error) return onError(errorText(error));
    setSkippedNow(null);
    await refresh();
  };

  const buyRow = (i: Item | null, pend: Purchase | undefined, p?: Priority, n?: number) => {
    const name = i?.name ?? pend?.name ?? "";
    const why = i ? reason(i) : null;
    const note = p ? p.why : !i ? "extra" : why && why !== "marcado" ? REASON_LABEL[why] : i.every_days ? `cada ${i.every_days} días` : "";
    const place = pend ? pend.place : i?.place;
    return (
      <div className={`lrow ${pend ? "done" : ""}`} key={i?.id ?? pend?.id}>
        <Switch checked={!!pend} label={`Comprado: ${name}`} onChange={(on) => (on ? i && setBuy({ item: i }) : pend && unmark(pend))} />
        <button className="info" onClick={() => (i && !pend ? setOptions(i) : openBuy(i, pend))}>
          <span className="name">{n ? `${n}. ` : ""}{name}</span>
          <br />
          <span className="qty">
            {pend ? fmtQty(pend.qty, pend.unit) : i ? i.buy_label || fmtQty(i.buy_qty, i.unit) : ""}
            {note ? ` · ${note}` : ""}
          </span>
        </button>
        <span className="price num">
          {pend ? <b>{money(pend.price)}</b> : p?.cost != null ? <span className={p.fits ? "muted small" : "small over"}>≈ {money(p.cost)}</span> : null}
          {place ? <span className={`place ${pend ? "" : "suggested"}`}>{place}</span> : null}
          {i && !pend && <button className="link skip" onClick={() => skipNow(i)} aria-label={`Esta vez no comprar ${name}`}>Esta vez no</button>}
        </span>
      </div>
    );
  };

  /** Fila de lo que no toca: cuándo toca, "se está acabando" y "Consumí" */
  const restRow = (i: Item) => {
    const next = nextDue(i);
    const last = lastBought(i);
    return (
      <div className="edit-row" key={i.id}>
        <div className="row spread">
          <b>{i.name}</b>
          <span className="muted small">{skipped(i) ? `quitado hasta el ${fmtDate(skipped(i)!)}` : next ? `toca el ${fmtDate(next)}` : last ? `última: ${fmtDate(last.purchased_on)}` : "sin compras"}</span>
        </div>
        <div className="row">
          <button className="link" onClick={() => setRunningLow(i, true)}>{skipped(i) ? "Volver a la lista" : "Se está acabando"}</button>
          <button className="link" onClick={() => setConsume(i)}>Consumí</button>
          <button className="link" onClick={() => setBuy({ item: i })}>Comprar ya</button>
        </div>
      </div>
    );
  };

  // Secciones: por tienda sugerida (o lugar de compra si ya está marcado) o por grupo
  const sectionOf = (i: Item | null, pend?: Purchase) =>
    groupBy === "tienda" ? (pend?.place || i?.place || "Sin lugar") : (i?.grp ?? pend?.grp ?? "Otro");
  const rows: { key: string; i: Item | null; pend?: Purchase }[] = [
    ...toBuy.map((i) => ({ key: sectionOf(i, pendingByItem.get(i.id)), i, pend: pendingByItem.get(i.id) })),
    ...extras.map((x) => ({ key: sectionOf(null, x), i: null, pend: x })),
  ];
  const sections = [...new Set(rows.map((r) => r.key))].sort((a, b) =>
    groupBy === "grupo" ? groupIndex(a) - groupIndex(b) : a === "Sin lugar" ? 1 : b === "Sin lugar" ? -1 : a.localeCompare(b, "es"),
  );
  const sortRows = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    groupIndex(a.i?.grp ?? a.pend?.grp ?? "Otro") - groupIndex(b.i?.grp ?? b.pend?.grp ?? "Otro") || (a.i?.sort ?? 999) - (b.i?.sort ?? 999);

  return (
    <>
      <BudgetCard />
      {skippedNow && (
        <div className="banner info-bar" role="status">
          <span><b>{skippedNow.item.name}</b> salió de este mercado. Vuelve el {fmtDate(skippedNow.until)}.</span>
          <button className="link" onClick={undoSkip}>Deshacer</button>
        </div>
      )}

      {pending.length > 0 && (
        <div className="savebar">
          <div className="card row spread">
            <span>
              <b className="num">{money(pendingTotal)}</b>
              <br />
              <span className="muted small">{pending.length} artículo{pending.length === 1 ? "" : "s"} en este mercado</span>
            </span>
            <button className="primary" disabled={saving} onClick={() => setConfirmSave(true)}>
              {saving ? "Guardando…" : "Guardar mercado"}
            </button>
          </div>
        </div>
      )}

      <div className="row spread">
        <span className="muted small">{remaining} por comprar</span>
        <div className="row">
          <div className="seg" role="group" aria-label="Agrupar la lista">
            <button aria-pressed={groupBy === "tienda"} onClick={() => changeGroupBy("tienda")}>Por tienda</button>
            <button aria-pressed={groupBy === "grupo"} onClick={() => changeGroupBy("grupo")}>Por grupo</button>
            <button aria-pressed={groupBy === "prioridad"} onClick={() => changeGroupBy("prioridad")}>Primero</button>
          </div>
          <button className="primary" onClick={() => setAddOpen(true)}>+ Agregar</button>
        </div>
      </div>

      {groupBy !== "prioridad" && order.length > 0 && (
        <div className="card tight first">
          <div className="row spread">
            <h3>Compra primero</h3>
            <button className="link" onClick={() => changeGroupBy("prioridad")}>Ver todo en orden</button>
          </div>
          {order.slice(0, 5).map((p, k) => (
            <div className="firstrow small" key={p.item.id}>
              <b>{k + 1}. {p.item.name}</b>
              <span className="muted"> · {p.why}{p.cost != null ? ` · ≈ ${money(p.cost)}` : ""}</span>
            </div>
          ))}
        </div>
      )}

      {groupBy === "prioridad" && (
        <div className="card tight">
          <h3>En este orden</h3>
          <p className="muted small">
            Primero lo que pide el menú en los próximos días, después lo que se acabó y lo más atrasado. Si dos cosas son igual de urgentes, va primero la comida base y la más barata.
            Quedan {money(Math.max(0, left.mercado))} del presupuesto de comida y aseo; lo marcado en rojo ya no alcanzaría.
          </p>
          {order.map((p, k) => buyRow(p.item, undefined, p, k + 1))}
          {pending.length > 0 && <h3 style={{ marginTop: 12 }}>Ya en el carrito</h3>}
          {pending.map((x) => buyRow(items.find((i) => i.id === x.item_id) ?? null, x))}
          {order.some((p) => p.fits === false) && (
            <p className="small">Si no alcanza: dejen para el próximo mercado lo marcado en rojo, empezando por el final de la lista.</p>
          )}
        </div>
      )}

      {groupBy !== "prioridad" && sections.map((sec) => (
        <div className="card tight" key={sec}>
          <h3>{sec}</h3>
          {rows.filter((r) => r.key === sec).sort(sortRows).map((r) => buyRow(r.i, r.pend))}
        </div>
      ))}
      {groupBy !== "prioridad" && !rows.length && <div className="card"><p className="muted">No hay nada por comprar ahora.</p></div>}

      {upToDate.length > 0 && (
        <details className="card">
          <summary className="row spread"><b>Al día ({upToDate.length})</b><span className="muted small">Ver</span></summary>
          <p className="muted small">Vuelven solos a la lista cuando pasen sus días. Si algo se acaba antes, márquenlo.</p>
          {[...upToDate].sort((a, b) => (nextDue(a) ?? "").localeCompare(nextDue(b) ?? "")).map(restRow)}
        </details>
      )}

      {whenOut.length > 0 && (
        <details className="card">
          <summary className="row spread"><b>Cuando se acabe ({whenOut.length})</b><span className="muted small">Ver</span></summary>
          <p className="muted small">No tienen frecuencia fija. Toquen "Se está acabando" y entran a la lista.</p>
          {[...whenOut].sort((a, b) => groupIndex(a.grp) - groupIndex(b.grp) || a.name.localeCompare(b.name, "es")).map(restRow)}
        </details>
      )}


      {buy && <BuySheet target={buy} lastPlace={lastPlace} onClose={() => setBuy(null)} />}
      {consume && <MoveSheet item={consume} mode="consumo" current={stock.get(consume.id) ?? 0} onClose={() => setConsume(null)} />}
      {extraOpen !== null && (
        <ExtraSheet
          initialName={extraOpen}
          onClose={() => setExtraOpen(null)}
          onNext={(t) => {
            setExtraOpen(null);
            setBuy(t);
          }}
          onError={onError}
        />
      )}
      {addOpen && (
        <AddSheet
          inList={new Set(toBuy.map((i) => i.id))}
          onAdd={async (i) => {
            await setRunningLow(i, true);
            setAddOpen(false);
          }}
          onBuy={(i) => {
            setAddOpen(false);
            setBuy({ item: i });
          }}
          onNew={(name) => {
            setAddOpen(false);
            setExtraOpen(name);
          }}
          onClose={() => setAddOpen(false)}
        />
      )}
      {options && (
        <ItemOptionsSheet
          item={options}
          why={reason(options)}
          onBuy={() => {
            setBuy({ item: options });
            setOptions(null);
          }}
          onClose={() => setOptions(null)}
          onError={onError}
        />
      )}
      {confirmSave && (
        <Sheet title="Guardar mercado" onClose={() => setConfirmSave(false)}>
          <p>
            {pending.length} artículos · <b className="num">{money(pendingTotal)}</b>
            <br />
            <span className="muted small">{[...new Set(pending.map((x) => x.place).filter(Boolean))].join(", ")}</span>
          </p>
          <p className="muted small">Se guarda en el historial con fecha {fmtDate(today)} y lo comprado se suma a la despensa.</p>
          <div className="row">
            <button className="primary" disabled={saving} onClick={saveTrip}>Guardar</button>
            <button onClick={() => setConfirmSave(false)}>Cancelar</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

function BuySheet({ target, lastPlace, onClose }: { target: BuyTarget; lastPlace: string; onClose: () => void }) {
  const { household, refresh } = useData();
  const { item, existing } = target;
  const name = item?.name ?? target.extraName ?? "";
  const unit: Unit = existing?.unit ?? item?.unit ?? target.extraUnit ?? "unidad";
  const [price, setPrice] = useState(existing ? String(existing.price) : "");
  const [place, setPlace] = useState(existing?.place ?? (lastPlace || item?.place || ""));
  const [qty, setQty] = useState(() => initialQty(unit, existing?.qty ?? item?.buy_qty));
  const [confirmQty, setConfirmQty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const priceN = parseMoney(price);
    const qtyN = qtyValue(unit, qty);
    if (!Number.isFinite(priceN)) return setErr("Escribe el valor pagado, solo números.");
    if (!place.trim()) return setErr("Escribe el lugar donde lo compraste.");
    if (!Number.isFinite(qtyN) || qtyN < 0) return setErr("La cantidad debe ser un número.");
    const warn = qtyWarning(unit, qtyN, priceN);
    if (warn && !confirmQty) {
      setConfirmQty(true);
      return setErr(`${warn} Si está bien así, toca otra vez el botón.`);
    }
    setBusy(true);
    setErr(null);
    const row = { price: priceN, place: place.trim(), qty: qtyN, unit };
    const { error } = existing
      ? await supabase.from("purchases").update(row).eq("id", existing.id)
      : await supabase.from("purchases").insert({
          ...row,
          household_id: household.id,
          item_id: item?.id ?? null,
          name,
          grp: item?.grp ?? target.extraGrp ?? "Otro",
          pocket: item?.pocket ?? pocketForGroup(target.extraGrp ?? ""),
        });
    setBusy(false);
    if (error) return setErr(errorText(error));
    await refresh();
    onClose();
  }

  return (
    <Sheet title={name} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <label>
          Valor pagado (COP)
          <input type="text" inputMode="numeric" autoComplete="off" placeholder="12500" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label>
          Lugar
          <input list="places" autoComplete="off" value={place} onChange={(e) => setPlace(e.target.value)} />
        </label>
        <QtyInput unit={unit} value={qty} onChange={(v) => { setQty(v); setConfirmQty(false); }} />
        <p className="muted small">Fecha: {fmtDate(existing?.purchased_on ?? todayCO())} (se guarda sola)</p>
        {err && <p className="banner" role="alert">{err}</p>}
        <div className="row">
          <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : existing ? "Guardar cambios" : "Marcar comprado"}</button>
          <button type="button" onClick={onClose}>Cancelar</button>
          {existing && !existing.trip_id && (
            <button type="button" className="danger" disabled={busy} onClick={async () => {
              setBusy(true);
              const { error } = await supabase.from("purchases").delete().eq("id", existing.id);
              setBusy(false);
              if (error) return setErr(errorText(error));
              await refresh();
              onClose();
            }}>Quitar del carrito</button>
          )}
        </div>
      </form>
      <PlacesDatalist />
    </Sheet>
  );
}

function ExtraSheet({ initialName, onClose, onNext, onError }: { initialName: string; onClose: () => void; onNext: (t: BuyTarget) => void; onError: (m: string | null) => void }) {
  const { household, refresh, items, purchases } = useData();
  const [name, setName] = useState(initialName);
  const inCart = new Set(purchases.filter((p) => !p.trip_id && p.item_id).map((p) => p.item_id!));
  const similar = name.trim().length >= 3
    ? items.filter((i) => !inCart.has(i.id) && (sameItem(i.name, name) || matchScore(name, i.name) >= 2)).slice(0, 4)
    : [];
  const [grp, setGrp] = useState("Despensa");
  const [unit, setUnit] = useState<Unit>("unidad");
  const [keep, setKeep] = useState(true);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (keep) {
      const twin = items.find((i) => sameItem(i.name, name));
      if (twin && !window.confirm(`Ya existe "${twin.name}". ¿Crear "${name.trim()}" de todas formas?`)) return;
      const { data, error } = await supabase
        .from("items")
        .insert({ household_id: household.id, name: name.trim(), grp, unit, buy_qty: 1, every_days: null, pocket: pocketForGroup(grp) })
        .select()
        .single();
      if (error) return onError(errorText(error));
      await refresh();
      onNext({ item: data as Item });
    } else {
      // Si ya existe en el catálogo, se usa ese para que la lista sepa que se compró
      const twin = items.find((i) => sameItem(i.name, name));
      if (twin && window.confirm(`Ya existe "${twin.name}" en el catálogo. ¿Marcar ese como comprado?`)) return onNext({ item: twin });
      onNext({ item: null, extraName: name.trim(), extraGrp: grp, extraUnit: unit });
    }
  }

  return (
    <Sheet title="Artículo extra" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Nombre
          <input required value={name} placeholder="Aceite, detergente…" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="grid2">
          <label>
            Grupo
            <select value={grp} onChange={(e) => setGrp(e.target.value)}>
              {GROUPS.map((g) => <option key={g}>{g}</option>)}
            </select>
          </label>
          <label>
            Unidad
            <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
              <option value="unidad">Unidades</option>
              <option value="g">Gramos</option>
              <option value="ml">Mililitros</option>
            </select>
          </label>
        </div>
        {similar.length > 0 && (
          <div className="banner warnbox">
            <p className="small"><b>¿Ya existe?</b> Para no repetirlo, toca el que es:</p>
            <div className="row">
              {similar.map((i) => (
                <button type="button" key={i.id} onClick={() => onNext({ item: i })}>{i.name}</button>
              ))}
            </div>
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Guardarlo en Artículos para próximos mercados
        </label>
        <div className="row">
          <button type="submit" className="primary">Seguir</button>
          <button type="button" onClick={onClose}>Cancelar</button>
        </div>
      </form>
    </Sheet>
  );
}

/** Agregar a la lista: busca en todo el catálogo (sin importar tildes, mayúsculas, plurales u orden) o crea uno nuevo. */
function AddSheet({ inList, onAdd, onBuy, onNew, onClose }: {
  inList: Set<string>; onAdd: (i: Item) => Promise<void>; onBuy: (i: Item) => void; onNew: (name: string) => void; onClose: () => void;
}) {
  const { items, purchases } = useData();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const inCart = new Set(purchases.filter((p) => !p.trip_id && p.item_id).map((p) => p.item_id!));
  const found = (q.trim()
    ? search(items, q, (i) => i.name)
    : [...items].sort((a, b) => Number(b.active) - Number(a.active) || groupIndex(a.grp) - groupIndex(b.grp) || a.name.localeCompare(b.name, "es"))
  ).slice(0, 40);
  const exact = q.trim() && found.some((i) => sameItem(i.name, q));
  return (
    <Sheet title="Agregar a la lista" onClose={onClose}>
      <label>Buscar<input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej.: huevos, jabón, pasta" /></label>
      <div className="addlist">
        {found.map((i) => {
          const cart = inCart.has(i.id);
          const listed = inList.has(i.id);
          return (
            <button key={i.id} disabled={busy || cart} onClick={async () => {
              if (listed) return onBuy(i);
              setBusy(true);
              await onAdd(i);
              setBusy(false);
            }}>
              <span>
                {i.name}
                {!i.active && <span className="muted small"> · pausado</span>}
                {cart ? <span className="muted small"> · ya en el carrito</span> : listed && <span className="muted small"> · ya en la lista: marcar comprado</span>}
              </span>
              <span className="muted small">{i.buy_label || fmtQty(i.buy_qty, i.unit)}</span>
            </button>
          );
        })}
        {!found.length && <p className="muted small">No está en el catálogo.</p>}
      </div>
      {!exact && <button onClick={() => onNew(q.trim())}>{q.trim() ? `Crear artículo nuevo: «${q.trim()}»` : "Crear artículo nuevo"}</button>}
    </Sheet>
  );
}

/** Opciones de un artículo de la lista: comprarlo, cambiar lo sugerido o quitarlo. */
function ItemOptionsSheet({ item, why, onBuy, onClose, onError }: {
  item: Item; why: ReturnType<ReturnType<typeof buildList>["reason"]>; onBuy: () => void; onClose: () => void; onError: (m: string | null) => void;
}) {
  const { refresh } = useData();
  const [name, setName] = useState(item.name);
  const [grp, setGrp] = useState(item.grp);
  const [label, setLabel] = useState(item.buy_label);
  const [qty, setQty] = useState(String(item.buy_qty ?? ""));
  const [place, setPlace] = useState(item.place);
  const [days, setDays] = useState(item.every_days == null ? "" : String(item.every_days));
  const [busy, setBusy] = useState(false);
  const back = addDays(todayCO(), item.every_days ?? 15);

  const run = async (patch: Partial<Item>) => {
    setBusy(true);
    const { error } = await supabase.from("items").update(patch).eq("id", item.id);
    setBusy(false);
    if (error) return onError(errorText(error));
    await refresh();
    onClose();
  };

  const save = () => {
    const q = parseQty(qty);
    const d = days.trim() ? Number(days) : null;
    if (!Number.isFinite(q) || q < 0) return onError("La cantidad sugerida debe ser un número.");
    if (d !== null && (!Number.isInteger(d) || d <= 0)) return onError("Cada cuántos días: un número entero, o vacío si es cuando se acabe.");
    if (!name.trim()) return onError("El artículo necesita un nombre.");
    return run({ name: name.trim(), grp, pocket: pocketForGroup(grp), buy_label: label.trim(), buy_qty: q, place: place.trim(), every_days: d });
  };

  return (
    <Sheet title={item.name} onClose={onClose}>
      {why && why !== "marcado" && <p className="small muted">En la lista porque: {REASON_LABEL[why]}.</p>}
      <button className="primary" onClick={onBuy}>Marcar comprado</button>
      <h3>Corregir el artículo</h3>
      <div className="grid2">
        <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Grupo
          <select value={grp} onChange={(e) => setGrp(e.target.value)}>
            {GROUPS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label>Cómo se pide<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ej.: 1 paquete de 500 g" /></label>
        <label>Cantidad ({unitLabel(item.unit)})<input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label>Lugar sugerido<input list="places" value={place} onChange={(e) => setPlace(e.target.value)} /></label>
        <label>Cada cuántos días<input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} placeholder="Vacío: cuando se acabe" /></label>
      </div>
      <button disabled={busy} onClick={save}>Guardar cambios</button>
      <h3>Quitar</h3>
      <button disabled={busy} onClick={() => run({ skip_until: back, running_low: false })}>Quitar de este mercado (vuelve el {fmtDate(back)})</button>
      <button className="danger" disabled={busy} onClick={() => run({ active: false, running_low: false })}>Ya no lo compramos (se puede reactivar en Artículos)</button>
      <PlacesDatalist />
    </Sheet>
  );
}
