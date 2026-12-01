import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { keepFocusInside, useModalFocus } from "./a11y/useModalFocus";

export interface Command {
  id: string;
  label: string;
  group: string;
  hint?: string;
  run: () => void;
}

export function CommandMenu({ commands, onClose, fallback }: { commands: Command[]; onClose: () => void; fallback?: RefObject<HTMLElement | null> }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const backdrop = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useModalFocus(backdrop, input, true, fallback);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
  }, [commands, query]);

  // Escape closes even if focus left the input.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useLayoutEffect(() => {
    list.current?.querySelectorAll('[role="option"]')[index]?.scrollIntoView?.({ block: "nearest" });
  }, [index, results]);

  const pick = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const move = (delta: number) => {
    if (!results.length) return;
    setIndex((i) => Math.max(0, Math.min(i + delta, results.length - 1)));
  };

  let lastGroup = "";
  return (
    <div ref={backdrop} className="cmd-backdrop" data-testid="cmd-backdrop" onMouseDown={(e) => {
      e.preventDefault();
      onClose();
    }}>
      <div className="cmd" role="dialog" aria-modal="true" aria-label="Paleta de comandos" onKeyDown={keepFocusInside} onMouseDown={(e) => {
          e.stopPropagation();
          // Keep focus in the input so arrows/Enter/Escape keep working.
          if (e.target !== input.current) e.preventDefault();
        }}
      >
        <input
          ref={input}
          className="cmd-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          placeholder="Escribí un comando o buscá una sesión…"
          aria-label="Buscar comando"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmd-list"
          aria-activedescendant={results[index] ? `cmd-${results[index].id}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(results[index]);
            }
          }}
        />
        <div ref={list} className="cmd-list" id="cmd-list" role="listbox" aria-label="Resultados">
          {results.length === 0 && <p className="cmd-empty">Sin resultados</p>}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <div key={c.id}>
                {header && <div className="cmd-group">{header}</div>}
                <button
                  id={`cmd-${c.id}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === index}
                  className={`cmd-item ${i === index ? "is-active" : ""}`}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => pick(c)}
                >
                  <span className="cmd-label">{c.label}</span>
                  {c.hint && <kbd>{c.hint}</kbd>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
