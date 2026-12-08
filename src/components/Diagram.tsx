import { useEffect, useId, useState } from "react";

interface Props {
  title: string;
  code: string;
}

/** The theme on screen: "system" follows the OS (a dark diagram on a light page loses its labels). */
function darkTheme(): boolean {
  const theme = document.documentElement.dataset.theme;
  return theme === "light" ? false : theme === "system" ? !!window.matchMedia?.("(prefers-color-scheme: dark)").matches : true;
}

/** Mermaid's "base" theme fed with the real Eureka tokens, so diagrams look native. */
function themeVariables(): Record<string, string> {
  try {
    // In desk mode .desk overrides the palette under :root.
    const cs = getComputedStyle(document.querySelector(".desk") ?? document.documentElement);
    const get = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
    const dark = darkTheme();
    return {
      darkMode: String(dark),
      background: "transparent",
      primaryColor: get("--surface-2", dark ? "#2a3140" : "#ffffff"),
      primaryTextColor: get("--text", dark ? "#f2f3f5" : "#2a2521"),
      primaryBorderColor: get("--border-strong", dark ? "#ffffff33" : "#5a3e243d"),
      secondaryColor: get("--accent-soft", dark ? "#a89ccf33" : "#c9856224"),
      tertiaryColor: get("--bg-2", "transparent"),
      mainBkg: get("--surface-2", "transparent"),
      lineColor: get("--muted", dark ? "#a7aebd" : "#6a6055"),
      textColor: get("--text", dark ? "#f2f3f5" : "#2a2521"),
      fontFamily: '"Outfit", system-ui, sans-serif',
    };
  } catch {
    return {};
  }
}

/** Renders Mermaid lazily (the library is big); invalid code falls back to the source. */
export function Diagram({ title, code }: Props) {
  const [dark, setDark] = useState(darkTheme);
  const [showCode, setShowCode] = useState(false);
  const [max, setMax] = useState(false);
  const id = useId().replace(/:/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // Re-render when the app theme flips without reloading.
  useEffect(() => {
    const update = () => setDark(darkTheme());
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-tone"] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    if (!max) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMax(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [max]);

  useEffect(() => {
    let alive = true;
    setSvg(null);
    setFailed(false);
    import("mermaid")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: themeVariables() });
        const { svg } = await mermaid.render(`mmd-${id}`, code);
        if (alive) setSvg(svg);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [code, id, dark]);

  return (
    <figure className={`visual ${dark ? "is-dark" : ""} ${max ? "is-max" : ""}`} aria-label={`Diagrama: ${title}`} data-testid="diagram">
      <figcaption className="visual-title">
        <span>{title}</span>
        <span className="row">
          <button type="button" className="btn ghost small" aria-pressed={showCode} onClick={() => setShowCode((v) => !v)}>
            {showCode ? "Ocultar código" : "Ver código"}
          </button>
          <button type="button" className="btn ghost small" aria-pressed={max} onClick={() => setMax((m) => !m)}>
            {max ? "Restaurar (Esc)" : "Ampliar"}
          </button>
        </span>
      </figcaption>
      {failed || showCode ? (
        <div className="visual-fallback">
          {failed && <p className="muted small">No se pudo dibujar el diagrama. Código:</p>}
          <pre>
            <code>{code}</code>
          </pre>
        </div>
      ) : svg ? (
        // Mermaid output with securityLevel "strict" (no scripts, sanitized labels).
        <div className="diagram-svg" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p className="muted small">Dibujando…</p>
      )}
    </figure>
  );
}
