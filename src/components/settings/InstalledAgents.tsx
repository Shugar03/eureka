import { useEffect, useState } from "react";
import { api, errorText } from "../../api";
import type { ChatAgent, InstalledAgent } from "../../types";
import { ProviderMark } from "./ProviderMark";

export { agentName } from "../../lib/chatAgents";

export function InstalledAgents({ current, onSelected }: { current: ChatAgent | null; onSelected: (id: ChatAgent | null) => void }) {
  const [list, setList] = useState<InstalledAgent[]>();
  const [error, setError] = useState("");
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setError(""); setList(undefined);
    api.installedChatAgents().then(v => { if (active) setList(v); }).catch(() => {
      if (active) setError("No pude detectar las CLI. Comprobá que estés en la versión de desarrollo actual.");
    });
    return () => { active = false; };
  }, [reload]);
  async function select(id: ChatAgent | null) {
    setBusy(true); setError("");
    try { await api.selectChatAgent(id, adult); onSelected(id); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <section className="stack" aria-label="Agentes instalados">
    <p>Elegí quién responde en los chats nuevos. Usa tu cuenta de la CLI y puede consumir cuota. Recibe los mensajes de ese chat y el texto de los adjuntos que envíes, no tu biblioteca. No crea tarjetas de Eureka.</p>
    {!list && !error && <p role="status">Buscando agentes en esta PC…</p>}
    {list?.filter(a => a.installed).map(a => <div key={a.id}>
      <strong className="agent-identity"><ProviderMark id={a.id} />{a.label}</strong>
      {current === a.id ? <p role="status">En uso para chats nuevos</p> : a.selectable && (a.id === "codex" || a.id === "antigravity") ? <>
        {a.id === "antigravity" && <label className="agent-consent small"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} />Tengo 18 años o más.</label>}
        <button type="button" className="btn small" disabled={busy || (a.id === "antigravity" && !adult)} onClick={() => select(a.id as ChatAgent)}>Usar {a.label} en el chat</button>
      </> : <p className="muted small">Detectado · {a.reason}</p>}
    </div>)}
    {list && !list.some(a => a.installed) && <p>No encontré ninguna CLI compatible instalada.</p>}
    {list?.some(a => !a.installed) && <div className="agent-absent muted small">No detectados:
      {list.filter(a => !a.installed).map(a => <span className="agent-identity" key={a.id}><ProviderMark id={a.id} />{a.label}</span>)}
    </div>}
    {current && <button type="button" className="btn ghost small" disabled={busy} onClick={() => select(null)}>Volver al profesor de Eureka</button>}
    {error && <p role="alert">{error}</p>}
    <button type="button" className="link small" disabled={busy} onClick={() => setReload(n => n+1)}>Volver a detectar</button>
  </section>;
}
