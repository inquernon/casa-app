import { useState } from "react";
import { useData } from "../lib/store";
import { fmtDate, fmtQty, money, monthLabel, todayCO, unitPrice } from "../lib/util";
import { compareByPlace, itemsWithHistory, outliers, priceHistory, scorePlaces, tripBars } from "../lib/prices";
import type { Purchase } from "../lib/types";

const pct = (x: number) => `${Math.round(x * 100)} %`;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short" });

function HBars({ entries }: { entries: [string, number][] }) {
  const max = Math.max(1, ...entries.map((e) => e[1]));
  return (
    <div className="hbars">
      {entries.map(([k, v]) => (
        <div className="hbar" key={k}>
          <span>{k}</span>
          <span className="track"><i style={{ width: `${(v / max) * 100}%` }} /></span>
          <span className="v num">{money(v)}</span>
        </div>
      ))}
    </div>
  );
}

/** Un color fijo por lugar, para que se reconozca en todas las gráficas. */
function placeColors(places: string[]) {
  const sorted = [...new Set(places)].sort((a, b) => a.localeCompare(b, "es"));
  return (place: string) => `var(--c${(sorted.indexOf(place) % 6) + 1})`;
}

function Legend({ places, color }: { places: string[]; color: (p: string) => string }) {
  return (
    <div className="legend small">
      {[...new Set(places)].map((p) => <span key={p}><i style={{ background: color(p) }} />{p}</span>)}
    </div>
  );
}

