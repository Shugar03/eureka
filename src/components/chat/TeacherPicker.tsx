import { useEffect, useRef, useState } from "react";
import { CONNECTION_CHANGED, errorText } from "../../api";
import { chooseTeacher, teacherConnections, useModelCatalog } from "../../lib/teacherModel";
import type { ChatAgent, ModelInfo } from "../../types";
import { ProviderMark } from "../settings/ProviderMark";
import { InstalledAgents, agentName } from "../settings/InstalledAgents";
import { onPhone } from "../../lib/platform";
import { AntigravityModels } from "./AntigravityModels";

type Connections = Awaited<ReturnType<typeof teacherConnections>>;

export function TeacherPicker({ disabled, onSettings, onReady, onAgent }: {
  disabled?: boolean; onSettings: () => void; onReady?: (ready: boolean) => void; onAgent?: (agent: ChatAgent | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [otherProvider, setOtherProvider] = useState(false);
  const [data, setData] = useState<Connections | null>(null);
  const [serviceId, setServiceId] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loadingError, setLoadingError] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    const reload = () => setRevision(n => n + 1);
    window.addEventListener(CONNECTION_CHANGED, reload);
    setLoadingError("");
    teacherConnections().then(result => {
      if (!current) return;
      setData(result);
      onAgent?.(result.chatAgent);
      onReady?.(!!result.chatAgent || (!!result.teacher.model && result.services.some(s => s.id === result.teacher.provider_id)));
    }).catch(e => { if (current) setLoadingError(errorText(e)); });
    return () => { current = false; window.removeEventListener(CONNECTION_CHANGED, reload); };
  }, [revision, onReady, onAgent]);
  const active = data?.services.find(s => s.id === data.teacher.provider_id);
  const agy = !!onAgent && data?.chatAgent === "antigravity" && !otherProvider;
  const service = data?.services.find(s => s.id === serviceId) ?? active ?? data?.services[0];
  const { catalog, refresh } = useModelCatalog(service?.id ?? "", service?.accountId ?? null, open && !agy);
  const { catalog: activeCatalog } = useModelCatalog(active?.id ?? "", active?.accountId ?? null, false);
  const retired = !!active?.accountId && activeCatalog.state === "ready" && !activeCatalog.models.some(m => m.id === data?.teacher.model);
  const triggerText = onAgent && data?.chatAgent ? (data.chatAgent === "antigravity" && data.agentModel ? data.agentModel.name : agentName(data.chatAgent)) : active?.accountId && activeCatalog.state === "reconnect" ? "Reconectar ChatGPT"
    : retired || !active || !data?.teacher.model ? "Elegir modelo" : data.teacher.model;
  const models = catalog.state === "ready" ? catalog.models : null;
  const catalogError = catalog.state === "reconnect" || catalog.state === "error" ? catalog.message : "";
  useEffect(() => {
    setError("");
    setSearch("");
  }, [open, service]);
  const change = async (m: ModelInfo) => {
    if (!service || saving || disabled) return;
    setSaving(true);
    try {
      await chooseTeacher(service.id, m);
      dialog.current?.close();
    } catch (e) { setError(errorText(e)); }
    finally { setSaving(false); }
  };
  const options = models?.filter(m => m.id.toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <button type="button" className="teacher-trigger" disabled={disabled} aria-haspopup="dialog"
      aria-label={`Elegir modelo del profesor: ${triggerText === "Elegir modelo" ? "sin elegir" : triggerText}`}
      onClick={() => { setOtherProvider(false); setServiceId(""); setOpen(true); dialog.current?.showModal(); }}>
      <ProviderMark id={(onAgent && data?.chatAgent) || active?.id || ""} label={onAgent && data?.chatAgent ? undefined : active?.label} />
      <span>{triggerText}</span><span aria-hidden="true">▾</span>
    </button>
    <dialog ref={dialog} className="teacher-dialog" aria-label={agy ? "Modelo de Antigravity" : "Modelo del profesor"} onClose={() => setOpen(false)}>
      {open && <>
        <header><div><h2>{agy ? "Modelo de Antigravity" : "Modelo del profesor"}</h2><p>{agy ? "Elegí qué modelo usar en tus chats nuevos." : "Se usa en tus chats. No cambia lo que ya estudiaste."}</p></div>
          <button type="button" className="btn ghost small" onClick={() => dialog.current?.close()}>Cerrar</button></header>
        {agy && data ? <><AntigravityModels selected={data.agentModel} onSelected={m => { setData(prev => prev ? {...prev, agentModel:m} : prev); dialog.current?.close(); }} />
          <footer className="teacher-switch"><button type="button" className="link small" onClick={() => setOtherProvider(true)}>Cambiar de proveedor</button></footer></> :
        <>{loadingError ? <p role="alert">{loadingError}</p> : !data ? <p role="status">Cargando conexiones…</p> : service ? <>
          <label className="field">Cuenta o servicio
            <select value={service.id} disabled={saving} onChange={e => setServiceId(e.target.value)}>
              {data.services.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          {!!models && models.length > 8 && <label className="field">Buscar modelo<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>}
          {(error || catalogError) && <p className="error-text" role="alert">{error || catalogError}</p>}
          {retired && service === active && !!models?.length && <p role="status">El modelo elegido ya no está disponible. Elegí otro para seguir.</p>}
          {!catalogError && (models === null ? <p role="status">Buscando modelos…</p> : !options?.length ? <p role="status">{search ? "Ningún modelo coincide." : "El servicio no devolvió modelos."}</p> : null)}
          <div className="teacher-options">{options?.map(m => {
            const selected = !(onAgent && data.chatAgent) && active?.id === service.id && data.teacher.model === m.id;
            return <button type="button" key={m.id} disabled={saving || disabled} aria-pressed={selected} onClick={() => change(m)}>
              <ProviderMark id={service.id} label={service.label} /><span>{m.id}</span>{selected && <small>En uso</small>}
            </button>;
          })}</div>
          {catalog.state !== "reconnect" && <button type="button" className="btn ghost small" disabled={saving || catalog.state === "loading"} onClick={refresh}>Actualizar modelos</button>}
        </> : <p>No hay un modelo de API o ChatGPT conectado.</p>}
        {!onPhone() && onAgent && <details className="connect-other"><summary>Agentes instalados</summary>
          <InstalledAgents current={data?.chatAgent ?? null} onSelected={id => { onAgent(id); dialog.current?.close(); }} />
        </details>}
        <button type="button" className="link small" onClick={() => { dialog.current?.close(); onSettings(); }}>Gestionar conexiones</button>
        </>}
      </>}
    </dialog>
  </>;
}
