import { useState } from "react";
import { useData } from "../lib/store";
import { supabase } from "../lib/supabase";
import { GROUPS, groupIndex, pocketForGroup, type Item, type Unit } from "../lib/types";
import { errorText, fmtQty } from "../lib/util";
import { duplicateGroups, matchScore, normalize, sameItem, search } from "../lib/search";
import { fmtDate } from "../lib/util";
import { PlacesDatalist, Sheet } from "../components/Sheet";

export function Articulos({ onError }: { onError: (m: string | null) => void }) {
  const { household, items, members, userId, refresh, purchases, stock } = useData();
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [q, setQ] = useState("");
  const [merging, setMerging] = useState(false);
  const me = members.find((m) => m.user_id === userId);
  const sorted = [...items].sort((a, b) => groupIndex(a.grp) - groupIndex(b.grp) || a.sort - b.sort);
  const list = q.trim() ? search(sorted, q, (i) => i.name) : sorted;
  const uses = (i: Item) => purchases.filter((p) => p.item_id === i.id).length;
  // Se queda el que tiene más compras; a igualdad, el más antiguo en la lista
  const dups = duplicateGroups(sorted, (i) => i.name).map((g) => [...g].sort((a, b) => uses(b) - uses(a) || a.sort - b.sort));

  // Compras "extra" que no quedaron ligadas a un artículo del catálogo, con el artículo que más se parece
  const loose = (() => {
    const m = new Map<string, { name: string; ids: string[]; last: string }>();
    for (const p of purchases) {
      if (p.item_id) continue;
      const k = normalize(p.name);
      const e = m.get(k) ?? { name: p.name, ids: [], last: "" };
      e.ids.push(p.id);
      if (p.purchased_on > e.last) e.last = p.purchased_on;
      m.set(k, e);
    }
    return [...m.values()]
      .map((e) => ({ ...e, item: sorted.find((i) => sameItem(i.name, e.name)) ?? search(sorted, e.name, (i) => i.name).find((i) => matchScore(e.name, i.name) >= 2) }))
      .filter((e) => e.item);
  })();

  async function link(itemId: string, ids: string[]) {
    setMerging(true);
    const { error } = await supabase.rpc("link_purchases", { p_item: itemId, p_ids: ids });
    setMerging(false);
    onError(error ? errorText(error) : null);
    await refresh();
  }

  async function merge(group: Item[]) {
    const [keep, ...rest] = group;
    setMerging(true);
    for (const d of rest) {
      const { error } = await supabase.rpc("merge_items", { p_keep: keep.id, p_drop: d.id });
      if (error) {
        setMerging(false);
        onError(errorText(error));
        await refresh();
        return;
      }
    }
    setMerging(false);
    onError(null);
    await refresh();
  }

  async function updateHousehold(patch: Record<string, unknown>) {
    const { error } = await supabase.from("households").update(patch).eq("id", household.id);
    onError(error ? errorText(error) : null);
    await refresh();
  }
  async function toggle(i: Item) {
    const { error } = await supabase.from("items").update({ active: !i.active }).eq("id", i.id);
    onError(error ? errorText(error) : null);
    await refresh();
  }

  return (
    <>
      <div className="card">
        <h2>Ajustes del hogar</h2>
        <div className="grid2">
          <label>
            Comida y aseo al mes (COP)
            <input type="number" inputMode="numeric" min={0} step={1000} defaultValue={household.budget_food}
              onBlur={(e) => Number(e.target.value) !== Number(household.budget_food) && updateHousehold({ budget_food: Number(e.target.value) })} />
          </label>
          <label>
            Mascotas al mes (COP)
            <input type="number" inputMode="numeric" min={0} step={1000} defaultValue={household.budget_pets}
              onBlur={(e) => Number(e.target.value) !== Number(household.budget_pets) && updateHousehold({ budget_pets: Number(e.target.value) })} />
          </label>
        </div>
        <p className="muted small">El presupuesto es por mes calendario. Cada artículo vuelve a la lista cuando pasan sus días desde la última compra.</p>
        <div className="row spread">
          <span>
            Código para invitar a la casa: <b className="code">{household.invite_code}</b>
            <br />
            <span className="muted small">Miembros: {members.map((m) => m.display_name).join(", ")}</span>
          </span>
        </div>
        {me && (
          <label>
            Tu nombre en la app
            <input defaultValue={me.display_name} onBlur={async (e) => {
              const v = e.target.value.trim();
              if (!v || v === me.display_name) return;
              const { error } = await supabase.from("household_members").update({ display_name: v })
                .eq("household_id", household.id).eq("user_id", userId);
              onError(error ? errorText(error) : null);
    await refresh();
            }} />
          </label>
        )}
        <div className="row">
          <button onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
        </div>
      </div>

      {loose.length > 0 && (
        <div className="card alert">
          <h2>Compras sin ligar ({loose.length})</h2>
          <p className="muted small">Estas compras se guardaron como "extra", sin el artículo del catálogo. Por eso la lista no sabe que ya se compraron y los vuelve a pedir. Al ligarlas, cuentan como compra del artículo y se suman a la despensa.</p>
          {loose.map((e) => (
            <div className="edit-row" key={e.name}>
              <span className="small">«{e.name}» · {e.ids.length} {e.ids.length === 1 ? "compra" : "compras"}, la última el {fmtDate(e.last)}</span>
              <div className="row">
                <button className="primary" disabled={merging} onClick={() => link(e.item!.id, e.ids)}>Ligar a «{e.item!.name}»</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {dups.length > 0 && (
        <div className="card alert">
          <h2>Posibles repetidos ({dups.length})</h2>
          <p className="muted small">Al unir, las compras, la despensa y las recetas del repetido pasan al primero, y el repetido se borra. Si no son el mismo artículo, déjalos así.</p>
          {dups.map((g) => (
            <div className="edit-row" key={g.map((i) => i.id).join()}>
              {g.map((i, k) => (
                <div className="small" key={i.id}>
                  {k === 0 ? <b>Se queda: {i.name}</b> : <span>Se une: {i.name}</span>}
                  <span className="muted"> · {i.grp} · {uses(i)} compras · hay {fmtQty(Math.max(0, stock.get(i.id) ?? 0), i.unit)}</span>
                </div>
              ))}
              <div className="row">
                <button className="primary" disabled={merging} onClick={() => merge(g)}>Unir en «{g[0].name}»</button>
                {g.length === 2 && <button disabled={merging} onClick={() => merge([g[1], g[0]])}>Mejor dejar «{g[1].name}»</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="row spread">
          <h2>Artículos de la lista</h2>
          <button onClick={() => setEditing({ grp: "Despensa", unit: "unidad", every_days: 30, buy_qty: 1, active: true })}>+ Nuevo</button>
        </div>
        <label>Buscar<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej.: huevo, jabon, mani" /></label>
        {list.map((i) => (
          <div className="edit-row" key={i.id}>
            <div className="row spread">
              <b>{i.name}</b>
              <span className={`pill ${i.active ? "" : "warn"}`}>{!i.active ? "Pausado" : i.every_days ? `Cada ${i.every_days} días` : "Cuando se acabe"}</span>
            </div>
            <span className="muted small">
              {i.grp} · {i.buy_label || fmtQty(i.buy_qty, i.unit)} ({fmtQty(i.buy_qty, i.unit)}){i.place ? ` · ${i.place}` : ""}
            </span>
            <div className="row">
              <button className="link" onClick={() => setEditing(i)}>Editar</button>
              <button className="link" onClick={() => toggle(i)}>{i.active ? "Pausar" : "Reactivar"}</button>
            </div>
          </div>
        ))}
      </div>
      {editing && <ItemSheet item={editing} onClose={() => setEditing(null)} onError={onError} />}
    </>
  );
}

function ItemSheet({ item, onClose, onError }: { item: Partial<Item>; onClose: () => void; onError: (m: string | null) => void }) {
  const { household, refresh } = useData();
  const [f, setF] = useState({
    name: item.name ?? "",
    grp: item.grp ?? "Despensa",
    unit: (item.unit ?? "unidad") as Unit,
    buy_qty: String(item.buy_qty ?? ""),
    buy_label: item.buy_label ?? "",
    every_days: item.every_days == null ? "" : String(item.every_days),
    place: item.place ?? "",
    note: item.note ?? "",
    min_stock: String(item.min_stock ?? 0),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return;
    const days = Number(f.every_days);
    const row = {
      ...f,
      name: f.name.trim(),
      buy_qty: Number(f.buy_qty) || 0,
      min_stock: Number(f.min_stock) || 0,
      every_days: f.every_days.trim() && days > 0 ? Math.round(days) : null,
      pocket: pocketForGroup(f.grp),
    };
    const { error } = item.id
      ? await supabase.from("items").update(row).eq("id", item.id)
      : await supabase.from("items").insert({ ...row, household_id: household.id });
    onError(error ? errorText(error) : null);
    await refresh();
    if (!error) onClose();
  }

  return (
    <Sheet title={item.id ? "Editar artículo" : "Nuevo artículo"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>Nombre<input required value={f.name} onChange={set("name")} /></label>
        <div className="grid2">
          <label>Grupo<select value={f.grp} onChange={set("grp")}>{GROUPS.map((g) => <option key={g}>{g}</option>)}</select></label>
          <label>Cada cuántos días<input type="number" inputMode="numeric" min={1} step={1} placeholder="Vacío = cuando se acabe" value={f.every_days} onChange={set("every_days")} /></label>
        </div>
        <div className="grid2">
          <label>Unidad<select value={f.unit} onChange={set("unit")}><option value="g">Gramos</option><option value="ml">Mililitros</option><option value="unidad">Unidades</option></select></label>
          <label>Cantidad a comprar<input type="number" inputMode="decimal" min={0} step="any" value={f.buy_qty} onChange={set("buy_qty")} /></label>
        </div>
        <label>Cómo se pide en la tienda<input value={f.buy_label} placeholder="3 cubetas, bolsa de 2,5 kg…" onChange={set("buy_label")} /></label>
        <div className="grid2">
          <label>Dónde comprar<input list="places" value={f.place} onChange={set("place")} /></label>
          <label>Stock mínimo<input type="number" inputMode="decimal" min={0} step="any" value={f.min_stock} onChange={set("min_stock")} /></label>
        </div>
        <label>Nota<input value={f.note} onChange={set("note")} /></label>
        <div className="row">
          <button type="submit" className="primary">Guardar</button>
          <button type="button" onClick={onClose}>Cancelar</button>
        </div>
      </form>
      <PlacesDatalist />
    </Sheet>
  );
}