export function Analisis() {
  const { purchases, trips } = useData();
  const ps = purchases.filter((x) => x.trip_id);
  const history = itemsWithHistory(ps);
  const [itemKey, setItemKey] = useState<string>("");
  if (!ps.length) {
    return (
      <div className="card">
        <h2>Análisis</h2>
        <p className="muted">Aparecerá aquí cuando guarden el primer mercado.</p>
      </div>
    );
  }

  const color = placeColors(ps.map((p) => p.place || "Sin lugar"));
  const by = (key: (x: Purchase) => string) => {
    const m = new Map<string, number>();
    ps.forEach((x) => m.set(key(x) || "Sin dato", (m.get(key(x) || "Sin dato") ?? 0) + Number(x.price)));
    return m;
  };
  const byMonth = by((x) => x.purchased_on.slice(0, 7));
  const months = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-6).map(([k, v]) => [monthLabel(k), v] as [string, number]);
  const groups = [...by((x) => x.grp).entries()].sort((a, b) => b[1] - a[1]);
  const thisMonth = byMonth.get(todayCO().slice(0, 7)) ?? 0;
  const total = ps.reduce((a, x) => a + Number(x.price), 0);

  const bad = outliers(ps);
  const badList = ps.filter((p) => bad.has(p.id));
  const cmp = compareByPlace(ps);
  const scores = scorePlaces(cmp);
  const cmpPlaces = [...new Set(cmp.flatMap((c) => c.quotes.map((q) => q.place)))].sort((a, b) => a.localeCompare(b, "es"));
  const bars = tripBars(ps, trips).slice(-12);
  const maxTrip = Math.max(1, ...bars.map((b) => b.total));
  const key = itemKey || history[0]?.key || "";
  const hist = key ? priceHistory(ps, key) : [];
  const maxHist = Math.max(1, ...hist.map((h) => h.unit));
  const minHist = hist.length ? Math.min(...hist.map((h) => h.unit)) : 0;
  const histLabel = hist.length ? unitPrice(1, 1, key.endsWith("|g") ? "g" : key.endsWith("|ml") ? "ml" : "unidad")!.label : "";

  return (
    <>
      <div className="card">
        <h2>Resumen</h2>
        <div className="summary">
          <div className="tile"><b className="num">{money(thisMonth)}</b><span>este mes</span></div>
          <div className="tile"><b className="num">{money(bars.length ? total / tripBars(ps, trips).length : 0)}</b><span>promedio por mercado</span></div>
          <div className="tile"><b className="num">{trips.length}</b><span>mercados</span></div>
        </div>
      </div>

      {badList.length > 0 && (
        <div className="card alert">
          <h2>Compras para revisar ({badList.length})</h2>
          <p className="small">Su precio por kilo o litro sale 100 veces más caro que otras compras del mismo artículo: casi seguro la cantidad quedó en g o ml en vez de kg o L. Se dejaron fuera de las comparaciones.</p>
          {badList.map((p) => (
            <div className="small" key={p.id}>· <b>{p.name}</b>: {fmtQty(Number(p.qty), p.unit)} por {money(p.price)} en {p.place || "sin lugar"} ({fmtDate(p.purchased_on)})</div>
          ))}
          <p className="muted small">Corrígelas en Cocina → Historial: toca la compra y cambia la cantidad (ahora puedes escribirla en kg o L).</p>
        </div>
      )}

      <div className="card">
        <h2>Dónde conviene comprar</h2>
        {scores.length < 2 ? (
          <p className="muted small">
            Para comparar lugares hace falta comprar el mismo artículo en al menos dos lugares, con su cantidad registrada.
            La comparación usa el precio por kilo, litro o unidad, no el valor pagado.
          </p>
        ) : (
          <>
            <p className="small"><b>{scores[0].place}</b> sale más barato: fue el más barato en {scores[0].wins} de {scores[0].compared} artículos comparados.</p>
            <table>
              <thead><tr><th>Lugar</th><th className="r">Más barato en</th><th className="r">Sobrecosto promedio</th></tr></thead>
              <tbody>
                {scores.map((s) => (
                  <tr key={s.place}>
                    <td className="nowrap"><i className="dot" style={{ background: color(s.place) }} /> {s.place}</td>
                    <td className="r num">{s.wins} de {s.compared}</td>
                    <td className="r num">{s.overpay < 0.005 ? "—" : `+${pct(s.overpay)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">Sobrecosto: cuánto más se paga en promedio por kilo, litro o unidad frente al lugar más barato de cada artículo.</p>
            <h3>Artículo por artículo</h3>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Artículo</th>{cmpPlaces.map((p) => <th className="r" key={p}>{p}</th>)}</tr></thead>
                <tbody>
                  {cmp.map((c) => (
                    <tr key={c.key}>
                      <td>{c.name}<br /><span className="muted small">{c.label === "/kg" ? "por kilo" : c.label === "/L" ? "por litro" : "por unidad"} · diferencia {pct(c.spread)}</span></td>
                      {cmpPlaces.map((p) => {
                        const q = c.quotes.find((x) => x.place === p);
                        return (
                          <td className={`r num ${q && p === c.cheapest ? "best" : ""}`} key={p}>
                            {q ? money(q.unit) : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">Si un artículo se compra por unidad o paquete, verifiquen que sea el mismo tamaño en los dos lugares.</p>
          </>
        )}
      </div>

      <div className="card">
        <h2>Cada mercado</h2>
        <p className="muted small">Cada mercado guardado cuenta como uno, aunque hayan comprado en varios lugares. La barra se divide por lugar.</p>
        <div className="tripbars">
          {bars.map((b) => (
            <div className="tripbar" key={b.tripId}>
              <span className="small">{shortDate(b.date)}</span>
              <span className="stack" style={{ width: `${(b.total / maxTrip) * 100}%` }}>
                {b.byPlace.map((x) => (
                  <i key={x.place} title={`${x.place}: ${money(x.total)}`} style={{ flexGrow: x.total, background: color(x.place) }} />
                ))}
              </span>
              <span className="v num small">{money(b.total)}</span>
            </div>
          ))}
        </div>
        <Legend places={bars.flatMap((b) => b.byPlace.map((x) => x.place))} color={color} />
      </div>

      <div className="card">
        <h2>Precio de un artículo, compra por compra</h2>
        {!history.length ? (
          <p className="muted small">Aparece cuando un artículo tenga al menos dos compras guardadas.</p>
        ) : (
          <>
            <label>Artículo
              <select value={key} onChange={(e) => setItemKey(e.target.value)}>
                {history.map((h) => <option key={h.key} value={h.key}>{h.name} ({h.n} compras)</option>)}
              </select>
            </label>
            <div className="vbars" role="img" aria-label="Precio por unidad en cada compra">
              {hist.map((h) => (
                <div className="vbar" key={h.id} title={`${h.place} · ${fmtDate(h.date)} · ${money(h.price)}`}>
                  <span className="v num small">{money(h.unit)}</span>
                  <span className="col"><i style={{ height: `${(h.unit / maxHist) * 100}%`, background: color(h.place) }} className={h.unit === minHist ? "min" : ""} /></span>
                  <span className="small">{shortDate(h.date)}</span>
                </div>
              ))}
            </div>
            <p className="muted small">Precio {histLabel === "/kg" ? "por kilo" : histLabel === "/L" ? "por litro" : "por unidad"}. La barra con borde es la compra más barata.</p>
            <Legend places={hist.map((h) => h.place)} color={color} />
          </>
        )}
      </div>

      <div className="card"><h2>Gasto por mes</h2><HBars entries={months} /></div>
      <div className="card"><h2>Gasto por grupo</h2><HBars entries={groups} /></div>
    </>
  );
}
