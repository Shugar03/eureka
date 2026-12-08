// Declarative specs for the visual engine (AC: show_plot / show_concept_map):
// tolerant parsers that normalize whatever the model sent, or null when the
// payload can't become a visual at all.

export interface PlotParam {
  name: string;
  label?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
}

export type VizColor = "a" | "b" | "c" | "d" | "muted";

export interface PlotSeries {
  kind?: "fn" | "parametric" | "points";
  expr?: string;
  x_expr?: string;
  y_expr?: string;
  t_range?: [number, number];
  points?: [number, number][];
  label?: string;
  color?: VizColor;
  dashed?: boolean;
  area?: { from: string | number; to: string | number };
  tangent_at?: string | number;
}

export interface PlotVector {
  from?: [string | number, string | number];
  to: [string | number, string | number];
  label?: string;
  color?: "a" | "b" | "c" | "d";
  dashed?: boolean;
}

export interface PlotPoint {
  x: string | number;
  y: string | number;
  label?: string;
  color?: "a" | "b" | "c" | "d";
}

export interface PlotReadout {
  label: string;
  expr: string;
  unit?: string;
  color?: "a" | "b" | "c" | "d";
}

export interface PlotSpec {
  title: string;
  subtitle?: string;
  x_label?: string;
  y_label?: string;
  x_range: [number, number];
  y_range: [number, number];
  equal_aspect?: boolean;
  params?: PlotParam[];
  series?: PlotSeries[];
  vectors?: PlotVector[];
  points?: PlotPoint[];
  readouts?: PlotReadout[];
}

export interface ConceptNode {
  id: string;
  label: string;
  summary?: string;
  group?: "core" | "concept" | "example" | "law" | "caution";
}

export interface ConceptEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

