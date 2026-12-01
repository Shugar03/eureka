import { useReducer } from "react";
import type { RoutePrefill } from "../../types";
import type { SettingsTab } from "../Settings";
import type { CodeSeed } from "../code/CodeScreen";

export type Route =
  | { name: "home" | "sessions" | "graph" | "library" | "agenda" | "language" | "companion" | "academic" | "classes" | "progress" | "study" | "more" }
  | { name: "session"; id: string }
  | { name: "practice" | "cards" | "routes"; id: string | null }
  | { name: "exams"; id: string | null; prefill?: RoutePrefill }
  | { name: "code"; seed: CodeSeed | null }
  | { name: "settings"; back: Route; tab?: SettingsTab };

const titles: Record<Route["name"], string> = {
  home: "Inicio", sessions: "Sesiones", session: "Sesión", graph: "Grafo", library: "Biblioteca", practice: "Práctica",
  exams: "Exámenes", cards: "Tarjetas", agenda: "Agenda", language: "Idiomas", companion: "Acompañamiento",
  academic: "Mi cursada", classes: "Clases", progress: "Mi progreso", routes: "Mis rutas", code: "Código",
  settings: "Ajustes", study: "Estudiar", more: "Más",
};
export const routeTitle = (r: Route) => r.name === "code" && r.seed?.title ? r.seed.title : titles[r.name];
// Destinations keep their state but don't compete with named work in the tab strip.
export const isNamedWork = (r: Route) => r.name === "session" || (r.name === "code" && !!r.seed?.title);
type Tab = { key: number; route: Route; visit: number };
type State = { tabs: Tab[]; recent: number[]; next: number };
type Action = { type: "open"; route: Route; restart?: boolean } | { type: "close"; key: number } | { type: "pick"; key: number };
const initial: State = { tabs: [{ key: 0, route: { name: "home" }, visit: 0 }], recent: [0], next: 1 };

function same(a: Route, b: Route) {
  if (a.name !== b.name) return false;
  if (a.name === "code" && b.name === "code") return JSON.stringify(a.seed) === JSON.stringify(b.seed);
  if (a.name === "exams" && b.name === "exams") return a.id === b.id && JSON.stringify(a.prefill) === JSON.stringify(b.prefill);
  return !("id" in a && "id" in b) || a.id === b.id;
}

export function workReducer(s: State, a: Action): State {
  if (a.type === "close") {
    const tabs = s.tabs.filter(t => t.key !== a.key);
    return tabs.length ? { ...s, tabs, recent: s.recent.filter(k => k !== a.key) } : { ...initial, next: s.next };
  }
  const found = a.type === "open" ? s.tabs.find(t => same(t.route, a.route)) : s.tabs.find(t => t.key === a.key);
  const key = found?.key ?? s.next;
  const recent = [...s.recent.filter(k => k !== key), key];
  if (a.type === "pick") return found ? { ...s, recent } : s;
  const tab = { key, route: a.route, visit: (found?.visit ?? 0) + (a.restart && found?.key === s.recent[s.recent.length - 1] ? 1 : 0) };
  return { recent, next: found ? s.next : s.next + 1, tabs: found ? s.tabs.map(t => t.key === key ? tab : t) : [...s.tabs, tab] };
}

export function useWorkTabs() {
  const [state, dispatch] = useReducer(workReducer, initial);
  return { ...state, active: state.tabs.find(t => t.key === state.recent[state.recent.length - 1])!, dispatch };
}
