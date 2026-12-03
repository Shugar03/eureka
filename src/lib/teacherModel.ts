import { useEffect, useSyncExternalStore } from "react";
import { api, CREDENTIALS_CHANGED, errorText } from "../api";
import type { ModelInfo } from "../types";

export async function teacherConnections() {
  const [view, account] = await Promise.all([api.getSettings(), api.chatgptStatus()]);
  const services = view.providers.filter(p => p.has_key && !(p.id === "openai" && account))
    .map(p => ({ id: p.id, label: p.label, accountId: null as string | null }));
  if (account) services.unshift({ id: "openai", label: "ChatGPT", accountId: account.account_id });
  return { teacher: view.roles.teacher, services, chatAgent: view.chat_agent ?? null, agentModel: view.antigravity_model ?? null };
}

type Catalog = { state: "idle" | "loading" } | { state: "ready"; models: ModelInfo[]; expires: number }
  | { state: "reconnect" | "error"; message: string };
const idle: Catalog = { state: "idle" };
const catalogs = new Map<string, Catalog>();
const listeners = new Set<() => void>();
let generation = 0;
const notify = () => listeners.forEach(notifyOne => notifyOne());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function invalidateCatalogs() {
  generation++;
  catalogs.clear();
  notify();
}
window.addEventListener(CREDENTIALS_CHANGED, invalidateCatalogs);

function fetchCatalog(key: string, provider: string, subscription: boolean, force = false) {
  const old = catalogs.get(key);
  if (old?.state === "loading" || old?.state === "reconnect" || (!force && old?.state === "ready" && old.expires > Date.now())) return;
  const pending: Catalog = { state: "loading" };
  catalogs.set(key, pending);
  notify();
  const finish = (result: Catalog) => {
    // A request made before reconnection must not restore the previous account's result.
    if (catalogs.get(key) !== pending) return;
    catalogs.set(key, result);
    notify();
  };
  const load = subscription ? api.chatgptModels() : api.listModels(provider).then(ids => ids.map(id => ({ id, context: null, tools: true })));
  load.then(models => finish({ state: "ready", models, expires: Date.now() + 60_000 })).catch(e => {
    if (subscription && e?.kind === "reconnect") finish({ state: "reconnect", message: "Volvé a conectar ChatGPT." });
    else finish({ state: "error", message: typeof e?.message === "string" ? e.message : errorText(e) });
  });
}

export function useModelCatalog(provider: string, accountId: string | null, fetchOnOpen: boolean) {
  const key = JSON.stringify([provider, accountId]);
  const catalog = useSyncExternalStore(subscribe, () => catalogs.get(key) ?? idle);
  // An invalidation resets to idle. Errors are retried on a new opening or explicit refresh, not on every render.
  const version = generation;
  useEffect(() => {
    if (provider && fetchOnOpen) fetchCatalog(key, provider, accountId !== null);
  }, [provider, accountId, fetchOnOpen, key, version]);
  return { catalog, refresh: () => { if (provider) fetchCatalog(key, provider, accountId !== null, true); } };
}

export function chooseTeacher(id: string, model: ModelInfo) {
  const n = model.context;
  return api.selectTeacher({ provider_id: id, model: model.id, context_k: n && n >= 8000 && n <= 1_000_000 ? Math.floor(n / 1000) : null });
}