export interface ConceptMapSpec {
  title: string;
  subtitle?: string;
  direction?: "TB" | "LR";
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

export const PLOT_LIMITS = { params: 6, series: 8, vectors: 12, points: 16, readouts: 6 } as const;
export const MAP_LIMITS = { nodes: [2, 30] as const, edges: 60 };

const NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const GROUPS = new Set(["core", "concept", "example", "law", "caution"]);
const COLORS = new Set(["a", "b", "c", "d", "muted"]);
const BRIGHT = new Set(["a", "b", "c", "d"]);

function obj(v: unknown): Record<string, unknown> | null {
  if (typeof v === "string") {
    try {
      return obj(JSON.parse(v));
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function pair(v: unknown, lo: number, hi: number): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const a = num(v[0]);
  const b = num(v[1]);
  return a !== null && b !== null && a < b ? [a, b] : lo < hi ? [lo, hi] : null;
}

function exprish(v: unknown): string | number | null {
  const n = num(v);
  if (n !== null) return n;
  return str(v) ?? null;
}

function color(v: unknown, allowMuted = false): VizColor | undefined {
  const c = str(v);
  return c && (COLORS.has(c) && (allowMuted || BRIGHT.has(c))) ? (c as VizColor) : undefined;
}

function params(raw: unknown): PlotParam[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PlotParam[] = [];
  for (const p of raw.slice(0, PLOT_LIMITS.params + 4)) {
    const o = obj(p);
    if (!o) continue;
    const name = str(o.name);
    const min = num(o.min);
    const max = num(o.max);
    if (!name || !NAME_RE.test(name) || name.length > 24 || min === null || max === null || !(min < max)) continue;
    const value = num(o.value);
    const step = num(o.step);
    out.push({
      name,
      label: str(o.label),
      min,
      max,
      step: step !== null && step > 0 ? step : undefined,
      value: value !== null ? Math.min(max, Math.max(min, value)) : (min + max) / 2,
      unit: str(o.unit),
    });
    if (out.length >= PLOT_LIMITS.params) break;
  }
  return out.length ? out : undefined;
}

function series(raw: unknown): PlotSeries[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PlotSeries[] = [];
  for (const s of raw.slice(0, PLOT_LIMITS.series + 4)) {
    const o = obj(s);
    if (!o) continue;
    const kind = str(o.kind);
    const k = kind === "parametric" || kind === "points" ? kind : "fn";
    const t = pair(o.t_range, 0, Math.PI * 2);
    const area = obj(o.area);
    const pts = Array.isArray(o.points)
      ? o.points.flatMap((p): [number, number][] => {
          if (!Array.isArray(p) || p.length !== 2) return [];
          const x = num(p[0]);
          const y = num(p[1]);
          return x !== null && y !== null ? [[x, y]] : [];
        })
      : undefined;
    const item: PlotSeries = {
      kind: k,
      expr: str(o.expr),
      x_expr: str(o.x_expr),
      y_expr: str(o.y_expr),
      t_range: t ?? undefined,
      points: pts?.length ? pts.slice(0, 200) : undefined,
      label: str(o.label),
      color: color(o.color, true),
      dashed: o.dashed === true,
      area: area ? { from: exprish(area.from) ?? 0, to: exprish(area.to) ?? 1 } : undefined,
      tangent_at: exprish(o.tangent_at) ?? undefined,
    };
    if (k === "fn" && !item.expr) continue;
    if (k === "parametric" && (!item.x_expr || !item.y_expr)) continue;
    if (k === "points" && !item.points) continue;
    out.push(item);
    if (out.length >= PLOT_LIMITS.series) break;
  }
  return out.length ? out : undefined;
}

function vectors(raw: unknown): PlotVector[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PlotVector[] = [];
  for (const v of raw.slice(0, PLOT_LIMITS.vectors + 4)) {
    const o = obj(v);
    if (!o || !Array.isArray(o.to) || o.to.length !== 2) continue;
    const to: [string | number, string | number] = [exprish(o.to[0]) ?? 0, exprish(o.to[1]) ?? 0];
    const from: [string | number, string | number] = Array.isArray(o.from) && o.from.length === 2 ? [exprish(o.from[0]) ?? 0, exprish(o.from[1]) ?? 0] : [0, 0];
    out.push({ from, to, label: str(o.label), color: color(o.color) as "a" | "b" | "c" | "d" | undefined, dashed: o.dashed === true });
    if (out.length >= PLOT_LIMITS.vectors) break;
  }
  return out.length ? out : undefined;
}

function points(raw: unknown): PlotPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PlotPoint[] = [];
  for (const p of raw.slice(0, PLOT_LIMITS.points + 4)) {
    const o = obj(p);
    if (!o) continue;
    const x = exprish(o.x);
    const y = exprish(o.y);
    if (x === null || y === null) continue;
    out.push({ x, y, label: str(o.label), color: color(o.color) as "a" | "b" | "c" | "d" | undefined });
    if (out.length >= PLOT_LIMITS.points) break;
  }
  return out.length ? out : undefined;
}

function readouts(raw: unknown): PlotReadout[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PlotReadout[] = [];
  for (const r of raw.slice(0, PLOT_LIMITS.readouts + 2)) {
    const o = obj(r);
    if (!o) continue;
    const label = str(o.label);
    const expr = str(o.expr);
    if (!label || !expr) continue;
    out.push({ label, expr, unit: str(o.unit), color: color(o.color) as "a" | "b" | "c" | "d" | undefined });
    if (out.length >= PLOT_LIMITS.readouts) break;
  }
  return out.length ? out : undefined;
}

/** Normalizes a show_plot payload; null when nothing drawable survives. */
export function parsePlotSpec(raw: unknown): PlotSpec | null {
  const o = obj(raw);
  if (!o) return null;
  const title = str(o.title);
  if (!title || title.length > 120) return null;
  const s = series(o.series);
  const v = vectors(o.vectors);
  const p = points(o.points);
  if (!s && !v && !p) return null;
  return {
    title,
    subtitle: str(o.subtitle),
    x_label: str(o.x_label),
    y_label: str(o.y_label),
    x_range: pair(o.x_range, -6, 6) ?? [-6, 6],
    y_range: pair(o.y_range, -4, 4) ?? [-4, 4],
    equal_aspect: o.equal_aspect === true,
    params: params(o.params),
    series: s,
    vectors: v,
    points: p,
    readouts: readouts(o.readouts),
  };
}

/** Normalizes a show_concept_map payload; null when it can't be a map. */
export function parseConceptMapSpec(raw: unknown): ConceptMapSpec | null {
  const o = obj(raw);
  if (!o) return null;
  const title = str(o.title);
  if (!title || title.length > 120 || !Array.isArray(o.nodes)) return null;
  const seen = new Set<string>();
  const nodes: ConceptNode[] = [];
  for (const n of o.nodes.slice(0, MAP_LIMITS.nodes[1] + 4)) {
    const no = obj(n);
    if (!no) continue;
    const id = str(no.id);
    const label = str(no.label);
    if (!id || id.length > 40 || !label || label.length > 160 || seen.has(id)) continue;
    seen.add(id);
    const g = str(no.group);
    nodes.push({ id, label, summary: str(no.summary), group: g && GROUPS.has(g) ? (g as ConceptNode["group"]) : undefined });
    if (nodes.length >= MAP_LIMITS.nodes[1]) break;
  }
  if (nodes.length < MAP_LIMITS.nodes[0]) return null;
  const edges: ConceptEdge[] = [];
  if (Array.isArray(o.edges)) {
    for (const e of o.edges.slice(0, MAP_LIMITS.edges + 10)) {
      const eo = obj(e);
      if (!eo) continue;
      const from = str(eo.from);
      const to = str(eo.to);
      if (!from || !to || !seen.has(from) || !seen.has(to)) continue;
      edges.push({ from, to, label: str(eo.label), dashed: eo.dashed === true });
      if (edges.length >= MAP_LIMITS.edges) break;
    }
  }
  const dir = str(o.direction);
  return { title, subtitle: str(o.subtitle), direction: dir === "LR" ? "LR" : "TB", nodes, edges };
}
