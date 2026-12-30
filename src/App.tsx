import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { configError, supabase } from "./lib/supabase";
import { DataProvider } from "./lib/data";
import { useData } from "./lib/store";
import type { Household } from "./lib/types";
import { Login, Onboarding } from "./views/Auth";
import { Lista } from "./views/Lista";
import { Despensa } from "./views/Despensa";
import { Historial } from "./views/Historial";
import { Analisis } from "./views/Analisis";
import { Consejos } from "./views/Consejos";
import { Articulos } from "./views/Articulos";
import { Dinero } from "./views/Dinero";
import { Hoy } from "./views/Hoy";
import { Calendario } from "./views/Calendario";
import { Home, Pronto } from "./views/Home";
import { SECTIONS, type Section } from "./lib/sections";

const TABS = [
  { id: "hoy", label: "Hoy" },
  { id: "lista", label: "Lista" },
  { id: "despensa", label: "Despensa" },
  { id: "historial", label: "Historial" },
  { id: "analisis", label: "Análisis" },
  { id: "consejos", label: "Consejos" },
  { id: "articulos", label: "Artículos" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Ruta en el hash: "#inicio", "#dinero", "#cocina/lista"… */
interface Route { section: Section | "inicio"; tab: Tab }
function parseRoute(hash: string): Route {
  const [a, b] = hash.replace(/^#/, "").split("/");
  // Enlaces viejos ("#lista") siguen abriendo la cocina
  if (TABS.some((t) => t.id === a)) return { section: "cocina", tab: a as Tab };
  const section = SECTIONS.some((s) => s.id === a) ? (a as Section) : "inicio";
  const tab = TABS.some((t) => t.id === b) ? (b as Tab) : "hoy";
  return { section, tab };
}
const toHash = (r: Route) => (r.section === "cocina" ? `cocina/${r.tab}` : r.section);

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [household, setHousehold] = useState<Household | null | undefined>(undefined);

  useEffect(() => {
    const apply = (s: Session | null) => {
      if (s) supabase.realtime.setAuth(s.access_token);
      setSession(s);
    };
    supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => apply(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const loadHousehold = useCallback(async () => {
    if (!session) return setHousehold(undefined);
    const { data } = await supabase.from("household_members").select("household_id, households(*)").eq("user_id", session.user.id).limit(1);
    const row = data?.[0] as unknown as { households: Household } | undefined;
    setHousehold(row?.households ?? null);
  }, [session]);

  useEffect(() => {
    loadHousehold();
  }, [loadHousehold]);

  if (configError) return <main><div className="banner">{configError}</div></main>;
  if (session === undefined) return <main><p className="muted">Cargando…</p></main>;
  if (!session) return <main><Login /></main>;
  if (household === undefined) return <main><p className="muted">Cargando la casa…</p></main>;
  if (!household) return <main><Onboarding onDone={loadHousehold} /></main>;

  return (
    <DataProvider userId={session.user.id} household={household}>
      <Shell />
    </DataProvider>
  );
}

function Shell() {
  const { loading, error } = useData();
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (r: Route) => {
    window.location.hash = toHash(r);
    setRoute(r);
    window.scrollTo(0, 0);
  };
  const { section, tab } = route;
  const tabLabel = TABS.find((t) => t.id === tab)?.label;
  const title = section === "inicio" ? "Casa" : section === "cocina" ? `Cocina · ${tabLabel}` : SECTIONS.find((s) => s.id === section)!.label;
  const [menu, setMenu] = useState(false);
  const nav = (r: Route) => {
    setMenu(false);
    go(r);
  };

  // Cerrar el menú con Escape
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  return (
    <>
      <main>
        <header className="row spread topbar">
          <div className="row" style={{ flexWrap: "nowrap", minWidth: 0 }}>
            <button className="burger" onClick={() => setMenu(true)} aria-label="Abrir menú" aria-expanded={menu} aria-controls="menu">
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <h1 className="title">{title}</h1>
          </div>
          <span className={`pill ${error ? "warn" : ""}`}>{error ? "Error" : loading ? "Cargando…" : "Al día"}</span>
        </header>
        {(msg || error) && (
          <div className="banner" role="alert" onClick={() => setMsg(null)}>{msg || error}</div>
        )}
        {section === "inicio" && <Home onOpen={(s) => go({ section: s, tab })} onShop={() => go({ section: "cocina", tab: "lista" })} />}
        {section === "dinero" && <Dinero onError={setMsg} />}
        {section === "calendario" && <Calendario onError={setMsg} />}
        {section === "casa" && <Pronto />}
        {section === "cocina" && (
          <>
            {tab === "hoy" && <Hoy onError={setMsg} />}
            {tab === "lista" && <Lista onError={setMsg} />}
            {tab === "despensa" && <Despensa />}
            {tab === "historial" && <Historial />}
            {tab === "analisis" && <Analisis />}
            {tab === "consejos" && <Consejos />}
            {tab === "articulos" && <Articulos onError={setMsg} />}
          </>
        )}
      </main>
      {menu && (
        <div className="drawer-bg" onClick={() => setMenu(false)}>
          <nav id="menu" className="drawer" aria-label="Menú" onClick={(e) => e.stopPropagation()}>
            <div className="row spread">
              <b>Menú</b>
              <button className="link" onClick={() => setMenu(false)} aria-label="Cerrar menú">Cerrar</button>
            </div>
            <button className="shop-link primary" onClick={() => nav({ section: "cocina", tab: "lista" })}>Voy a mercar</button>
            <button aria-current={section === "inicio" ? "page" : undefined} onClick={() => nav({ section: "inicio", tab })}>Inicio</button>
            <button aria-current={section === "dinero" ? "page" : undefined} onClick={() => nav({ section: "dinero", tab })}>Dinero</button>
            <span className="drawer-group">Cocina</span>
            {TABS.map((t) => (
              <button key={t.id} className="sub" aria-current={section === "cocina" && tab === t.id ? "page" : undefined} onClick={() => nav({ section: "cocina", tab: t.id })}>{t.label}</button>
            ))}
            <button aria-current={section === "calendario" ? "page" : undefined} onClick={() => nav({ section: "calendario", tab })}>Calendario</button>
            <button aria-current={section === "casa" ? "page" : undefined} onClick={() => nav({ section: "casa", tab })}>Casa</button>
          </nav>
        </div>
      )}
    </>
  );
}
