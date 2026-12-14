import { useRef, useState } from "react";
import logo from "../../../assets/brand/eureka-mark-filled.svg";
import { mmss, remaining } from "../../lib/pomodoro";
import { AMBIENT_OPTIONS } from "../../lib/ambient";
import type { SessionSummary } from "../../types";
import { Icon, type IconName } from "../Icon";
import { SessionList } from "../SessionList";
import { usePomodoro } from "../pomodoro/PomodoroContext";
import { PomodoroWidget } from "../pomodoro/PomodoroWidget";
import { routeTitle, type Route } from "./workTabs";
import { DeskTheme } from "./DeskTheme";

type Destination = [Route, IconName, string];
const groups: Record<"study" | "more", Destination[]> = {
  study: [
    [{ name: "routes", id: null }, "route", "Seguí un camino de varias clases."],
    [{ name: "practice", id: null }, "pencil", "Poné a prueba una idea con un problema."],
    [{ name: "cards", id: null }, "cards", "Repasá lo que querés recordar."],
    [{ name: "exams", id: null }, "target", "Prepará tu próximo parcial."],
    [{ name: "language" }, "globe", "Practicá escuchar y hablar."],
  ],
  more: [
    [{ name: "agenda" }, "calendar", "Tus próximas clases y fechas."],
    [{ name: "academic" }, "cap", "Materias, horarios y carrera."],
    [{ name: "classes" }, "mic", "Grabaciones y apuntes de clase."],
    [{ name: "progress" }, "spark", "Mirá lo que fuiste aprendiendo."],
    [{ name: "graph" }, "graph", "Explorá cómo se conectan tus ideas."],
    [{ name: "companion" }, "heart", "Un espacio para hablar de cómo estás."],
  ],
};

// "Más" shows the secondary destinations in two titled subsections.
const moreSections: { title: string; items: Destination[] }[] = [
  {
    title: "Herramientas de estudio",
    items: [
      [{ name: "sessions" }, "cards", "Tu historial de conversaciones."],
      [{ name: "routes", id: null }, "route", "Seguí un camino de varias clases."],
      [{ name: "practice", id: null }, "pencil", "Poné a prueba una idea con un problema."],
      [{ name: "cards", id: null }, "cards", "Repasá lo que querés recordar."],
      [{ name: "language" }, "globe", "Practicá escuchar y hablar."],
    ],
  },
  {
    title: "Organización y seguimiento",
    items: [
      [{ name: "agenda" }, "calendar", "Tus próximas clases y fechas."],
      [{ name: "academic" }, "cap", "Materias, horarios y carrera."],
      [{ name: "classes" }, "mic", "Grabaciones y apuntes de clase."],
      [{ name: "progress" }, "spark", "Mirá lo que fuiste aprendiendo."],
      [{ name: "graph" }, "graph", "Explorá cómo se conectan tus ideas."],
      [{ name: "companion" }, "heart", "Un espacio para hablar de cómo estás."],
    ],
  },
];
// Any secondary route lights up the "Más" button on the rail.
const MORE_ROUTES = new Set(moreSections.flatMap((s) => s.items.map(([r]) => r.name)));

export function DeskIndex({ section, open }: { section: keyof typeof groups; open: (r: Route) => void }) {
  const list = (items: Destination[]) => items.map(([r, icon, hint]) => <button key={r.name} onClick={() => open(r)}>
    <Icon name={icon} /><span><strong>{routeTitle(r)}</strong><small>{hint}</small></span><Icon name="arrow" />
  </button>);
  if (section === "more") {
    return <section className="desk-index"><p className="desk-kicker">Mesa de estudio</p>
      <h1>Más herramientas</h1>
      {moreSections.map((s) => <div key={s.title} className="desk-index-group"><h2 className="desk-index-h">{s.title}</h2>{list(s.items)}</div>)}
    </section>;
  }
  return <section className="desk-index"><p className="desk-kicker">Mesa de estudio</p>
    <h1>Estudiar</h1>
    {list(groups.study)}</section>;
}

