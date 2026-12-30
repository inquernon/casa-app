import { useState } from "react";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/store";
import { groupIndex, type Purchase } from "../lib/types";
import { errorText, fmtDate, fmtQty, money, parseMoney } from "../lib/util";
import { QtyInput } from "../components/QtyInput";
import { initialQty, qtyValue, qtyWarning } from "../lib/qty";
import { PlacesDatalist, Sheet } from "../components/Sheet";

export function Historial() {
  const { trips, purchases, memberName } = useData();
  const [edit, setEdit] = useState<Purchase | null>(null);
  if (!trips.length) {
    return (
      <div className="card">
        <h2>Historial</h2>
        <p className="muted">Todavía no hay mercados guardados.</p>
      </div>
    );
  }
  return (
    <div className="card">
      <h2>Historial de mercados</h2>
      <p className="muted small">Toca una compra para corregir la cantidad, el valor, el lugar o la fecha, o para borrarla. La despensa, el total y el gasto en Dinero se ajustan solos.</p>
      {trips.map((t) => {
        const ps = purchases
          .filter((x) => x.trip_id === t.id)
          .sort((a, b) => groupIndex(a.grp) - groupIndex(b.grp));
        const who = memberName(t.created_by);
        return (
          <details key={t.id} className="trip">
            <summary className="row spread">
              <span>
                <b>{fmtDate(t.trip_date)}</b>
                <br />
                <span className="muted small">
                  {t.item_count} artículos{t.places.length ? ` · ${t.places.join(", ")}` : ""}
                  {who ? ` · guardó ${who}` : ""}
                </span>
              </span>
              <b className="num">{money(t.total)}</b>
            </summary>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr><th>Artículo</th><th>Lugar</th><th className="r">Valor</th></tr>
                </thead>
                <tbody>
                  {ps.map((x) => (
                    <tr key={x.id} className="clickable" onClick={() => setEdit(x)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setEdit(x)}>
                      <td>{x.name}<br /><span className="muted small">{fmtQty(x.qty, x.unit)}</span>
                        {qtyWarning(x.unit, Number(x.qty), Number(x.price)) && <span className="pill bad" style={{ marginLeft: 6 }}>revisar cantidad</span>}</td>
                      <td>{x.place}</td>
                      <td className="r num">{money(x.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
      {edit && <EditPurchase p={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Corregir o borrar una compra de un mercado ya guardado. */
function EditPurchase({ p, onClose }: { p: Purchase; onClose: () => void }) {
  const { refresh } = useData();
  const [price, setPrice] = useState(String(Math.round(Number(p.price))));
  const [qty, setQty] = useState(() => initialQty(p.unit, Number(p.qty)));
  const [place, setPlace] = useState(p.place);
  const [date, setDate] = useState(p.purchased_on);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  const save = async () => {
    const priceN = parseMoney(price);
    const qtyN = qtyValue(p.unit, qty);
    if (!Number.isFinite(priceN) || priceN < 0) return setErr("Escribe el valor pagado, solo números.");
    if (!Number.isFinite(qtyN) || qtyN < 0) return setErr("La cantidad debe ser un número.");
    setBusy(true);
    const { error } = await supabase.rpc("update_purchase", { p_id: p.id, p_qty: qtyN, p_price: priceN, p_place: place.trim(), p_date: date || null });
    setBusy(false);
    if (error) return setErr(errorText(error));
    await refresh();
    onClose();
  };

  const remove = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("delete_purchase", { p_id: p.id });
    setBusy(false);
    if (error) return setErr(errorText(error));
    await refresh();
    onClose();
  };

  return (
    <Sheet title={`Corregir: ${p.name}`} onClose={onClose}>
      <div className="grid2">
        <label>Valor pagado (COP)<input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <QtyInput unit={p.unit} value={qty} onChange={setQty} label="Cantidad" />
        <label>Lugar<input list="places" value={place} onChange={(e) => setPlace(e.target.value)} /></label>
        <label>Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      {qtyWarning(p.unit, qtyValue(p.unit, qty), parseMoney(price)) && <p className="banner warnbox small">{qtyWarning(p.unit, qtyValue(p.unit, qty), parseMoney(price))}</p>}
      {err && <p className="banner" role="alert">{err}</p>}
      <div className="row spread">
        {confirmDel ? (
          <div className="row">
            <span className="small">¿Borrar esta compra?</span>
            <button className="danger" disabled={busy} onClick={remove}>Sí, borrar</button>
            <button onClick={() => setConfirmDel(false)}>No</button>
          </div>
        ) : (
          <button className="danger" onClick={() => setConfirmDel(true)}>Borrar compra</button>
        )}
        <div className="row">
          <button onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={busy} onClick={save}>Guardar</button>
        </div>
      </div>
      <p className="muted small">Si lo que está mal es el artículo (por ejemplo, quedó como uno repetido), únelo con el correcto en Artículos → Posibles repetidos.</p>
      <PlacesDatalist />
    </Sheet>
  );
}
