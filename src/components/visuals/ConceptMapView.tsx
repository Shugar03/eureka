// Interactive concept map for show_concept_map / eureka-map: dagre layout,
// SVG bezier edges, semantic groups, pan/zoom, and a click inspector that
// highlights a node's neighbourhood. $...$ labels render through KaTeX.
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import dagre from "@dagrejs/dagre";
import type { ConceptMapSpec, ConceptNode } from "../../lib/visualSpecs";
import { mathHtml } from "./PlotView";

interface Laid {
  node: ConceptNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

const NODE_H = 40;

function layout(spec: ConceptMapSpec): { nodes: Laid[]; w: number; h: number } {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: spec.direction ?? "TB", nodesep: 26, ranksep: 52, marginx: 12, marginy: 12 });
  g.setDefaultEdgeLabel(() => ({}));
  const widths = new Map<string, number>();
  for (const n of spec.nodes) {
    const plain = n.label.replace(/\$[^$]*\$/g, (m) => m.slice(1, -1));
    const w = Math.min(240, Math.max(72, plain.length * 7.2 + 26));
    widths.set(n.id, w);
    g.setNode(n.id, { width: w, height: NODE_H });
  }
  for (const e of spec.edges) if (g.hasNode(e.from) && g.hasNode(e.to)) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const nodes = spec.nodes.map((n) => {
    const p = g.node(n.id);
    const w = widths.get(n.id) ?? 100;
    return { node: n, x: p.x - w / 2, y: p.y - NODE_H / 2, w, h: NODE_H };
  });
  return { nodes, w: Math.max(1, g.graph().width ?? 1), h: Math.max(1, g.graph().height ?? 1) };
}

