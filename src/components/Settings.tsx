import { FoldersSettings } from "./folders/FoldersSettings";
import { useEffect, useId, useState, type ReactNode } from "react";
import { api, backupApi, codeApi, errorText } from "../api";
import { keepFile } from "../lib/saveFile";
import { onPhone, thisDevice, yourDevice } from "../lib/platform";
import { DEFAULT_LOCAL_SPEECH, LOCAL_SPEECH, type Accessibility, type AccountView, type ModelRef, type PromptView, type ProviderInput, type RememberedSession, type Roles, type Runtime, type SettingsView } from "../types";
import { useModelCatalog } from "../lib/teacherModel";
import { langLabel } from "../lib/code";
import { speechModelWarning } from "../lib/speechModel";
import { LocalSpeech } from "./settings/LocalSpeech";
import { UsageSection } from "./settings/UsageSection";
import { loadReminderSettings, saveReminderSettings } from "./Reminders";
import type { ReminderSettings } from "../lib/reminders";
import { validReminders } from "../lib/reminders";
import { Markdown } from "./Markdown";
import { ChatGptCard } from "./ChatGptCard";
import { InstalledAgents, agentName } from "./settings/InstalledAgents";
import { ReadAloud } from "./a11y/ReadAloud";
import { WorkspaceTab } from "./workspace/WorkspaceTab";
import { QuickSetup } from "./QuickSetup";
import { AboutEureka } from "./UpdateNotice";
import { ModelPicker } from "./settings/ModelPicker";
import { useAccessibility } from "./a11y/AccessibilityContext";
import { Icon, type IconName } from "./Icon";
import { ProviderMark } from "./settings/ProviderMark";

interface ProviderDraft extends ProviderInput {
  has_key: boolean;
}

const ROLE_INFO: { id: keyof Roles; label: string; hint: string }[] = [
  { id: "teacher", label: "Profesor", hint: "El modelo principal: planifica y enseña. Es el que elegís en «Conexión»." },
  { id: "prober", label: "Diagnóstico", hint: "Mide lo que ya sabés. Vacío = usa el modelo principal." },
  { id: "extractor", label: "Extractor", hint: "Arma el grafo al terminar. Un modelo barato alcanza. Vacío = el principal." },
  { id: "practice", label: "Práctica", hint: "Genera y corrige problemas. Vacío = el principal." },
  { id: "researcher", label: "Investigador", hint: "Resume búsquedas web con fuentes. Vacío = el principal." },
  { id: "speech", label: "Voz", hint: "Transcribe tu voz (micrófono y speaking): «En esta PC» usa Parakeet v3 (o Whisper, más liviano) sin internet; o whisper-1 (OpenAI), whisper-large-v3 (Groq). Vacío = sin voz." },
];

const PROMPT_LABEL: Record<string, string> = {
  shared: "Base (todas las fases)",
  probe: "Fase Medir",
  plan: "Fase Planificar",
  teach: "Fase Enseñar",
  done: "Fase Terminada",
  extract: "Extractor (grafo)",
  practice_generate: "Práctica: generador",
  practice_grade: "Práctica: corrector",
  research: "Investigador",
  exam_syllabus: "Examen: lector de la guía",
  exam_questions: "Examen: simulacros",
  exam_guide: "Examen: buscador de guías",
  exam_cheat_sheet: "Examen: hoja de repaso",
  exam_check: "Examen: verificador",
  exam_explain: "Examen: dudas sobre preguntas",
  cards_generate: "Tarjetas: generador",
  code_explain: "Código: explicar errores",
  code_exercise: "Código: ejercicios",
  code_review: "Código: revisión",
  lang_path: "Rutas de programación",
  vision_transcribe: "Lectura de imágenes",
  code_project: "Código: proyectos",
  lang_listening: "Idiomas: listening",
  lang_speaking: "Idiomas: speaking",
  companion: "Acompañamiento: conversación",
  companion_entry: "Acompañamiento: entrada del diario",
};

const ADVANCED_KEY = "la.advanced";
const readAdvanced = () => {
  try {
    return localStorage.getItem(ADVANCED_KEY) === "1";
  } catch {
    return false;
  }
};

export type SettingsTab = "connection" | "models" | "workspace" | "accessibility" | "folders" | "prompts";
const SECTIONS: { id: SettingsTab; label: string; icon: IconName }[] = [
  { id: "connection", label: "Conexión", icon: "plug" },
  { id: "workspace", label: "Mi espacio", icon: "sun" },
  { id: "accessibility", label: "Accesibilidad", icon: "access" },
  { id: "folders", label: "Carpetas", icon: "folder" },
  { id: "models", label: "Avanzado", icon: "gear" },
  { id: "prompts", label: "Prompts", icon: "code" },
];

