import { AccentPicker } from "./AccentPicker";
import type { Theme } from "../../lib/theme";
import { EMPTY_IDENTITY, useWorkspace } from "./WorkspaceContext";
import { AboutFields, NameFields, TreatmentFields } from "./IdentityFields";
import { QuotesSection } from "../quotes/QuotesSection";
import { Icon } from "../Icon";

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
      <section className="card" aria-label="Sobre vos">
        <h2><Icon name="cap" />Sobre vos</h2>
        <p className="muted small">Es opcional. Lo que completes se comparte con tu profesor de IA.</p>
        <NameFields identity={identity ?? EMPTY_IDENTITY} onChange={setIdentity} />
        <details className="profile-extra"><summary>Mis estudios y cómo quiero que me hablen</summary>
        <AboutFields identity={identity ?? EMPTY_IDENTITY} onChange={setIdentity} />
        <TreatmentFields identity={identity ?? EMPTY_IDENTITY} onChange={setIdentity} />
        </details>
        <div>
          <button className="btn small" onClick={() => setIdentity({ onboarded: false })}>
            Volver a ver la bienvenida
          </button>
        </div>
      </section>

      <section className="card" aria-label="Color de acento">
        <h2><Icon name="pencil" />Color de acento</h2>
        <AccentPicker />
      </section>

      <section className="card" aria-label="Tema">
        <h2><Icon name="sun" />Luz</h2>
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
