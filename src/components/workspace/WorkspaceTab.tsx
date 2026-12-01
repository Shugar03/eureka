import { AccentPicker } from "./AccentPicker";
import type { Theme } from "../../lib/theme";
import { EMPTY_IDENTITY, useWorkspace } from "./WorkspaceContext";
import { AboutFields, NameFields, TreatmentFields } from "./IdentityFields";
import { QuotesSection } from "../quotes/QuotesSection";
import { thisDevice } from "../../lib/platform";

const THEMES: { id: Theme; label: string }[] = [
  { id: "light", label: "Claro" },
  { id: "dark", label: "Oscuro" },
  { id: "system", label: "Según el sistema" },
];

/** AC-78..81: "Mi espacio" — name, accent colour and theme. */
export function WorkspaceTab() {
  const { ws, theme, setTheme, saved, identity, setIdentity } = useWorkspace();
  return (
    <div className="stack">
      <p className="muted small">Este es tu lugar. Elegí cómo se ve y cómo te saluda: es solo tuyo y queda guardado en {thisDevice()}.</p>

      <section className="card" aria-label="Sobre vos">
        <h2>Sobre vos</h2>
        <p className="muted small">Todo es opcional. Se usa para saludarte y para que el asistente te hable como pediste: tu nombre, cómo preferís que te hablemos y qué estudiás se comparten con el modelo de IA que elijas.</p>
        <NameFields identity={identity ?? EMPTY_IDENTITY} onChange={setIdentity} />
        <AboutFields identity={identity ?? EMPTY_IDENTITY} onChange={setIdentity} />
        <TreatmentFields identity={identity ?? EMPTY_IDENTITY} onChange={setIdentity} />
        <div>
          <button className="btn small" onClick={() => setIdentity({ onboarded: false })}>
            Volver a ver la bienvenida
          </button>
        </div>
      </section>

      <section className="card" aria-label="Color de acento">
        <h2>Color de acento</h2>
        <AccentPicker />
        <p className="muted small">Ajustamos el tono para que el texto siempre se lea bien.</p>
      </section>

      <section className="card" aria-label="Tema">
        <h2>Luz</h2>
        <div className="tabs" role="radiogroup" aria-label="Tema de la app">
          {THEMES.map((t) => (
            <button key={t.id} role="radio" aria-label={`Tema ${t.label.toLowerCase()}`} aria-checked={theme === t.id} className={theme === t.id ? "is-active" : ""} onClick={() => setTheme(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <QuotesSection />

      <section className="card" aria-label="Vista previa del espacio">
        <h2>Así se ve</h2>
        <div className="ws-preview">
          <div className="ws-preview-card">
            <strong>{(identity?.first_name.trim() || ws.name.trim()) ? `Hola, ${identity?.first_name.trim() || ws.name.trim()}` : "Hola"}</strong>
            <span>¿Qué querés entender hoy?</span>
            <span className="ws-preview-btn">Empezar</span>
          </div>
        </div>
      </section>

      {!saved && <p className="warn-text small">Este equipo no dejó guardar tus cambios: se ven ahora, pero se pierden al cerrar la app.</p>}
    </div>
  );
}
