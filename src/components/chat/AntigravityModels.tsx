import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../../api";
import type { AgentModel, AgentModelCatalog } from "../../types";
import { ProviderMark } from "../settings/ProviderMark";

// Share only the in-flight discovery (including React's development remount), never a stale account catalog.
let discovery: Promise<AgentModelCatalog> | undefined;
function discover() {
  return discovery ??= api.antigravityModels().finally(() => { discovery = undefined; });
}

export function AntigravityModels({ selected, session = null, onSelected }: {
  selected: AgentModel | null; session?: string | null; onSelected: (model: AgentModel | null) => void;
}) {
  const [catalog, setCatalog] = useState<AgentModelCatalog | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let current = true;
    setError(""); setCatalog(null);
    discover().then(result => { if (current) setCatalog(result); })
      .catch(e => {
        if (!current) return;
        const message = errorText(e);
        setError(/command.*not found/i.test(message) ? "Esta ventana usa una versión anterior. Abrí la ventana Desarrollo con el selector actualizado." : message);
      });
    return () => { current = false; };
  }, [attempt]);

  async function choose(id: string | null) {
    setSaving(true); setError("");
    try { onSelected(await api.chooseAntigravityModel(id, session)); }
    catch (e) { setError(errorText(e)); }
    finally { setSaving(false); }
  }
  const defaultName = catalog?.models.find(m => m.id === catalog.current)?.name;
  return <>
    {!catalog && !error && <p role="status">Leyendo los modelos de tu CLI…</p>}
    {catalog && <>
      {!!selected && !catalog.models.some(m => m.id === selected.id) && <p role="status">Antigravity ya no ofrece {selected.name}. Elegí otra opción.</p>}
      {!catalog.models.length && <p role="status">Antigravity no informó modelos para elegir.</p>}
      <div className="teacher-options" role="group" aria-label="Modelos de Antigravity">
        {catalog.models.map(m => <button type="button" key={m.id} aria-pressed={selected?.id === m.id} disabled={saving} onClick={() => choose(m.id)}>
          <span>{m.name}</span>{selected?.id === m.id && <small>Elegido</small>}
        </button>)}
        <button type="button" aria-pressed={!selected} disabled={saving} onClick={() => choose(null)}>
          <span>Predeterminado de la CLI{defaultName ? `: ${defaultName}` : ""}</span>{!selected && <small>En uso</small>}
        </button>
      </div>
    </>}
    {saving && <p role="status">Confirmando la elección…</p>}
    {error && <p className="error-text" role="alert">{error}</p>}
    {(error || catalog) && <button type="button" className="link small" disabled={saving} onClick={() => setAttempt(n => n + 1)}>Volver a consultar modelos</button>}
  </>;
}

export function SessionAgentModelPicker({ session, selected, disabled, onSelected }: {
  session: string; selected: AgentModel | null; disabled: boolean; onSelected: (model: AgentModel | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="teacher-trigger" disabled={disabled} aria-haspopup="dialog" aria-label={`Cambiar modelo de Antigravity: ${selected?.name ?? "predeterminado"}`}
      onClick={() => { setOpen(true); dialog.current?.showModal(); }}>
      <ProviderMark id="antigravity" /><span>{selected?.name ?? "Antigravity"}</span><span aria-hidden="true">▾</span>
    </button>
    <dialog ref={dialog} className="teacher-dialog" aria-label="Modelo de Antigravity" onClose={() => setOpen(false)}>
      {open && <>
        <header><div><h2>Modelo de Antigravity</h2><p>Se usa desde tu próximo mensaje en este chat.</p></div>
          <button type="button" className="btn ghost small" onClick={() => dialog.current?.close()}>Cerrar</button></header>
        <AntigravityModels session={session} selected={selected} onSelected={m => { onSelected(m); dialog.current?.close(); }} />
      </>}
    </dialog>
  </>;
}