export function DeskSessions({ sessions, open, refresh, deleted }: { sessions: SessionSummary[]; open: (id: string) => void; refresh: () => void; deleted: (id: string) => void }) {
  const [query, search] = useState("");
  const matches = sessions.filter(s => s.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="desk-index"><p className="desk-kicker">Tu cuaderno</p><h1>Historial de sesiones</h1>
    <input type="search" aria-label="Buscar sesión" placeholder="Buscar por título…" value={query} onChange={e => search(e.target.value)} />
    {matches.length ? <SessionList sessions={matches} onOpen={open} onChanged={refresh} onDeleted={deleted} /> : <p>{query ? "No hay coincidencias." : "Todavía no hay sesiones. Empezá desde Inicio."}</p>}
  </section>;
}

function DeskClock() {
  const p = usePomodoro();
  const dialog = useRef<HTMLDialogElement>(null);
  const ambient = AMBIENT_OPTIONS.find((o) => o.id === p.ambient)?.label;
  const title = p.state.running ? `Pomodoro en marcha${ambient ? ` · ${ambient}` : ""}` : ambient ? `Ambiente: ${ambient}` : "Controles de foco";
  return <><button className="desk-clock" onClick={() => dialog.current?.showModal()} aria-label={`Abrir Pomodoro: ${mmss(remaining(p.state, p.now))}`} data-running={p.state.running} data-ambient={p.ambient ? "on" : undefined} title={title}>
    <Icon name="tomato" />{mmss(remaining(p.state, p.now))}
  </button><dialog className="desk-dialog" ref={dialog} aria-label="Controles de foco"><form method="dialog"><strong>Foco</strong><button autoFocus className="btn small">Cerrar</button></form><PomodoroWidget /></dialog></>;
}

export function DeskRail({ route, open, settings }: { route: Route; open: (r: Route) => void; settings: () => void }) {
  const entries: [Route, IconName, string][] = [
    [{ name: "home" }, "home", "Inicio"],
    [{ name: "exams", id: null }, "target", "Materias"],
    [{ name: "library" }, "book", "Biblioteca"],
    [{ name: "code", seed: null }, "code", "Código"],
    [{ name: "more" }, "menu", "Más"],
  ];
  return <nav className="desk-rail" aria-label="Navegación"><div className="desk-rail-main">{entries.map(([r, icon, label]) => {
    const active = route.name === r.name || (r.name === "more" && MORE_ROUTES.has(route.name)) || (r.name === "more" && route.name === "session");
    return <button key={r.name} aria-current={active ? "location" : undefined} onClick={() => open(r)}><Icon name={icon} size={20} />{label}</button>;
  })}</div><div className="desk-rail-foot"><DeskClock /><button aria-current={route.name === "settings" ? "location" : undefined} onClick={settings}><Icon name="gear" />Ajustes</button></div></nav>;
}

export function DeskBar({ tabs, active, pick, close, home, search, customize }: {
  customize: () => void;
  tabs: { key: number; title: string }[]; active: number; pick: (id: number) => void; close: (id: number) => void; home: () => void; search: () => void;
}) {
  return <header className="desk-bar" data-has-work={tabs.length > 0}><span className="desk-wordmark"><img src={logo} alt="" />Eureka{import.meta.env.DEV && import.meta.env.MODE === "development" && <small className="dev-copy">Desarrollo</small>}</span>
    {tabs.length > 0 && <><nav className="desk-tabs" aria-label="Trabajos abiertos">{tabs.map(({ key, title }, i) =>
      <div key={key} className="desk-tab" data-active={active === key}>
        <button title={title} aria-label={`Trabajo: ${title}`} aria-current={active === key ? "page" : undefined} onClick={() => pick(key)}
          onKeyDown={e => {
            const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!step) return;
            e.preventDefault();
            const next = (i + step + tabs.length) % tabs.length;
            pick(tabs[next].key);
            e.currentTarget.closest("nav")?.querySelectorAll<HTMLButtonElement>(".desk-tab > button:first-child")[next]?.focus();
          }}>{title}</button>
        <button className="desk-close" aria-label={`Cerrar trabajo: ${title}`} onClick={() => close(key)}>×</button>
      </div>)}</nav>
    <select className="desk-switch" aria-label="Trabajos abiertos" value={tabs.some(t => t.key === active) ? active : ""} onChange={e => pick(Number(e.target.value))}>
      <option value="" disabled>Trabajos abiertos</option>
      {tabs.map(t => <option key={t.key} value={t.key}>{t.title}</option>)}</select>
    {tabs.some(t => t.key === active) && <button className="desk-mobile-close" onClick={() => close(active)} aria-label="Cerrar trabajo activo">×</button>}</>}
    <button className="desk-new" title="Nueva sesión" aria-label="Nueva sesión" onClick={home}><Icon name="plus" /></button>
    <div className="desk-command"><button className="desk-search" aria-label="Buscar o ejecutar" aria-keyshortcuts="Control+k Meta+k" onClick={search}><Icon name="search" /><span>Buscar o ejecutar</span></button><kbd aria-hidden="true">Ctrl K</kbd></div>
    <DeskTheme customize={customize} />
  </header>;
}
