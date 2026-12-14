import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { errorText, libraryApi } from "../api";
import type { ImportWebResult, WebProgress } from "../types";
import { Icon } from "./Icon";

interface Props {
  /** Links the imported book to this subject (hub's Fuentes tab). */
  examId?: string;
  onImported?: (result: ImportWebResult) => void;
}

const isYoutube = (url: string) => /(?:youtube\.com\/(?:watch|shorts|embed|live)|youtu\.be\/)/.test(url);

/** H2: one input to import a web page, a YouTube video or a whole docs site. */
export function WebImportBar({ examId, onImported }: Props) {
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<"page" | "site">("page");
  const [limit, setLimit] = useState(25);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<WebProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const unlisten = useRef<(() => void) | null>(null);

  useEffect(() => {
    listen<WebProgress>("library:web-progress", (e) => setProgress(e.payload))
      .then((off) => (unlisten.current = off))
      .catch(() => {});
    return () => unlisten.current?.();
  }, []);

  const go = async () => {
    const u = url.trim();
    if (!u) return;
    setBusy(true);
    setError(null);
    setWarning(null);
    setProgress(null);
    try {
      const result = isYoutube(u) || mode === "page" ? await libraryApi.importUrl(u, undefined, examId) : await libraryApi.importSite(u, undefined, limit, examId);
      setWarning(result.warning);
      setUrl("");
      onImported?.(result);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const cancel = async () => {
    await libraryApi.cancelSiteImport().catch(() => {});
    setBusy(false);
    setProgress(null);
  };

  const docs = mode === "site" && !isYoutube(url);
  return (
    <div className="web-import">
      <div className="row">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Pegá una URL de documentación, artículo o video de YouTube…"
          aria-label="URL a importar"
          disabled={busy}
          onKeyDown={(e) => e.key === "Enter" && void go()}
        />
        {busy && docs && (
          <button className="btn small" onClick={cancel}>
            Cancelar
          </button>
        )}
        <button className="btn primary small" disabled={busy || !url.trim()} onClick={() => void go()}>
          {busy ? "Importando…" : "Importar"}
        </button>
      </div>
      {!isYoutube(url) && (
        <div className="row web-import-modes" role="radiogroup" aria-label="Modo de importación">
          <label className="muted small">
            <input type="radio" name="web-import-mode" checked={mode === "page"} onChange={() => setMode("page")} /> Una página
          </label>
          <label className="muted small">
            <input type="radio" name="web-import-mode" checked={mode === "site"} onChange={() => setMode("site")} /> Documentación (hasta{" "}
            <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="Límite de páginas" disabled={mode !== "site"}>
              {[15, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>{" "}
            págs)
          </label>
        </div>
      )}
      {progress && (
        <p className="muted small" role="status">
          <Icon name="book" size={12} /> Leyendo página {progress.done} de {progress.total}…
        </p>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      {warning && !error && (
        <p className="muted small" role="note">
          {warning}
        </p>
      )}
    </div>
  );
}
