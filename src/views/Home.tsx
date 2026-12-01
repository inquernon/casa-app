import { useState } from "react";
import { SECTIONS, type Section } from "../lib/sections";
import { useData } from "../lib/store";
import { buildList } from "../lib/listLogic";
import { getTheme, setTheme, type Theme } from "../lib/theme";
import { todayCO } from "../lib/util";

/** Menú principal: "Voy a mercar", cuatro secciones en 2×2 y la apariencia. */
export function Home({ onOpen, onShop }: { onOpen: (s: Section) => void; onShop: () => void }) {
  const { items, purchases, stock } = useData();
  const { remaining, pending } = buildList(items, purchases, stock, todayCO());
  const [theme, setThemeState] = useState<Theme>(getTheme);
  const pick = (t: Theme) => {
    setTheme(t);
    setThemeState(t);
  };
  return (
    <>
    <button className="primary shop" onClick={onShop}>
      <b>Voy a mercar</b>
      <span>{remaining} por comprar{pending.length ? ` · ${pending.length} ya en el carrito` : ""}</span>
    </button>
    <div className="home">
      {SECTIONS.map((s) => (
        <button key={s.id} className="tile-btn" onClick={() => onOpen(s.id)}>
          <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={s.icon} />
          </svg>
          <b>{s.label}</b>
          <span className="small muted">{s.hint}</span>
          {!s.ready && <span className="pill warn">Próximamente</span>}
        </button>
      ))}
    </div>
    <div className="row spread">
      <span className="muted small">Apariencia</span>
      <div className="seg" role="group" aria-label="Apariencia">
        <button aria-pressed={theme === "sistema"} onClick={() => pick("sistema")}>Automática</button>
        <button aria-pressed={theme === "claro"} onClick={() => pick("claro")}>Clara</button>
        <button aria-pressed={theme === "oscuro"} onClick={() => pick("oscuro")}>Oscura</button>
      </div>
    </div>
    </>
  );
}

const PLANNED = [
  "Focos y cámara VTA+.",
  "Lavadora con SmartThings.",
  "Enchufes y demás equipos que hoy maneja Alexa.",
  "Requiere Home Assistant en un equipo siempre encendido.",
];

export function Pronto() {
  return (
    <div className="card">
      <h2>En construcción</h2>
      <p className="muted small">Esta sección viene después. Lo que va a tener:</p>
      <ul className="small">{PLANNED.map((p) => <li key={p}>{p}</li>)}</ul>
    </div>
  );
}