export function ConceptMapView({ spec, opened = false, onOpen, onClose, onAskConcept, expanded = false }: { spec: ConceptMapSpec; opened?: boolean; onOpen?: () => void; onClose?: () => void; onAskConcept?: (label: string) => void; expanded?: boolean }) {
  const { nodes, w, h } = useMemo(() => layout(spec), [spec]);
  const markerId = `cmap-arrow-${useId().replace(/:/g, "")}`;
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const stage = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.node.id, n])), [nodes]);

  const fit = () => {
    const el = stage.current;
    const vw = el?.clientWidth ?? 1;
    const vh = el?.clientHeight ?? (expanded ? 480 : 320);
    const k = Math.min(vw / w, vh / h, 2) * 0.96;
    setView({ x: (vw - w * k) / 2, y: (vh - h * k) / 2, k });
  };
  // First paint: fit the whole map.
  useEffect(() => {
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  const neighbours = useMemo(() => {
    if (!selected) return null;
    const into = new Set<string>();
    const out = new Set<string>();
    for (const e of spec.edges) {
      if (e.from === selected) out.add(e.to);
      if (e.to === selected) into.add(e.from);
    }
    return { into, out, all: new Set([...into, ...out, selected]) };
  }, [selected, spec.edges]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".cmap-node")) return;
    drag.current = { x: e.clientX - view.x, y: e.clientY - view.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current) setView((v) => ({ ...v, x: e.clientX - drag.current!.x, y: e.clientY - drag.current!.y }));
  };
  // Native listener: React's synthetic wheel is passive, so only this can
  // preventDefault and keep the chat from scrolling while zooming the map.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const k = Math.min(4, Math.max(0.2, v.k * (e.deltaY > 0 ? 1 / 1.15 : 1.15)));
        const s = k / v.k;
        return { k, x: mx - (mx - v.x) * s, y: my - (my - v.y) * s };
      });
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, []);

  const sel = selected ? byId.get(selected) : null;
  const rel = (dir: "from" | "to") => spec.edges.filter((e) => e[dir === "from" ? "to" : "from"] === selected).map((e) => ({ id: dir === "from" ? e.from : e.to, label: e.label }));

  const nodeClass = (id: string, group?: string) =>
    `cmap-node cmap-${group ?? "concept"}${selected === id ? " is-sel" : ""}${neighbours && !neighbours.all.has(id) ? " is-dim" : ""}${neighbours?.all.has(id) && selected !== id ? " is-near" : ""}`;
  const edgeDim = (from: string, to: string) => (neighbours ? (from === selected || to === selected ? " is-near" : " is-dim") : "");

  if (opened) {
    return (
      <figure className="visual is-opened" aria-label={`Mapa conceptual: ${spec.title}`} data-testid="concept-map">
        <figcaption className="visual-title">
          <span>{spec.title}</span>
          <span className="row">
            <button type="button" className="btn ghost small" onClick={onClose}>
              Cerrar panel
            </button>
          </span>
        </figcaption>
        <p className="muted small demo-opened">Este mapa está abierto en el panel de la derecha.</p>
      </figure>
    );
  }

  return (
    <figure className={`visual cmap-card ${expanded ? "is-expanded" : ""}`} aria-label={`Mapa conceptual: ${spec.title}`} data-testid="concept-map">
      <figcaption className="visual-title">
        <span>
          {expanded
            ? spec.subtitle && <span className="muted">{spec.subtitle}</span>
            : (
              <>
                {spec.title}
                {spec.subtitle && <span className="muted"> · {spec.subtitle}</span>}
              </>
            )}
        </span>
        <span className="row">
          <button type="button" className="btn ghost small" aria-label="Alejar" onClick={() => setView((v) => ({ ...v, k: Math.max(0.2, v.k / 1.25) }))}>
            −
          </button>
          <button type="button" className="btn ghost small" aria-label="Acercar" onClick={() => setView((v) => ({ ...v, k: Math.min(4, v.k * 1.25) }))}>
            +
          </button>
          <button type="button" className="btn ghost small" onClick={fit}>
            Ajustar
          </button>
          {onOpen && (
            <button type="button" className="btn ghost small" onClick={onOpen}>
              Abrir en el panel
            </button>
          )}
        </span>
      </figcaption>
      <div className="cmap-stage" ref={stage} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        <svg className="cmap-svg" role="group" aria-label={spec.title}>
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            <defs>
              <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,1 L9,5 L0,9 Z" className="cmap-arrowhead" />
              </marker>
            </defs>
            {spec.edges.map((e, i) => {
              const a = byId.get(e.from);
              const b = byId.get(e.to);
              if (!a || !b) return null;
              // Ports on the node borders so the rect never covers the arrowhead.
              let ax: number, ay: number, bx: number, by: number;
              if (spec.direction === "LR") {
                const forward = b.x >= a.x;
                ax = forward ? a.x + a.w : a.x;
                ay = a.y + a.h / 2;
                bx = forward ? b.x : b.x + b.w;
                by = b.y + b.h / 2;
              } else {
                const forward = b.y >= a.y;
                ax = a.x + a.w / 2;
                ay = forward ? a.y + a.h : a.y;
                bx = b.x + b.w / 2;
                by = forward ? b.y : b.y + b.h;
              }
              const dx = spec.direction === "LR" ? Math.abs(bx - ax) / 2 : 0;
              const dy = spec.direction === "LR" ? 0 : Math.abs(by - ay) / 2;
              const path = `M${ax},${ay} C${ax + dx},${ay + dy} ${bx - dx},${by - dy} ${bx},${by}`;
              const pillW = e.label ? e.label.length * 6.4 + 18 : 0;
              return (
                <g key={i} className={`cmap-edge${edgeDim(e.from, e.to)}`}>
                  <path d={path} fill="none" markerEnd={`url(#${markerId})`} strokeDasharray={e.dashed ? "5 4" : undefined} />
                  {e.label && (
                    <g transform={`translate(${(ax + bx) / 2},${(ay + by) / 2})`}>
                      <rect className="cmap-edge-pill" x={-pillW / 2} y={-9} width={pillW} height={18} rx={9} />
                      <text className="cmap-edge-label" textAnchor="middle" dominantBaseline="central">
                        {e.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
            {nodes.map((n) => (
              <g
                key={n.node.id}
                className={nodeClass(n.node.id, n.node.group)}
                transform={`translate(${n.x},${n.y})`}
                role="button"
                tabIndex={0}
                aria-label={n.node.label.replace(/\$/g, "")}
                aria-pressed={selected === n.node.id}
                onClick={() => setSelected((s) => (s === n.node.id ? null : n.node.id))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected((s) => (s === n.node.id ? null : n.node.id));
                  }
                }}
              >
                <rect width={n.w} height={n.h} rx={10} className="cmap-rect" />
                <foreignObject x={4} y={0} width={n.w - 8} height={n.h}>
                  <div className="cmap-label">
                    <span className="cmap-label-inner" dangerouslySetInnerHTML={{ __html: mathHtml(n.node.label) }} />
                  </div>
                </foreignObject>
              </g>
            ))}
          </g>
        </svg>
      </div>
      {sel && (
        <div className="cmap-inspector" data-testid="cmap-inspector">
          <div className="cmap-inspector-head">
            <strong dangerouslySetInnerHTML={{ __html: mathHtml(sel.node.label) }} />
            <button type="button" className="link small" onClick={() => setSelected(null)}>
              Cerrar
            </button>
          </div>
          {sel.node.summary && <p className="small" dangerouslySetInnerHTML={{ __html: mathHtml(sel.node.summary) }} />}
          {rel("from").length > 0 && (
            <p className="small muted">
              Depende de:{" "}
              {rel("from").map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ", "}
                  <span dangerouslySetInnerHTML={{ __html: mathHtml(byId.get(r.id)?.node.label ?? r.id) }} />
                  {r.label ? ` (${r.label})` : ""}
                </span>
              ))}
            </p>
          )}
          {rel("to").length > 0 && (
            <p className="small muted">
              Conecta con:{" "}
              {rel("to").map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ", "}
                  <span dangerouslySetInnerHTML={{ __html: mathHtml(byId.get(r.id)?.node.label ?? r.id) }} />
                  {r.label ? ` (${r.label})` : ""}
                </span>
              ))}
            </p>
          )}
          {onAskConcept && (
            <button type="button" className="btn small" onClick={() => onAskConcept(sel.node.label.replace(/\$/g, ""))}>
              Preguntar por este concepto
            </button>
          )}
        </div>
      )}
    </figure>
  );
}