export function Settings({ onBack, initialTab = "connection" }: { onBack: () => void; initialTab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  // Prompts are for people who want to tune the agent; everyone else never needs to see them.
  const [advanced, setAdvanced] = useState(readAdvanced);
  const showPrompts = advanced || tab === "prompts";
  const prefix = useId();
  const sections = SECTIONS.filter(s => s.id !== "prompts" || showPrompts);
  const toggleAdvanced = (on: boolean) => {
    setAdvanced(on);
    try {
      localStorage.setItem(ADVANCED_KEY, on ? "1" : "0");
    } catch {
      /* private mode: it just won't be remembered */
    }
    if (!on && tab === "prompts") setTab("connection");
  };
  return (
    <div className="settings">
      <header className="chat-head">
        <button className="btn ghost" onClick={onBack} aria-label="Volver">
          ←
        </button>
        <h1 className="chat-title">Ajustes</h1>
        <div className="tabs" role="tablist" aria-label="Secciones de Ajustes">
          {sections.map(({ id, label, icon }, i) => <button key={id} id={`${prefix}-${id}`}
            role="tab" aria-selected={tab === id} aria-controls={`${prefix}-${id}-panel`}
            tabIndex={tab === id ? 0 : -1} className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}
            onKeyDown={e => {
              const n = sections.length;
              const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : e.key === "ArrowLeft" ? (i + n - 1) % n : e.key === "ArrowRight" ? (i + 1) % n : -1;
              if (next < 0) return;
              e.preventDefault();
              setTab(sections[next].id);
              document.getElementById(`${prefix}-${sections[next].id}`)?.focus();
            }}><Icon name={icon} size={17} />{label}</button>)}
        </div>
      </header>
      {sections.map(({ id }) => <div key={id} id={`${prefix}-${id}-panel`} role="tabpanel" aria-labelledby={`${prefix}-${id}`}
        hidden={tab !== id} tabIndex={0} className="settings-body">{tab === id && (
        id === "connection" ? <ConnectionTab /> : id === "models" ? <ModelsTab /> : id === "workspace" ? <WorkspaceTab /> : id === "accessibility" ? <AccessibilityTab /> : id === "folders" ? <FoldersSettings /> : <PromptsTab />
      )}</div>)}
      {(tab === "models" || tab === "prompts") && <footer className="settings-foot">
        <label className="check small">
          <input type="checkbox" checked={advanced} onChange={(e) => toggleAdvanced(e.target.checked)} />
          <span>Modo avanzado: editar instrucciones del profesor</span>
        </label>
      </footer>}
    </div>
  );
}

const SIZES: { id: Accessibility["text_size"]; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "large", label: "Grande" },
  { id: "larger", label: "Muy grande" },
];

const SAMPLE = "La **derivada** mide cuánto cambia una función en un punto. Por ejemplo, si $f(x) = x^2$, en $x = 3$ cambia 6 veces más rápido que $x$.";

