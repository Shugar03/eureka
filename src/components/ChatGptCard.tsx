import { useEffect, useState } from "react";
import { api } from "../api";
import type { AccountView, ModelInfo } from "../types";
import { chooseTeacher, useModelCatalog } from "../lib/teacherModel";
import { ProviderMark } from "./settings/ProviderMark";

/**
 * ChatGPT Plus/Pro: one click, the browser does the login, and the token never
 * reaches the screen. `onChange` lets the card next to it stop asking for an
 * API key while an account is connected.
 */
export function ChatGptCard({ onChange, selected, onSelected }: { onChange: (account: AccountView | null) => void; selected?: string; onSelected?: () => void }) {
  const [account, setAccount] = useState<AccountView | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof api.chatgptRegistrations>>>([]);
  const [registration, setRegistration] = useState("");
  const [showModels, setShowModels] = useState(false);
  const { catalog, refresh } = useModelCatalog("openai", account?.account_id ?? null, !!account && (showModels || !!selected));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    api
      .chatgptStatus()
      .then((a) => {
        if (!active) return;
        setAccount(a);
        onChange(a);
      })
      .catch((e) => { if (active) setStatus({ ok: false, text: message(e) }); });
    return () => { active = false; };
  }, [onChange]);

  useEffect(() => {
    if (account !== null) return;
    let active = true;
    api.chatgptRegistrations().then(list => {
      if (active) { setSaved(list); setRegistration(list[list.length - 1]?.client_id ?? ""); }
    }).catch(() => { if (active) setStatus({ok: false, text: "No se pudieron leer las cuentas guardadas."}); });
    return () => { active = false; };
  }, [account]);

  const connect = async () => {
    setBusy(true);
    setStatus({ ok: true, text: "Terminá el inicio de sesión en el navegador. Esta ventana sigue sola." });
    try {
      const connected = await api.chatgptConnect(account ? (account.reconnect ? undefined : account.account_id) : registration || undefined);
      setAccount(connected);
      onChange(connected);
      setShowModels(true);
      setStatus(null);
    } catch (e) {
      setStatus({ ok: false, text: message(e) });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      const confirmed = await api.chatgptDisconnect();
      setStatus(confirmed === false ? { ok: false, text: "Desconectaste esta PC. No se confirmó la revocación en OpenAI; podés quitar Eureka desde Ajustes de ChatGPT." } : null);
    } catch (e) {
      // The tokens are still on disk: say so instead of pretending they are gone.
      setStatus({ ok: false, text: `No se pudo desconectar: ${message(e)}` });
      return;
    } finally {
      setBusy(false);
    }
    setAccount(null);
    setShowModels(false);
    onChange(null);
  };

  const select = async (model: ModelInfo) => {
    setBusy(true);
    try {
      await chooseTeacher("openai", model);
      onSelected?.();
      setStatus({ ok: true, text: `Tu profesor usa ${model.id}.` });
      setShowModels(false);
    } catch (e) { setStatus({ ok: false, text: message(e) }); }
    finally { setBusy(false); }
  };

  return (
    <section className="card connect-account" aria-label="ChatGPT Plus/Pro">
      <div className="connect-identity"><span className="connect-emblem"><ProviderMark id="chatgpt" /></span>
        <div><h3>ChatGPT Plus/Pro</h3>
          {account ? <p className="muted small" data-testid="chatgpt-account">{account.email ?? "Cuenta guardada"}</p>
            : <p className="muted small">Usá tu suscripción. No necesitás una clave.</p>}</div></div>

      {account ? (
        <>
          <div className="row-end">
            {account.reconnect || catalog.state === "reconnect"
              ? <button className="btn primary small" onClick={connect} disabled={busy}>Reconectar ChatGPT</button>
              : <button className="btn primary small" onClick={() => {
                setStatus(null); setShowModels(true);
                if (showModels || catalog.state === "error") refresh();
              }} disabled={busy || (showModels && catalog.state === "loading")}>
                {showModels ? "Actualizar modelos" : "Ver modelos disponibles"}
              </button>}
            <button className="btn ghost small" onClick={disconnect} disabled={busy}>
              Desconectar
            </button>
          </div>
          {account.reconnect ? <p role="status">Eureka ahora solicita su propio permiso. Reconectá la cuenta; tus clases se conservan.</p>
            : <label className="small"><input type="checkbox" checked={!!account.background} disabled={busy}
                onChange={async e => {
                  setBusy(true);
                  try { const a = await api.chatgptBackground(account.account_id, e.target.checked); setAccount(a); onChange(a); }
                  catch (err) { setStatus({ ok: false, text: message(err) }); } finally { setBusy(false); }
                }} /> Permitir que memoria e investigación usen mi plan en segundo plano</label>}
          {(catalog.state === "reconnect" || catalog.state === "error") && <p className="error-text" role="alert">{catalog.message}</p>}
          {showModels && (catalog.state === "idle" || catalog.state === "loading") && <p role="status">Buscando modelos…</p>}
          {showModels && catalog.state === "ready" && !catalog.models.length && <p role="status">Tu cuenta no devolvió modelos disponibles.</p>}
          {showModels && catalog.state === "ready" && catalog.models.length > 0 && (
            <div className="teacher-options" aria-label="Modelos de ChatGPT">
              {catalog.models.map(m => <button key={m.id} disabled={busy} aria-pressed={m.id === selected} onClick={() => select(m)}>
                <ProviderMark id="openai" /><span>{m.id}</span>{m.id === selected && <small>En uso</small>}
              </button>)}
            </div>
          )}
        </>
      ) : (
        <>
          <p className="muted small">Al consultar, OpenAI recibe tu pregunta y el contexto de la clase. El permiso para usar tu plan se pide en el navegador.</p>
          {saved.length > 0 && <label className="field">Cuenta de ChatGPT<select value={registration} onChange={e => setRegistration(e.target.value)} disabled={busy}>
            {saved.map(r => <option key={r.client_id} value={r.client_id}>{r.email ?? "Cuenta"} · {r.client_id.slice(-6)}</option>)}
            <option value="">Usar otra cuenta</option></select></label>}
          <div className="row-end">
            <button className="btn primary" onClick={connect} disabled={busy || (account === undefined && !status)}>
              {busy ? "Esperando al navegador…" : "Conectar con ChatGPT"}
            </button>
          </div>
        </>
      )}

      {status && (
        <span className={status.ok ? "muted" : "error-text"} role={status.ok ? "status" : "alert"}>
          {status.text}
        </span>
      )}
    </section>
  );
}

/** The backend already explains itself in Spanish; keep its words. */
function message(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "No se pudo conectar la cuenta.";
}
