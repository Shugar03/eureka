import { useEffect, useState } from "react";
import { errorText, folderApi } from "../../api";
import type { SharedFolder } from "../../types";
import { Icon } from "../Icon";

/**
 * AC-219: Ajustes → Carpetas. The folders the teacher can use, each one read-only
 * or «leer y organizar», and what sharing means.
 */
export function FoldersSettings() {
  const [list, setList] = useState<SharedFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    folderApi.list().then(result => { if (current) setList(result); })
      .catch(e => { if (current) setReadError(errorText(e)); });
    return () => { current = false; };
  }, [revision]);

  const reload = () => {
    setReadError(null);
    setList(null);
    setRevision(n => n + 1);
  };

  const run = async (f: () => Promise<SharedFolder[] | SharedFolder | null>) => {
    setError(null);
    try {
      await f();
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="stack">
      <section className="card fo-intro" aria-label="Carpetas de trabajo">
        <h2><Icon name="folder" />Carpetas de trabajo</h2>
        <p className="muted small">
          El profesor solo ve las carpetas que elijas. Vos aprobás los cambios y podés deshacerlos.
        </p>
        <p className="muted small">El texto que lea se envía a tu servicio de IA, igual que un mensaje del chat.</p>
        <div className="row">
          <button className="btn primary" onClick={() => run(() => folderApi.share(true))}>
            <Icon name="folder" size={16} /> Compartir una carpeta
          </button>
        </div>
        {error && (
          <p className="error-text small" role="alert">
            {error}
          </p>
        )}
      </section>
      {readError !== null ? <div>
        <p className="error-text" role="alert">No pude leer tus carpetas compartidas. {readError}</p>
        <button className="btn small" onClick={reload}>Reintentar lectura</button>
      </div> : list === null && <p className="muted small" role="status">Cargando carpetas…</p>}
      {list && list.length > 0 && (
        <ul className="fo-list" aria-label="Carpetas compartidas">
          {list.map((f) => (
            <li key={f.id} className="card fo-item">
              <span className="fo-icon" aria-hidden>
                <Icon name="folder" size={18} />
              </span>
              <span className="fo-text">
                <strong>{f.label}</strong>
                <small title={f.path}>{f.path}</small>
              </span>
              <label className="fo-mode">
                <span className="sr-only">Permiso de {f.label}</span>
                <select value={f.writable ? "write" : "read"} onChange={(e) => run(() => folderApi.setWritable(f.id, e.target.value === "write"))} aria-label={`Permiso de ${f.label}`}>
                  <option value="write">Leer y organizar</option>
                  <option value="read">Solo leer</option>
                </select>
              </label>
              <button
                className={`btn small ${armed === f.id ? "danger" : "ghost"}`}
                onBlur={() => setArmed(null)}
                onClick={() => (armed === f.id ? (setArmed(null), run(() => folderApi.remove(f.id))) : setArmed(f.id))}
                aria-label={armed === f.id ? `¿Seguro? Dejar de compartir ${f.label}` : `Dejar de compartir ${f.label}`}
              >
                {armed === f.id ? "¿Seguro?" : "Dejar de compartir"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {list && list.length === 0 && <p className="muted small">Todavía no compartiste ninguna carpeta.</p>}
    </div>
  );
}