/** AC-73..77: access settings. Functional choices, never a diagnosis. */
function AccessibilityTab() {
  const { a, update, speechReady } = useAccessibility();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<Accessibility>) =>
    update(patch)
      .then(() => {
        setError(null);
        setSaved(true);
      })
      .catch((e) => {
        setSaved(false);
        setError(errorText(e));
      });
  const check = (key: keyof Accessibility, label: string, hint: string) => (
    <label className="check a11y-check">
      <input type="checkbox" checked={a[key] as boolean} onChange={(e) => set({ [key]: e.target.checked })} />
      <span>
        {label}
        <small className="muted">{hint}</small>
      </span>
    </label>
  );
  return (
    <div className="stack">
      <p className="muted small">No hace falta ningún diagnóstico para usar estos ajustes.</p>
      <section className="card" aria-label="Leer y escuchar">
        <h2><Icon name="mic" />Leer y escuchar</h2>
        {check("read_aloud", "Leeme en voz alta", "Escuchá al profesor y seguí la palabra resaltada.")}
        <label className="a11y-range">
          Velocidad de lectura: {a.speech_rate.toFixed(1)}×
          <input type="range" min={0.6} max={1.4} step={0.1} value={a.speech_rate} onChange={(e) => set({ speech_rate: Number(e.target.value) })} aria-label="Velocidad de lectura" aria-valuetext={`${a.speech_rate.toFixed(1)} veces`} />
        </label>
        {check("dictation", "Responder dictando", "Agrega «Dictar» donde escribís tus respuestas. El profesor no te corrige la ortografía de lo dictado.")}
        {a.dictation && !speechReady && <p className="warn-text small">Para dictar hace falta un modelo de Voz: elegilo en Avanzado → Voz.</p>}
      </section>

      <section className="card" aria-label="Cómo se ve">
        <h2><Icon name="sun" />Cómo se ve</h2>
        <div className="field">
          <span>Tamaño del texto</span>
          <div className="tabs a11y-sizes" role="radiogroup" aria-label="Tamaño del texto">
            {SIZES.map((s) => (
              <button key={s.id} role="radio" aria-checked={a.text_size === s.id} className={a.text_size === s.id ? "is-active" : ""} onClick={() => set({ text_size: s.id })}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
        {check("spacing", "Más espacio entre letras, palabras y líneas", "Renglones más cortos y separados. A muchas personas les cansa menos leer así.")}
        {check("reduce_motion", "Sin animaciones", "Quita movimientos y parpadeos de la interfaz.")}
      </section>

      <section className="card" aria-label="Cómo te habla el profesor">
        <h2><Icon name="cap" />Cómo te habla el profesor</h2>
        {check("easy_reading", "Lectura fácil", "Frases cortas, una idea por frase, palabras comunes y los términos técnicos explicados al usarlos.")}
        {check("literal", "Lenguaje literal y sin sorpresas", "Sin ironías ni metáforas. Antes de cada paso te dice qué va a pasar.")}
        {check("short_steps", "Pasos cortos con meta visible", "Mensajes de pocas frases, bloques como «3 preguntas y listo» y pausas al cerrar cada idea.")}
      </section>

      <section className="card" aria-label="Vista previa">
        <h2><Icon name="book" />Vista previa</h2>
        <div className="bubble assistant">
          <Markdown text={SAMPLE} />
          <ReadAloud markdown={SAMPLE} always />
        </div>
      </section>
      <p className="muted small" role="status">
        {saved && !error ? "Guardado." : ""}
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const KEY_HELP: Record<string, string> = {
  openrouter: "Creala en openrouter.ai → Keys.",
  openai: "Creala en platform.openai.com → API keys.",
  anthropic: "Creala en console.anthropic.com → API Keys.",
  gemini: "Creala gratis en aistudio.google.com → Get API key.",
  deepseek: "Creala en platform.deepseek.com → API keys.",
  "opencode-go": "La encontrás en tu cuenta de OpenCode Go.",
};

/** Plain-language version of what went wrong when asking a service for its models. */
function friendlyError(e: unknown): string {
  const t = errorText(e);
  if (/401|403|unauthor|invalid.*key|api key/i.test(t)) return "La clave no parece válida. Revisá que la copiaste completa.";
  if (/404/.test(t)) return "No encontré ese servicio en esa dirección. Revisá la configuración en Avanzado.";
  if (/402|429|quota|credit/i.test(t)) return "El servicio dice que no tenés saldo o llegaste al límite.";
  return `No pude conectarme: ${t}`;
}

/** One service, one key, one model for everything. Anyone can pick the model; the rest lives in Avanzado. */
function ConnectionTab() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [auxStatus, setAuxStatus] = useState<{ ok: boolean; text: string } | null>(null);
  // A connected subscription replaces the API key for its provider.
  const [account, setAccount] = useState<AccountView | null | undefined>();
  const chatgpt = !!account;
  const [manual, setManual] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [connection, setConnection] = useState<{ view: SettingsView; ok: boolean; text: string } | null>(null);
  const subTeacher = !!account && view?.roles.teacher.provider_id === "openai";
  const { catalog: subscription } = useModelCatalog("openai", account?.account_id ?? null, subTeacher);

  useEffect(() => {
    if (!view || view.chat_agent) return;
    const teacher = view.roles.teacher;
    const saved = view.providers.find((p) => p.id === teacher.provider_id);
    if (!teacher.model || !saved?.has_key || (saved.id === "openai" && account !== null)) return;
    let active = true;
    const check = async () => {
      try {
        await api.checkProvider(saved.id);
        if (active) setConnection({ view, ok: true, text: `Conectado: ${saved.label} · ${teacher.model}` });
      } catch (e) {
        const raw = errorText(e);
        const text = /falta la api key/i.test(raw)
          ? `Falta la clave de ${saved.label}. Pegala para conectarte.`
          : /401|403|unauthor|invalid.*key|api key/i.test(raw)
          ? `La clave de ${saved.label} no es válida. Pegala de nuevo.`
          : `No pude verificar la conexión con ${saved.label}. ${friendlyError(e)}`;
        if (active) setConnection({ view, ok: false, text });
      }
    };
    void check();
    return () => { active = false; };
  }, [view, account]);

  useEffect(() => {
    api
      .getSettings()
      .then((v) => {
        setView(v);
        setProvider(v.roles.teacher.provider_id || v.providers[0]?.id || "");
        setModel(v.roles.teacher.model);
      })
      .catch((e) => setStatus({ ok: false, text: errorText(e) }));
  }, []);

  const current = view?.providers.find((p) => p.id === provider);
  const hasKey = !!current?.has_key;

  const subManual = chatgpt && provider === "openai";
  const { catalog: manualCatalog, refresh } = useModelCatalog(provider, subManual ? account.account_id : null,
    manual && (provider !== "openai" || account !== undefined) && (hasKey || subManual));
  const models = manualCatalog.state === "ready" ? manualCatalog.models.map(m => m.id) : [];
  const [showCount, setShowCount] = useState(false);

  if (!view) return <p className="muted">{status?.text ?? "Cargando…"}</p>;

  const pickProvider = (id: string) => {
    setShowCount(false);
    setProvider(id);
    setKey("");
    setStatus(null);
    setModel(id === view.roles.teacher.provider_id ? view.roles.teacher.model : "");
  };

  const save = async () => {
    setShowCount(false);
    if (!provider) return setStatus({ ok: false, text: "Elegí un servicio." });
    if (!hasKey && !key.trim() && !(chatgpt && provider === "openai")) return setStatus({ ok: false, text: "Pegá tu clave de acceso para poder usar este servicio." });
    if (!model.trim()) return setStatus({ ok: false, text: "Elegí un modelo: es el «cerebro» que va a usar Eureka." });
    if (subManual && !models.includes(model.trim())) return setStatus({ ok: false, text: "Elegí un modelo disponible en tu cuenta de ChatGPT." });
    try {
      const saved = await api.saveSettings({
        providers: view.providers.map(({ id, label, base_url }) => ({ id, label, base_url, api_key: id === provider ? key.trim() : "", clear_key: false })),
        roles: { ...view.roles, teacher: provider === view.roles.teacher.provider_id && model.trim() === view.roles.teacher.model ? view.roles.teacher : { provider_id: provider, model: model.trim() } },
        search: { base_url: view.search.base_url, api_key: "", clear_key: false },
      });
      setView(saved);
      setKey("");
      setStatus({ ok: true, text: "Guardado." });
    } catch (e) {
      setStatus({ ok: false, text: errorText(e) });
    }
  };

  const t = view.roles.teacher;
  const teacherProvider = view.providers.find((p) => p.id === t.provider_id);
  const foreignAuxiliary = (["prober", "extractor", "practice", "researcher"] as const)
    .map((id) => ({ id, label: ROLE_INFO.find((r) => r.id === id)?.label ?? id, ref: view.roles[id] }))
    .filter(({ ref }) => ref.provider_id && ref.model && ref.provider_id !== t.provider_id);
  const useMainForAuxiliary = async () => {
    try {
      setView(await api.resetAuxiliaryRoles());
      setAuxStatus({ ok: true, text: "Listo: diagnóstico, extractor, práctica e investigación ahora usan el profesor principal." });
    } catch (e) {
      setAuxStatus({ ok: false, text: errorText(e) });
    }
  };
  const canCheck = !!(teacherProvider?.has_key || (chatgpt && teacherProvider?.id === "openai"));
  const checked = !subTeacher && connection?.view === view ? connection : null;
  const subOk = subscription.state === "ready" && subscription.models.some(m => m.id === t.model);
  const connectionText = !t.model || !teacherProvider ? "Todavía no elegiste un modelo."
    : subTeacher ? subscription.state === "reconnect" ? subscription.message
      : subscription.state === "error" ? "No pude verificar los modelos de ChatGPT. Probá de nuevo."
      : subscription.state !== "ready" ? "Comprobando tu suscripción de ChatGPT…"
      : subOk ? `Disponible con ChatGPT: ${t.model}`
      : subscription.models.length ? `Tu cuenta está autorizada, pero ${t.model} no está disponible. Elegí otro modelo.`
      : "Tu cuenta está autorizada, pero no devolvió modelos disponibles."
    : teacherProvider.id === "openai" && account === undefined ? "Verificando la cuenta de ChatGPT…"
    : !canCheck ? `Falta la clave de ${teacherProvider.label}. Pegala para conectarte.`
    : checked?.text ?? `Comprobando la conexión con ${teacherProvider.label}…`;

  return (
    <div className="stack connection-page">
      <header className="connection-intro"><h2>Conectá tu profesor</h2><p>Elegí con qué estudiar: tu cuenta de ChatGPT, un agente instalado o una clave de otro servicio.</p></header>
      <ChatGptCard onChange={setAccount} selected={t.provider_id === "openai" ? t.model : undefined} onSelected={() => api.getSettings().then(v => { setView(v); setProvider(v.roles.teacher.provider_id); setModel(v.roles.teacher.model); }).catch(e => setStatus({ ok:false, text:errorText(e) }))} />
      {!onPhone() && <details className="connect-other" onToggle={e => setAgentOpen(e.currentTarget.open)}>
        <summary><Icon name="robot" /><span>Usar un agente instalado</span></summary>
        {agentOpen && <div className="card"><InstalledAgents current={view.chat_agent ?? null} onSelected={id => setView({ ...view, chat_agent: id })} /></div>}
      </details>}
      <details className="connect-other">
        <summary><Icon name="plug" /><span>Usar una clave de otro servicio</span></summary>
        <QuickSetup onDone={d => { setProvider(d.provider_id); setModel(d.model); api.getSettings().then(setView).catch(() => {}); }} />
      </details>
      {foreignAuxiliary.length > 0 && !view.chat_agent && (
        <section className="card auxiliary-warning" aria-label="Tareas auxiliares con otro servicio">
          <h3>Algunas tareas usan otro servicio</h3>
          <p className="muted small">
            {foreignAuxiliary.map(({ label, ref }) => `${label}: ${view.providers.find((p) => p.id === ref.provider_id)?.label ?? ref.provider_id} · ${ref.model}`).join(" · ")}.{" "}
            Si ese servicio falla, una preparación, práctica, memoria o investigación puede fallar aunque el chat use el profesor principal.
          </p>
          <div className="row-end">
            <button type="button" className="btn small" onClick={useMainForAuxiliary}>Usar el profesor principal para todo</button>
          </div>
        </section>
      )}
      {auxStatus && <p className={auxStatus.ok ? "muted small" : "error-text small"} role={auxStatus.ok ? "status" : "alert"}>{auxStatus.text}</p>}
      <div className="teacher-current"><ProviderMark id={view.chat_agent || t.provider_id} label={teacherProvider?.label} /><div><strong>Profesor actual</strong>
      <p className={!view.chat_agent && (!t.model || !teacherProvider || !canCheck || checked?.ok === false || (subTeacher && !subOk)) ? "warn-text" : ""} role="status" data-testid="connection-state">
        {view.chat_agent ? `Chats nuevos: ${agentName(view.chat_agent)} · CLI instalada` : connectionText}
      </p></div>
      {!view.chat_agent && checked?.ok === false && !(chatgpt && t.provider_id === "openai") && <button type="button" className="btn small" onClick={() => {
        pickProvider(t.provider_id); setManual(true);
        requestAnimationFrame(() => document.getElementById("connection-key")?.focus());
      }}>Revisar clave</button>}
      </div>

      <details className="connect-other" open={manual} onToggle={e => setManual(e.currentTarget.open)}>
        <summary><Icon name="gear" /><span>Configurar el servicio a mano</span></summary>
        <section className="card" aria-label="Mi conexión">
        <label className="field">
          <span className="provider-caption"><ProviderMark id={provider} label={current?.label} />Servicio</span>
          <select value={provider} onChange={(e) => pickProvider(e.target.value)}>
            {view.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        {!(chatgpt && provider === "openai") && <label className="field">
          <span>Clave de acceso</span>
          <input id="connection-key" type="password" aria-label="Clave de acceso" value={key} onChange={(e) => setKey(e.target.value)} placeholder={hasKey ? "•••••• guardada (pegá otra para cambiarla)" : "Pegala acá"} />
          <small className="muted">{KEY_HELP[provider] ?? "Te la da el servicio en tu cuenta."} Queda solo en {yourDevice()}.</small>
        </label>}

        <label className="field">
          <span>Modelo</span>
          <ModelPicker label="Modelo" value={model} models={models} onChange={setModel} placeholder={hasKey ? "Elegí uno de la lista" : "Primero guardá la clave para ver la lista"} />
        </label>

        <div className="row-end">
          {manual && (manualCatalog.state === "error" || manualCatalog.state === "reconnect") && <span className="error-text" role="alert">{subManual ? manualCatalog.message : friendlyError(manualCatalog.message)}</span>}
          {showCount && manualCatalog.state === "ready" && <span role="status">{models.length} modelos disponibles.</span>}
          {!showCount && status && (
            <span className={status.ok ? "muted" : "error-text"} role={status.ok ? "status" : "alert"}>
              {status.text}
            </span>
          )}
          {hasKey && !subManual && (
            <button className="btn ghost small" disabled={manualCatalog.state === "loading"} onClick={() => { setShowCount(true); refresh(); }}>
              Ver modelos disponibles
            </button>
          )}
          <button className="btn primary" onClick={save}>
            Guardar
          </button>
        </div>
      </section>
      </details>
      <AboutEureka />
    </div>
  );
}

function AdvancedItem({ icon, title, hint, group, children }: { icon: IconName; title: string; hint: string; group: string; children: ReactNode }) {
  return <details className="advanced-item" name={group}>
    <summary role="button">
      <Icon name={icon} size={20} /><span><strong>{title}</strong><small>{hint}</small></span>
    </summary>
    <div className="advanced-content">{children}</div>
  </details>;
}

function ModelsTab() {
  const group = useId();
  const [task, setTask] = useState<keyof Roles>("teacher");
  const { refreshSpeech } = useAccessibility();
  const [view, setView] = useState<SettingsView | null>(null);
  const [providers, setProviders] = useState<ProviderDraft[]>([]);
  const [roles, setRoles] = useState<Roles | null>(null);
  const [search, setSearch] = useState({ base_url: "", api_key: "", clear_key: false });
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [status, setStatus] = useState<string | null>(null);

  const load = (v: SettingsView) => {
    setView(v);
    setProviders(v.providers.map((p) => ({ ...p, api_key: "" })));
    // Older backends/settings may lack newer roles: fill them in empty.
    const empty = { provider_id: "", model: "" };
    setRoles({ ...Object.fromEntries(ROLE_INFO.map((r) => [r.id, empty])), ...v.roles } as Roles);
    setSearch({ base_url: v.search.base_url, api_key: "", clear_key: false });
  };

  useEffect(() => {
    api.getSettings().then(load).catch((e) => setStatus(errorText(e)));
  }, []);

  if (!view || !roles) return <p className="muted">{status ?? "Cargando…"}</p>;

  const patch = (i: number, p: Partial<ProviderDraft>) =>
    setProviders((ps) => ps.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const setRole = (role: keyof Roles, ref: Partial<ModelRef>) =>
    setRoles((r) => (r ? { ...r, [role]: { ...r[role], ...ref } } : r));

  const save = async () => {
    try {
      const saved = await api.saveSettings({
        providers: providers.map(({ id, label, base_url, api_key, clear_key }) => ({ id, label, base_url, api_key, clear_key })),
        roles,
        search,
      });
      load(saved);
      refreshSpeech();
      setStatus("Guardado.");
    } catch (e) {
      setStatus(errorText(e));
    }
  };

  const fetchModels = async (providerId: string) => {
    setStatus("Consultando modelos…");
    try {
      const list = await api.listModels(providerId);
      setModels((m) => ({ ...m, [providerId]: list }));
      setStatus(`${list.length} modelos encontrados.`);
    } catch (e) {
      setStatus(`No se pudieron listar los modelos: ${errorText(e)}`);
    }
  };

  const addProvider = () =>
    setProviders((ps) => [...ps, { id: `custom-${ps.length + 1}`, label: "Personalizado", base_url: "https://", api_key: "", has_key: false }]);

  return (
    <div className="advanced-settings">
      <p className="advanced-intro">Para empezar a estudiar alcanza con «Conexión». Abrí una opción solo si necesitás ajustarla.</p>
      <section className="advanced-group">
      <h2>Configuración de IA</h2>
      <AdvancedItem icon="mic" title="Modelos y voz" hint="Elegí qué modelo enseña, corrige o transcribe tu voz." group={group}>
        <label className="field"><span>Tarea</span>
          <select value={task} onChange={e => setTask(e.target.value as keyof Roles)}>
            {ROLE_INFO.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
        {ROLE_INFO.filter(r => r.id === task).map((r) => (
          <div key={r.id} className="role-row">
            <div>
              <p className="muted small">{r.hint}</p>
              {(r.id === "teacher" || r.id === "prober") && (
                <label className="muted small context-k">
                  Contexto del modelo
                  <input
                    type="number"
                    min={4}
                    step={1}
                    aria-label={`Contexto de ${r.label} (miles de tokens)`}
                    value={roles[r.id].context_k ?? ""}
                    placeholder="64"
                    onChange={(e) => setRole(r.id, { context_k: e.target.value ? Math.max(4, Math.round(Number(e.target.value))) : null })}
                  />
                  mil tokens
                </label>
              )}
            </div>
            <label className="field"><span>Proveedor</span><select
              aria-label={`Proveedor de ${r.label}`}
              value={roles[r.id].provider_id}
              onChange={(e) => setRole(r.id, e.target.value === LOCAL_SPEECH ? { provider_id: LOCAL_SPEECH, model: DEFAULT_LOCAL_SPEECH } : { provider_id: e.target.value })}
            >
              <option value="">{r.id === "teacher" ? "Elegir proveedor" : r.id === "speech" ? "Sin voz" : "Usar el principal"}</option>
              {r.id === "speech" && !onPhone() && <option value={LOCAL_SPEECH}>En esta PC</option>}
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select></label>
            {r.id === "speech" && roles.speech.provider_id === LOCAL_SPEECH ? (
              <LocalSpeech model={roles.speech.model} onModel={(model) => setRole("speech", { model })} onChanged={refreshSpeech} />
            ) : (
            <>
            <div className="field"><span>Modelo</span><ModelPicker label={`Modelo de ${r.label}`} value={roles[r.id].model} models={models[roles[r.id].provider_id] ?? []} onChange={(model) => setRole(r.id, { model })} placeholder="ID del modelo" /></div>
            <button className="btn small" disabled={!roles[r.id].provider_id} onClick={() => fetchModels(roles[r.id].provider_id)}>
              Listar modelos
            </button>
            </>
            )}
            {r.id === "speech" && speechModelWarning(roles.speech.model, roles.speech.provider_id) && (
              <p className="warn-text small role-warning" role="note">
                {speechModelWarning(roles.speech.model, roles.speech.provider_id)}
              </p>
            )}
          </div>
        ))}
      </AdvancedItem>

      <AdvancedItem icon="robot" title="Proveedores" hint="Administrá los servicios, sus direcciones y tus claves de acceso." group={group}>
        <p className="muted small">Agregá o editá servicios compatibles con OpenAI. Las claves quedan en tu equipo.</p>
        {providers.map((p, i) => (
          <div key={i} className="provider-row">
            <label className="field"><span className="provider-caption"><ProviderMark id={p.id} label={p.label} />Nombre</span><input value={p.label} onChange={(e) => patch(i, { label: e.target.value })} /></label>
            <label className="field">ID<input value={p.id} onChange={(e) => patch(i, { id: e.target.value })} className="mono" /></label>
            <label className="field">URL base<input value={p.base_url} onChange={(e) => patch(i, { base_url: e.target.value })} className="mono" /></label>
            <label className="field">Clave de acceso<input
              aria-label={`API key de ${p.label}`}
              type="password"
              value={p.api_key ?? ""}
              onChange={(e) => patch(i, { api_key: e.target.value, clear_key: false })}
              placeholder={p.has_key && !p.clear_key ? "•••••• guardada" : "API key"}
            /></label>
            {p.has_key && !p.clear_key && (
              <button className="btn ghost small" onClick={() => patch(i, { clear_key: true, api_key: "" })}>
                Quitar key
              </button>
            )}
            <button className="btn ghost small" onClick={() => setProviders((ps) => ps.filter((_, j) => j !== i))} aria-label={`Eliminar ${p.label}`}>
              ✕
            </button>
          </div>
        ))}
        <button className="btn small" onClick={addProvider}>
          + Agregar proveedor
        </button>
      </AdvancedItem>

      <AdvancedItem icon="globe" title="Búsqueda web" hint="Conectá un servicio para que Eureka investigue con fuentes." group={group}>
        <section aria-label="Búsqueda web">
        <p className="muted small">
          Para que el profesor pueda investigar. Cualquier API compatible con Tavily (<code>POST /search</code>).
        </p>
        <div className="provider-row search-row">
          <label className="field">URL de búsqueda<input className="mono" value={search.base_url} onChange={(e) => setSearch((s) => ({ ...s, base_url: e.target.value }))} /></label>
          <label className="field">Clave de acceso<input
            aria-label="API key de búsqueda"
            type="password"
            value={search.api_key}
            onChange={(e) => setSearch((s) => ({ ...s, api_key: e.target.value, clear_key: false }))}
            placeholder={view.search.has_key && !search.clear_key ? "•••••• guardada" : "API key"}
          /></label>
          {view.search.has_key && !search.clear_key && (
            <button className="btn ghost small" onClick={() => setSearch((s) => ({ ...s, clear_key: true, api_key: "" }))}>
              Quitar key de búsqueda
            </button>
          )}
        </div>
        </section>
      </AdvancedItem>
      <div className="advanced-save row-end">
        <span className="muted small">Guarda modelos, proveedores y búsqueda web.</span>
        {status && <span className="muted" role="status">{status}</span>}
        <button className="btn primary" onClick={save}>
          Guardar
        </button>
      </div>
      </section>
      <section className="advanced-group">
        <h2>Herramientas de estudio</h2>
        <AdvancedItem icon="calendar" title="Recordatorios" hint="Elegí cuándo recibir avisos de estudio y pausas." group={group}><RemindersSection /></AdvancedItem>
        <AdvancedItem icon="code" title="Consola de código" hint="Revisá qué lenguajes se pueden ejecutar en tu equipo." group={group}><RuntimesSection /></AdvancedItem>
      </section>
      <section className="advanced-group">
        <h2>Consumo y datos</h2>
        <AdvancedItem icon="spark" title="Uso de IA" hint="Consultá tokens y costos por tarea o sesión." group={group}><UsageSection /></AdvancedItem>
        <AdvancedItem icon="folder" title="Respaldo" hint="Guardá una copia de tus datos o restaurá una anterior." group={group}><BackupSection /></AdvancedItem>
      </section>
    </div>
  );
}

function PromptsTab() {
  const [prompts, setPrompts] = useState<PromptView[]>([]);
  const [selected, setSelected] = useState("shared");
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  const load = (keep = selected) =>
    api.listPrompts().then((ps) => {
      setPrompts(ps);
      setDraft(ps.find((p) => p.name === keep)?.content ?? "");
    });

  useEffect(() => {
    if (prompts.length) return; // Resuming this work must not replace a draft.
    let active = true;
    api.listPrompts().then(ps => {
      if (!active) return;
      setPrompts(ps);
      setDraft(ps.find(p => p.name === selected)?.content ?? "");
    }).catch(e => { if (active) setStatus(errorText(e)); });
    return () => { active = false; };
  }, [prompts.length, selected]);

  const current = prompts.find((p) => p.name === selected);
  const pick = (name: string) => {
    setSelected(name);
    setDraft(prompts.find((p) => p.name === name)?.content ?? "");
    setStatus(null);
  };

  return (
    <div className="prompts">
      <nav className="prompt-list">
        {prompts.map((p) => (
          <button key={p.name} className={p.name === selected ? "is-active" : ""} onClick={() => pick(p.name)}>
            {PROMPT_LABEL[p.name] ?? p.name}
            {p.overridden && <span className="dot" title="Modificado" />}
          </button>
        ))}
      </nav>
      <div className="prompt-editor">
        <textarea disabled={!current} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Contenido del prompt" spellCheck={false} />
        <div className="row-end">
          {status && <span className="muted" role="status">{status}</span>}
          {current?.overridden && (
            <button
              className="btn"
              onClick={async () => {
                await api.resetPrompt(selected);
                await load();
                setStatus("Restaurado al original.");
              }}
            >
              Restaurar original
            </button>
          )}
          <button
            className="btn primary"
            disabled={!current || draft === current.content}
            onClick={async () => {
              await api.savePrompt(selected, draft);
              await load();
              setStatus("Guardado. Se usa desde el próximo mensaje.");
            }}
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

/** AC-53: which toolchains the code console found on this PC. */
function RuntimesSection() {
  const [rts, setRts] = useState<Runtime[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = (refresh: boolean) => {
    setBusy(true);
    codeApi
      .runtimes(refresh)
      .then(setRts)
      .catch(() => setRts([]))
      .finally(() => setBusy(false));
  };
  useEffect(() => load(false), []);
  return (
    <section className="card" aria-label="Consola de código">
      <div className="row-between">
        <h2>Consola de código</h2>
        {!onPhone() && (
          <button className="btn ghost small" disabled={busy} onClick={() => load(true)}>
            {busy ? "Buscando…" : "Volver a detectar"}
          </button>
        )}
      </div>
      <p className="muted small">
        {onPhone()
          ? "En el celular solo corre SQL, que viene incluido. Los demás lenguajes están en la versión de escritorio."
          : 'El código corre con lo que tengas instalado en esta PC. Si instalás algo nuevo, tocá "Volver a detectar".'}
      </p>
      <ul className="runtime-list">
        {(rts ?? []).map((r) => (
          <li key={r.lang}>
            <strong>{langLabel(r.lang)}:</strong> {r.program ? r.version : <span className="muted">{onPhone() ? "solo en escritorio" : "no instalado"}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** AC-60: a .zip of everything (never the API keys), and restoring it. */
function BackupSection() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<File | null>(null);

  const create = async () => {
    setError(null);
    try {
      const where = await keepFile(await backupApi.create());
      if (where) setStatus(`Respaldo guardado en ${where}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const restore = async () => {
    if (!pending) return;
    setError(null);
    try {
      const n = await backupApi.restore([...new Uint8Array(await pending.arrayBuffer())]);
      setStatus(`Restauré ${n} archivos. Recargando…`);
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(null);
    }
  };

  return (
    <section className="card" aria-label="Respaldo">
      <h2>Respaldo</h2>
      <p className="muted small">Un .zip con tus sesiones, grafo, exámenes, mazos, prompts y tiempo de estudio, {onPhone() ? "donde elijas guardarlo" : "en tu carpeta de Descargas"}. Las API keys no se incluyen.</p>
      <div className="row">
        <button className="btn" onClick={create}>
          Crear respaldo
        </button>
        <label className="btn ghost file-pick">
          Restaurar un respaldo…
          <input type="file" accept=".zip,application/zip" aria-label="Elegir respaldo para restaurar" onChange={(e) => setPending(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      {pending && (
        <div className="notice" role="alert">
          <span>
            Restaurar <strong>{pending.name}</strong> reemplaza tus datos actuales (antes guardo una copia de lo que hay ahora).
          </span>
          <span className="row">
            <button className="btn small danger" onClick={restore}>
              Sí, restaurar
            </button>
            <button className="btn small ghost" onClick={() => setPending(null)}>
              Cancelar
            </button>
          </span>
        </div>
      )}
      {status && (
        <p className="muted small" role="status">
          {status}
        </p>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}

/** AC-62: what to remind and when (saved on this device). */
/** A minutes box that keeps what you type and applies it (clamped) on leaving it, so "25" can be typed. */
function Minutes({ value, label, disabled, onCommit }: { value: number; label: string; disabled: boolean; onCommit: (n: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  useEffect(() => setRaw(String(value)), [value]);
  const commit = () => (raw.trim() !== "" && Number.isFinite(Number(raw)) ? onCommit(Number(raw)) : setRaw(String(value)));
  return <input type="number" min={10} max={240} value={raw} disabled={disabled} aria-label={label} onChange={(e) => setRaw(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

function RemindersSection() {
  const [s, setS] = useState<ReminderSettings>(loadReminderSettings);
  const update = (patch: Partial<ReminderSettings>) => {
    const next = validReminders({ ...s, ...patch });
    setS(next);
    saveReminderSettings(next);
  };
  return (
    <section className="card" aria-label="Recordatorios">
      <h2>Recordatorios</h2>
      <p className="muted small">Avisos del sistema (y dentro de la app) para tus clases, fechas de examen, tarjetas del día, y para que te pares y tomes agua mientras estudiás. El sonido se apaga en los ajustes del pomodoro.</p>
      <label className="check">
        <input type="checkbox" checked={s.enabled} onChange={(e) => update({ enabled: e.target.checked })} /> Recordatorios activados
      </label>
      <div className="goal-form">
        <label>
          Minutos antes de cada clase o bloque
          <input type="number" min={0} max={120} value={s.slotMinutes} disabled={!s.enabled} onChange={(e) => update({ slotMinutes: Number(e.target.value) })} aria-label="Minutos antes de cada clase" />
        </label>
        <label>
          Tarjetas del día a las
          <input type="time" value={s.cardsAt} disabled={!s.enabled} onChange={(e) => update({ cardsAt: e.target.value })} aria-label="Hora del recordatorio de tarjetas" />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={s.exams} disabled={!s.enabled} onChange={(e) => update({ exams: e.target.checked })} /> Cuenta regresiva de exámenes (7, 3 y 1 día antes, y el mismo día)
      </label>
      <div className="health-reminders">
        <div className="check-row">
          <label className="check">
            <input type="checkbox" checked={s.stand} disabled={!s.enabled} onChange={(e) => update({ stand: e.target.checked })} aria-label="Avisarme que me pare" /> Avisarme que me pare cada
          </label>
          <Minutes value={s.standMinutes} disabled={!s.enabled || !s.stand} label="Minutos para pararme" onCommit={(n) => update({ standMinutes: n })} />
          <span className="muted small">min (un pomodoro dura 25). Un descanso del pomodoro cuenta como pararte.</span>
        </div>
        <div className="check-row">
          <label className="check">
            <input type="checkbox" checked={s.water} disabled={!s.enabled} onChange={(e) => update({ water: e.target.checked })} aria-label="Avisarme que tome agua" /> Avisarme que tome agua cada
          </label>
          <Minutes value={s.waterMinutes} disabled={!s.enabled || !s.water} label="Minutos para tomar agua" onCommit={(n) => update({ waterMinutes: n })} />
          <span className="muted small">min</span>
        </div>
      </div>
    </section>
  );
}

/** AC-110: what Eureka remembers of each conversation, to pick it up later — and forgetting it. */
export function SessionMemories() {
  const [list, setList] = useState<RememberedSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.sessionMemories().then(setList).catch(() => setList([]));
  }, []);
  if (!list) return null;
  const forget = async (id: string) => {
    try {
      setList(await api.forgetSessionMemory(id));
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <section className="card" aria-label="Lo que recuerda de tus sesiones">
      <h2>Lo que recuerda de tus sesiones</h2>
      <p className="muted small">
        Cuando una conversación queda quieta unos minutos, Eureka anota en segundo plano qué vieron, qué quedó pendiente y qué te costó, y pasa las ideas a tu grafo. Así el profesor puede retomar otro día. Usa el modelo de la tarea Extractor y queda solo en {thisDevice()}.
      </p>
      {list.length === 0 ? (
        <p className="muted small">Todavía nada: aparece cuando una conversación lleva un rato quieta.</p>
      ) : (
        <ul className="memory-list">
          {list.map((r) => (
            <li key={r.id}>
              <span>
                <strong>{r.title}</strong> <span className="muted small">· {new Date(r.updated_at).toLocaleDateString()}{r.archived ? " · archivada" : ""}</span>
                <p className="small">{r.memory.summary}</p>
                {r.memory.pending.length > 0 && <p className="small muted">Pendiente: {r.memory.pending.join("; ")}</p>}
                {r.memory.struggled.length > 0 && <p className="small muted">Le costó: {r.memory.struggled.join("; ")}</p>}
              </span>
              <button className="btn ghost small" onClick={() => forget(r.id)} aria-label={`Olvidar lo que recuerda de ${r.title}`}>
                Olvidar
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error-text small" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
