import { useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/store";
import { useTable } from "../lib/useTable";
import { agenda, monthGrid, type Occurrence } from "../lib/calendar";
import { EXPENSE_CATS, METHODS, REPEATS, type CalEvent, type EventDone, type EventKind, type HouseLog, type Repeat, type TxMethod } from "../lib/types";
import { addDays, errorText, fmtDate, money, parseMoney, todayCO } from "../lib/util";
import { Sheet, Switch } from "../components/Sheet";

const KINDS: { id: EventKind; label: string }[] = [
  { id: "pago", label: "Pago" },
  { id: "mercado", label: "Mercado" },
  { id: "tarea", label: "Tarea" },
  { id: "recordatorio", label: "Recordatorio" },
];
const WEEK = ["L", "M", "M", "J", "V", "S", "D"];
const VIEW_KEY = "calendario.vista";
type View = "mes" | "lista";

const monthKey = (iso: string) => iso.slice(0, 7);
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const longDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });

/** Pagos, mercados, tareas y recordatorios, con vista de mes (malla) y de lista por día. */
export function Calendario({ onError }: { onError: (m: string) => void }) {
  const { household, members, userId } = useData();
  const events = useTable<CalEvent>("events", household.id, "start_date");
  const done = useTable<EventDone>("event_done", household.id, "occurrence");
  const log = useTable<HouseLog>("house_log", household.id, "created_at", false);
  const today = todayCO();
  const [view, setView] = useState<View>(() => {
    try { return (localStorage.getItem(VIEW_KEY) as View) || "mes"; } catch { return "mes"; }
  });
  const [month, setMonth] = useState(monthKey(today));
  const [day, setDay] = useState(today);
  const [edit, setEdit] = useState<CalEvent | "new" | null>(null);
  const [pay, setPay] = useState<Occurrence | null>(null);
  const [google, setGoogle] = useState(false);

  const pickView = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* sin almacenamiento: solo esta vez */ }
  };

  const grid = monthGrid(month);
  const gridFrom = grid[0].find(Boolean)!;
  const lastWeek = grid[grid.length - 1].filter(Boolean);
  const gridTo = lastWeek[lastWeek.length - 1]!;
  // Rango amplio: el mes visible, 60 días atrás para vencidos y 45 adelante para la lista
  const from = [gridFrom, addDays(today, -60)].sort()[0];
  const to = [gridTo, addDays(today, 45)].sort()[1];
  const occ = useMemo(() => agenda(events.rows, done.rows, from, to, today), [events.rows, done.rows, from, to, today]);
  const byDay = useMemo(() => {
    const m = new Map<string, Occurrence[]>();
    for (const o of occ) m.set(o.date, [...(m.get(o.date) ?? []), o]);
    return m;
  }, [occ]);
  const logByDay = useMemo(() => {
    const m = new Map<string, HouseLog[]>();
    for (const l of log.rows) m.set(l.log_date, [...(m.get(l.log_date) ?? []), l]);
    return m;
  }, [log.rows]);

  const overdue = occ.filter((o) => o.status === "vencido");
  const memberName = (id: string | null) => (id ? members.find((m) => m.user_id === id)?.display_name ?? "" : "Los dos");

  const reload = async () => {
    await Promise.all([events.reload(), done.reload(), log.reload()]);
  };

  const markDone = async (o: Occurrence) => {
    if (o.event.kind === "pago") return setPay(o);
    const { error } = await supabase.from("event_done").insert({ household_id: household.id, event_id: o.event.id, occurrence: o.date });
    if (error) return onError(errorText(error));
    await reload();
  };

  const undo = async (o: Occurrence) => {
    if (!o.done) return;
    if (o.done.money_tx_id && o.done.done_by === userId) {
      const { error } = await supabase.from("money_tx").delete().eq("id", o.done.money_tx_id);
      if (error) return onError(errorText(error));
    }
    const { error } = await supabase.from("event_done").delete().eq("id", o.done.id);
    if (error) return onError(errorText(error));
    if (o.done.money_tx_id && o.done.done_by !== userId) {
      onError(`El gasto quedó en el Dinero de ${memberName(o.done.done_by)}; esa persona lo puede borrar.`);
    }
    await reload();
  };

  const Item = ({ o }: { o: Occurrence }) => (
    <div className={`evrow ${o.status}`}>
      <button className="evmain" onClick={() => setEdit(o.event)}>
        <span className={`kind k-${o.event.kind}`}>{KINDS.find((k) => k.id === o.event.kind)?.label}</span>
        <b>{o.event.title}</b>
        <span className="small muted">
          {!o.done && o.event.kind === "pago" && o.event.amount != null && <>{o.event.amount_fixed ? "" : "≈ "}{money(o.event.amount)} · </>}
          {o.done ? `Hecho el ${fmtDate(o.done.done_on)}${o.done.amount != null ? ` · ${money(o.done.amount)}` : ""}` : o.status === "vencido" ? `Venció el ${fmtDate(o.date)}` : o.status === "hoy" ? "Vence hoy" : memberName(o.event.assignee)}
          {o.event.private && " · privado"}
        </span>
      </button>
      {o.done ? (
        <button className="link" onClick={() => undo(o)}>Deshacer</button>
      ) : (
        <button className={o.status === "pendiente" ? "" : "primary"} onClick={() => markDone(o)}>{o.event.kind === "pago" ? "Pagado" : "Hecho"}</button>
      )}
    </div>
  );

  const LogRows = ({ d }: { d: string }) => (
    <>
      {(logByDay.get(d) ?? []).map((l) => (
        <div className="logrow small muted" key={l.id}>· {l.text}</div>
      ))}
    </>
  );

  const DayBlock = ({ d }: { d: string }) => {
    const items = byDay.get(d) ?? [];
    const logs = logByDay.get(d) ?? [];
    return (
      <div className="card tight">
        <h3 style={{ textTransform: "none" }}>{d === today ? "Hoy · " : ""}{longDay(d)}</h3>
        {!items.length && !logs.length && <p className="muted small">Nada para este día.</p>}
        {items.map((o) => <Item key={o.event.id + o.date} o={o} />)}
        <LogRows d={d} />
      </div>
    );
  };

  const listDays = useMemo(() => {
    const days: string[] = [];
    for (let i = -7; i <= 45; i++) {
      const d = addDays(today, i);
      const has = (byDay.get(d) ?? []).some((o) => o.status !== "vencido") || (i <= 0 && logByDay.has(d));
      if (has || i === 0) days.push(d);
    }
    return days;
  }, [byDay, logByDay, today]);

  return (
    <>
      {(events.error || done.error) && <div className="banner">{events.error || done.error}</div>}

      <div className="row spread">
        <div className="seg" role="group" aria-label="Vista">
          <button aria-pressed={view === "mes"} onClick={() => pickView("mes")}>Mes</button>
          <button aria-pressed={view === "lista"} onClick={() => pickView("lista")}>Lista</button>
        </div>
        <button className="primary" onClick={() => setEdit("new")}>Nuevo</button>
      </div>

      {overdue.length > 0 && (
        <div className="card tight alert">
          <h3>Vencidos ({overdue.length})</h3>
          {overdue.map((o) => <Item key={o.event.id + o.date} o={o} />)}
        </div>
      )}

      {view === "mes" ? (
        <>
          <div className="row spread">
            <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mes anterior">‹</button>
            <h2>{cap(new Date(`${month}-15T12:00:00`).toLocaleDateString("es-CO", { month: "long", year: "numeric" }))}</h2>
            <button onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mes siguiente">›</button>
          </div>
          {month !== monthKey(today) && <button className="link" onClick={() => { setMonth(monthKey(today)); setDay(today); }}>Ir a hoy</button>}
          <div className="calgrid" role="grid" aria-label="Mes">
            {WEEK.map((w, i) => <div className="calhead" key={i} role="columnheader">{w}</div>)}
            {grid.flat().map((d, i) => {
              if (!d) return <div key={i} className="calcell empty" />;
              const items = byDay.get(d) ?? [];
              const logs = logByDay.get(d) ?? [];
              return (
                <button key={d} role="gridcell" aria-selected={d === day}
                  className={`calcell ${d === today ? "today" : ""} ${d === day ? "sel" : ""}`}
                  onClick={() => setDay(d)}>
                  <span className="dnum">{Number(d.slice(8))}</span>
                  {items.slice(0, 2).map((o) => (
                    <span key={o.event.id} className={`chip k-${o.event.kind} ${o.status}`}>{o.event.title}</span>
                  ))}
                  {items.length > 2 && <span className="chip more">+{items.length - 2}</span>}
                  {logs.length > 0 && <span className="logdot" aria-label={`${logs.length} registros`} />}
                </button>
              );
            })}
          </div>
          <DayBlock d={day} />
        </>
      ) : (
        listDays.map((d) => <DayBlock key={d} d={d} />)
      )}

      <div className="card tight">
        <div className="row spread">
          <h3>Alertas en Google Calendar</h3>
          <button className="link" onClick={() => setGoogle(true)}>Configurar</button>
        </div>
        <p className="small muted">Pagos y mercados avisan en el celular 3, 2 y 1 días antes y el mismo día.</p>
      </div>

      {edit && <EventSheet ev={edit === "new" ? null : edit} defaultDate={view === "mes" ? day : today} onClose={() => setEdit(null)} onSaved={reload} onError={onError} />}
      {pay && <PaySheet o={pay} onClose={() => setPay(null)} onSaved={reload} onError={onError} />}
      {google && <GoogleSheet onClose={() => setGoogle(false)} onError={onError} />}
    </>
  );
}

function EventSheet({ ev, defaultDate, onClose, onSaved, onError }: {
  ev: CalEvent | null; defaultDate: string; onClose: () => void; onSaved: () => Promise<void>; onError: (m: string) => void;
}) {
  const { household, members, userId } = useData();
  const [kind, setKind] = useState<EventKind>(ev?.kind ?? "pago");
  const [title, setTitle] = useState(ev?.title ?? "");
  const [date, setDate] = useState(ev?.start_date ?? defaultDate);
  const [repeat, setRepeat] = useState<Repeat>(ev?.repeat ?? "mensual");
  const [until, setUntil] = useState(ev?.until_date ?? "");
  const [amount, setAmount] = useState(ev?.amount != null ? String(Math.round(Number(ev.amount))) : "");
  const [fixed, setFixed] = useState(ev?.amount_fixed ?? true);
  const [category, setCategory] = useState(ev?.category ?? "Vivienda");
  const [assignee, setAssignee] = useState(ev?.assignee ?? "");
  const [priv, setPriv] = useState(ev?.private ?? false);
  const [note, setNote] = useState(ev?.note ?? "");
  const [busy, setBusy] = useState(false);
  const mine = !ev || ev.created_by === userId;

  const pickKind = (k: EventKind) => {
    setKind(k);
    if (k === "mercado") { setCategory("Mercado"); if (!title) setTitle("Mercado"); }
  };

  const save = async () => {
    setBusy(true);
    const value = parseMoney(amount);
    const row = {
      kind, title: title.trim(), start_date: date, repeat, until_date: until || null,
      amount: kind === "pago" && !Number.isNaN(value) ? value : null, amount_fixed: fixed,
      category: kind === "mercado" ? "Mercado" : category, assignee: assignee || null, private: priv, note: note.trim(),
    };
    const { error } = ev
      ? await supabase.from("events").update(row).eq("id", ev.id)
      : await supabase.from("events").insert({ ...row, household_id: household.id });
    setBusy(false);
    if (error) return onError(errorText(error));
    await onSaved();
    onClose();
  };

  const setActive = async (active: boolean) => {
    const { error } = await supabase.from("events").update({ active }).eq("id", ev!.id);
    if (error) return onError(errorText(error));
    await onSaved();
    onClose();
  };

  const remove = async () => {
    const { error } = await supabase.from("events").delete().eq("id", ev!.id);
    if (error) return onError(errorText(error));
    await onSaved();
    onClose();
  };

  return (
    <Sheet title={ev ? "Editar" : "Nuevo en el calendario"} onClose={onClose}>
      <div className="seg" role="group" aria-label="Tipo">
        {KINDS.map((k) => <button key={k.id} aria-pressed={kind === k.id} onClick={() => pickKind(k.id)}>{k.label}</button>)}
      </div>
      <label>Qué<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "pago" ? "Ej.: Arriendo, tarjeta, internet" : kind === "mercado" ? "Ej.: Mercado grande, frutas y verduras" : "Ej.: Revisar el gas"} /></label>
      <div className="grid2">
        <label>{repeat === "no" ? "Fecha" : "Primera fecha"}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Se repite
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
            {REPEATS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
      </div>
      {repeat !== "no" && <label>Hasta (opcional)<input type="date" value={until} min={date} onChange={(e) => setUntil(e.target.value)} /></label>}
      {kind === "pago" && (
        <>
          <div className="grid2">
            <label>Valor<input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Opcional" /></label>
            <label>Categoría en Dinero
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {EXPENSE_CATS.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <label className="row"><Switch checked={!fixed} onChange={(v) => setFixed(!v)} label="El valor cambia cada vez" /> El valor cambia cada vez (servicios)</label>
        </>
      )}
      <label>Responsable
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Los dos</option>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
        </select>
      </label>
      {mine && <label className="row"><Switch checked={priv} onChange={setPriv} label="Privado" /> Privado: solo lo veo yo</label>}
      <label>Nota<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional: referencia, cuenta, cómo se paga" /></label>
      <div className="row spread">
        {ev ? (
          <div className="row">
            <button className="danger" onClick={remove} disabled={busy}>Borrar</button>
            <button onClick={() => setActive(!ev.active)} disabled={busy}>{ev.active ? "Pausar" : "Reactivar"}</button>
          </div>
        ) : <span />}
        <div className="row">
          <button onClick={onClose}>Cancelar</button>
          <button className="primary" onClick={save} disabled={busy || !title.trim() || !date}>Guardar</button>
        </div>
      </div>
    </Sheet>
  );
}

/** Marcar un pago: valor real y, si se quiere, anotarlo como gasto en mi Dinero. */
function PaySheet({ o, onClose, onSaved, onError }: { o: Occurrence; onClose: () => void; onSaved: () => Promise<void>; onError: (m: string) => void }) {
  const { household } = useData();
  const [amount, setAmount] = useState(o.event.amount != null ? String(Math.round(Number(o.event.amount))) : "");
  const [toMoney, setToMoney] = useState(true);
  const [method, setMethod] = useState<TxMethod>("transferencia");
  const [busy, setBusy] = useState(false);
  const value = parseMoney(amount);
  const hasValue = !Number.isNaN(value) && value > 0;

  const save = async () => {
    setBusy(true);
    let txId: string | null = null;
    if (toMoney && hasValue) {
      const { data, error } = await supabase.from("money_tx")
        .insert({ household_id: household.id, kind: "gasto", amount: value, category: o.event.category, method, note: o.event.title, tx_date: todayCO() })
        .select("id").single();
      if (error) { setBusy(false); return onError(errorText(error)); }
      txId = (data as { id: string }).id;
    }
    const { error } = await supabase.from("event_done").insert({
      household_id: household.id, event_id: o.event.id, occurrence: o.date, amount: hasValue ? value : null, money_tx_id: txId,
    });
    if (error && txId) await supabase.from("money_tx").delete().eq("id", txId);
    setBusy(false);
    if (error) return onError(errorText(error));
    await onSaved();
    onClose();
  };

  return (
    <Sheet title={`Pagado: ${o.event.title}`} onClose={onClose}>
      <p className="small muted">Fecha del pago en el calendario: {fmtDate(o.date)}.</p>
      <label>Valor pagado<input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
      <label className="row"><Switch checked={toMoney} onChange={setToMoney} label="Anotar en mi Dinero" /> Anotar como gasto en mi Dinero ({o.event.category})</label>
      {toMoney && (
        <label>Medio
          <select value={method} onChange={(e) => setMethod(e.target.value as TxMethod)}>
            {METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      )}
      {toMoney && method === "credito" && <p className="small muted">Si es el pago de la tarjeta, no lo anotes en Dinero: las compras ya se contaron el día que se hicieron.</p>}
      <div className="row spread">
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" onClick={save} disabled={busy || (toMoney && !hasValue)}>Guardar</button>
      </div>
    </Sheet>
  );
}

/** Enlace privado para suscribirse desde Google Calendar. */
function GoogleSheet({ onClose, onError }: { onClose: () => void; onError: (m: string) => void }) {
  const { household } = useData();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const load = async (renew: boolean) => {
    const { data, error } = await supabase.rpc("ics_token", { p_household: household.id, p_renew: renew });
    if (error) return onError(errorText(error));
    const base = import.meta.env.VITE_SUPABASE_URL as string;
    setUrl(`${base}/functions/v1/calendar-ics?t=${data}`);
    setCopied(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      onError("No se pudo copiar: selecciona el enlace y cópialo a mano.");
    }
  };

  return (
    <Sheet title="Alertas en Google Calendar" onClose={onClose}>
      <p className="small">Cada persona tiene su propio enlace. Trae los pagos y mercados de la casa y tus eventos privados. Guárdalo como una contraseña: quien lo tenga puede ver ese calendario.</p>
      {!url ? (
        <button className="primary" onClick={() => load(false)}>Ver mi enlace</button>
      ) : (
        <>
          <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Enlace del calendario" />
          <div className="row">
            <button className="primary" onClick={copy}>{copied ? "Copiado" : "Copiar"}</button>
            <button onClick={() => load(true)}>Cambiar enlace</button>
          </div>
        </>
      )}
      <h3>iPhone (las alertas vienen en el enlace)</h3>
      <ol className="small">
        <li>Ajustes → Calendario → Cuentas → Agregar cuenta → Otra → <b>Agregar calendario suscrito</b>.</li>
        <li>Pega el enlace y toca Siguiente. <b>Deja apagado "Eliminar alertas"</b> y guarda.</li>
      </ol>
      <h3>Android / Google Calendar</h3>
      <ol className="small">
        <li>En un computador abre Google Calendar → junto a "Otros calendarios" toca <b>+</b> → <b>Desde URL</b>, pega el enlace y agrégalo. Aparece como "Casa".</li>
        <li>Google no siempre usa las alertas de un calendario agregado por enlace. Si no te llegan, instala <b>ICSx⁵</b> en el celular y agrega ahí el mismo enlace: ese sí respeta las alertas de 3, 2 y 1 días antes y del mismo día.</li>
      </ol>
      <p className="small muted">El calendario del celular revisa el enlace cada varias horas: un pago nuevo o marcado como hecho puede tardar en reflejarse allá. La app siempre está al día.</p>
      <button onClick={onClose}>Cerrar</button>
    </Sheet>
  );
}
