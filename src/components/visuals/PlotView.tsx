// Interactive plot for show_plot / eureka-plot: HiDPI canvas, pan/zoom, live
// params, crosshair with snap-to-curve, tangents, integrals, vectors and
// KaTeX readouts — all on the theme's tokens. Degrades cleanly in jsdom.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import katex from "katex";
import { compileExpr, type CompiledExpr } from "../../lib/mathExpr";
import type { PlotSpec, PlotSeries, VizColor } from "../../lib/visualSpecs";

const PAD = { l: 44, r: 12, t: 12, b: 26 };

interface Theme {
  a: string;
  b: string;
  c: string;
  d: string;
  muted: string;
  grid: string;
  text: string;
  dim: string;
  axis: string;
  bg: string;
}

function readTheme(): Theme {
  const fallback: Theme = { a: "#8ab6ff", b: "#f2a2c0", c: "#8fd6a5", d: "#e8c87e", muted: "#9aa3b2", grid: "rgba(140,150,170,.16)", text: "#f2f3f5", dim: "#a7aebd", axis: "#a7aebd", bg: "#161b25" };
  try {
    // In desk mode .desk overrides the palette under :root.
    const cs = getComputedStyle(document.querySelector(".desk") ?? document.documentElement);
    const get = (n: string) => cs.getPropertyValue(n).trim();
    return {
      a: get("--viz-a") || fallback.a,
      b: get("--viz-b") || fallback.b,
      c: get("--viz-c") || fallback.c,
      d: get("--viz-d") || fallback.d,
      muted: fallback.muted,
      grid: get("--viz-grid") || fallback.grid,
      text: get("--text") || fallback.text,
      dim: get("--muted") || fallback.dim,
      axis: get("--muted") || fallback.axis,
      bg: get("--bg") || fallback.bg,
    };
  } catch {
    return fallback;
  }
}

/** Re-reads the theme tokens when data-theme/data-tone/style change. */
function useTheme(): Theme {
  const [theme, setTheme] = useState(readTheme);
  useEffect(() => {
    const update = () => setTheme(readTheme());
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-tone", "style", "class"] });
    return () => mo.disconnect();
  }, []);
  return theme;
}

const colorOf = (t: Theme, c?: VizColor) => (c === "b" ? t.b : c === "c" ? t.c : c === "d" ? t.d : c === "muted" ? t.dim : t.a);
const PALETTE: VizColor[] = ["a", "b", "c", "d"];

const fmt = (n: number): string => {
  if (!Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a !== 0 && (a >= 1e6 || a < 1e-4)) return n.toExponential(2);
  return String(Math.round(n * 1e4) / 1e4);
};

/** Renders a label through KaTeX: each $...$ segment as math, the rest as
 *  plain text; without $, a heuristic decides if the whole label is math. */
export function mathHtml(text: string): string {
  if (/\$[^$]+\$/.test(text)) {
    return text
      .split(/(\$[^$]+\$)/g)
      .map((part) => {
        if (!part.startsWith("$") || !part.endsWith("$") || part.length < 3) return escapeHtml(part);
        try {
          return katex.renderToString(part.slice(1, -1), { throwOnError: false });
        } catch {
          return escapeHtml(part);
        }
      })
      .join("");
  }
  const mathy = /\\|[_^{}]|\b(sin|cos|tan|sqrt|frac|theta|pi|alpha|beta)\b/.test(text) || /^\s*[\w\s]+\s*=\s*.+$/.test(text);
  // Spanish prose ("Pendiente en 8", "Valor máximo") stays plain text.
  if (!mathy || (/[A-Za-zÁÉÍÓÚáéíóúñÑ]{3,} +[A-Za-zÁÉÍÓÚáéíóúñÑ]{3,}/.test(text) && !/[\\_^{}=+\-*/()\d]/.test(text))) return escapeHtml(text);
  try {
    return katex.renderToString(text, { throwOnError: false });
  } catch {
    return escapeHtml(text);
  }
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function niceStep(span: number, target: number): number {
  const raw = span / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * p;
}

interface Compiled {
  fn?: CompiledExpr;
  x?: CompiledExpr;
  y?: CompiledExpr;
  error?: string;
}

export function PlotView({ spec, opened = false, onOpen, onClose, expanded = false }: { spec: PlotSpec; opened?: boolean; onOpen?: () => void; onClose?: () => void; expanded?: boolean }) {
  const theme = useTheme();
  const known = useMemo(() => (spec.params ?? []).map((p) => p.name), [spec.params]);
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries((spec.params ?? []).map((p) => [p.name, p.value])));
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState<{ px: number; py: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef({ x0: spec.x_range[0], x1: spec.x_range[1], y0: spec.y_range[0], y1: spec.y_range[1] });
  const [, bump] = useState(0);
  const redraw = useCallback(() => bump((n) => n + 1), []);
  const animParam = useMemo(() => (spec.params ?? []).find((p) => ["t", "theta", "h"].includes(p.name)) ?? spec.params?.[0], [spec.params]);
  const reduced = useMemo(() => {
    try {
      return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    setValues(Object.fromEntries((spec.params ?? []).map((p) => [p.name, p.value])));
    view.current = { x0: spec.x_range[0], x1: spec.x_range[1], y0: spec.y_range[0], y1: spec.y_range[1] };
    setPlaying(false);
    setHover(null);
  }, [spec]);

  // Play: sweeps t/theta/h (or the first param) between its bounds.
  useEffect(() => {
    if (!playing || !animParam || reduced) return;
    const p = animParam;
    let raf = 0;
    let last = 0;
    const speed = (p.max - p.min) / 9000; // ~9 s per sweep
    const step = (ts: number) => {
      const dt = last ? ts - last : 16;
      last = ts;
      setValues((v) => {
        let n = (v[p.name] ?? p.value) + speed * dt;
        if (n > p.max) n = p.min + ((n - p.min) % (p.max - p.min));
        return { ...v, [p.name]: n };
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, animParam, reduced]);

  const vars = useMemo(() => ({ ...values }), [values]);
  // Expressions compile once per spec+params, not per frame.
  const compileCached = useMemo(() => {
    const cache = new Map<string, CompiledExpr | null>();
    return (v: string | number | undefined): CompiledExpr | null => {
      if (v === undefined || typeof v === "number") return null;
      if (!cache.has(v)) {
        try {
          cache.set(v, compileExpr(v, known));
        } catch {
          cache.set(v, null);
        }
      }
      return cache.get(v)!;
    };
  }, [spec, known]);
  const compiled = useMemo<(Compiled | null)[]>(
    () =>
      (spec.series ?? []).map((s) => {
        try {
          if (s.kind === "points") return {};
          if (s.kind === "parametric") return { x: compileExpr(s.x_expr ?? "", [...known, "t"]), y: compileExpr(s.y_expr ?? "", [...known, "t"]) };
          return { fn: compileExpr(s.expr ?? "", known) };
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) };
        }
      }),
    [spec.series, known],
  );
  const evalExpr = useCallback(
    (v: string | number | undefined, fallback = 0): number => {
      if (v === undefined) return fallback;
      if (typeof v === "number") return v;
      const n = compileCached(v)?.evaluate(vars) ?? NaN;
      return Number.isFinite(n) ? n : fallback;
    },
    [compileCached, vars],
  );

  /** Effective view: with equal_aspect both axes share units-per-pixel,
   *  expanding the tighter axis around its center (never cropping). */
  const equalize = useCallback(
    (v: { x0: number; x1: number; y0: number; y1: number }, pw: number, ph: number) => {
      if (!spec.equal_aspect || pw <= 0 || ph <= 0) return v;
      const s = Math.max((v.x1 - v.x0) / pw, (v.y1 - v.y0) / ph);
      const cx = (v.x0 + v.x1) / 2;
      const cy = (v.y0 + v.y1) / 2;
      return { x0: cx - (s * pw) / 2, x1: cx + (s * pw) / 2, y0: cy - (s * ph) / 2, y1: cy + (s * ph) / 2 };
    },
    [spec.equal_aspect],
  );

  const fnAt = useCallback(
    (s: PlotSeries, c: Compiled | null | undefined, x: number): number => {
      if (s.kind !== "fn" || !c?.fn) return NaN;
      return c.fn.evaluate({ ...vars, x });
    },
    [vars],
  );

  // The render itself: grid, axes, series, vectors, points, crosshair.
  useEffect(() => {
    const cv = canvas.current;
    const el = wrap.current;
    if (!cv || !el) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = el.clientWidth;
    const h = expanded ? Math.max(320, el.clientHeight || 420) : 300;
    if (!w) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = `${w}px`;
    cv.style.height = `${h}px`;
    const ctx = cv.getContext("2d");
    if (!ctx) return; // jsdom: nothing to draw, controls still work
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pw = w - PAD.l - PAD.r;
    const ph = h - PAD.t - PAD.b;
    const { x0, x1, y0, y1 } = equalize(view.current, pw, ph);
    const sx = pw / (x1 - x0);
    const sy = ph / (y1 - y0);
    const toX = (x: number) => PAD.l + (x - x0) * sx;
    const toY = (y: number) => PAD.t + ph - (y - y0) * sy;

    ctx.clearRect(0, 0, w, h);
    ctx.font = "10.5px Outfit, system-ui, sans-serif";

    // Grid + tick labels.
    ctx.strokeStyle = theme.grid;
    ctx.fillStyle = theme.dim;
    ctx.lineWidth = 1;
    const xst = niceStep(x1 - x0, Math.max(2, pw / 72));
    for (let x = Math.ceil(x0 / xst) * xst; x <= x1 + xst / 2; x += xst) {
      ctx.beginPath();
      ctx.moveTo(toX(x), PAD.t);
      ctx.lineTo(toX(x), PAD.t + ph);
      ctx.stroke();
      // Skip labels that would clip at the plot borders.
      if (toX(x) >= PAD.l + 6 && toX(x) <= PAD.l + pw - 10) {
        ctx.textAlign = "center";
        ctx.fillText(fmt(x), toX(x), h - 8);
      }
    }
    const yst = niceStep(y1 - y0, Math.max(2, ph / 48));
    for (let y = Math.ceil(y0 / yst) * yst; y <= y1 + yst / 2; y += yst) {
      ctx.beginPath();
      ctx.moveTo(PAD.l, toY(y));
      ctx.lineTo(PAD.l + pw, toY(y));
      ctx.stroke();
      ctx.textAlign = "right";
      ctx.fillText(fmt(y), PAD.l - 5, toY(y) + 3.5);
    }
    // Axes through zero.
    ctx.strokeStyle = theme.axis;
    ctx.lineWidth = 1.2;
    if (y0 <= 0 && 0 <= y1) {
      ctx.beginPath();
      ctx.moveTo(PAD.l, toY(0));
      ctx.lineTo(PAD.l + pw, toY(0));
      ctx.stroke();
    }
    if (x0 <= 0 && 0 <= x1) {
      ctx.beginPath();
      ctx.moveTo(toX(0), PAD.t);
      ctx.lineTo(toX(0), PAD.t + ph);
      ctx.stroke();
    }
    // Axis labels.
    ctx.textAlign = "left";
    if (spec.x_label) ctx.fillText(spec.x_label, PAD.l + pw - ctx.measureText(spec.x_label).width, h - (y0 <= 0 && 0 <= y1 ? 20 : 8));
    // y_label sits inside the plot, right of the y-axis when there is one.
    if (spec.y_label) {
      const yAxisPx = x0 <= 0 && 0 <= x1 ? toX(0) + 8 : PAD.l + 8;
      ctx.fillText(spec.y_label, Math.min(Math.max(PAD.l + 8, yAxisPx), PAD.l + pw - 60), PAD.t + 12);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.l, PAD.t, pw, ph);
    ctx.clip();

    const seriesList = spec.series ?? [];
    // Area under a curve (definite integral shading), before the curve itself.
    seriesList.forEach((s, i) => {
      const c = compiled[i];
      if (!s.area || !c?.fn) return;
      const a = Math.max(x0, evalExpr(s.area.from, x0));
      const b = Math.min(x1, evalExpr(s.area.to, x1));
      if (!(a < b)) return;
      ctx.fillStyle = colorOf(theme, s.color ?? PALETTE[i % 4]);
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.moveTo(toX(a), toY(0));
      const n = Math.max(8, Math.floor((toX(b) - toX(a)) / 2));
      for (let k = 0; k <= n; k++) {
        const x = a + ((b - a) * k) / n;
        const y = fnAt(s, c, x);
        ctx.lineTo(toX(x), Number.isFinite(y) ? toY(y) : toY(0));
      }
      ctx.lineTo(toX(b), toY(0));
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    seriesList.forEach((s, i) => {
      const c = compiled[i];
      const col = colorOf(theme, s.color ?? PALETTE[i % 4]);
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 2;
      ctx.setLineDash(s.dashed ? [6, 4] : []);
      if (s.kind === "fn" && c?.fn) {
        ctx.beginPath();
        let pen = false;
        let prevY = NaN;
        for (let px = 0; px <= pw; px++) {
          const x = x0 + px / sx;
          const y = fnAt(s, c, x);
          const py = toY(y);
          const jump = Number.isFinite(prevY) && Math.abs(py - prevY) > ph * 1.6;
          if (Number.isFinite(y) && py > -ph * 2 && py < ph * 3 && !jump) {
            pen ? ctx.lineTo(toX(x), py) : ctx.moveTo(toX(x), py);
            pen = true;
          } else pen = false;
          prevY = py;
        }
        ctx.stroke();
      } else if (s.kind === "parametric" && c?.x && c?.y) {
        const [t0, t1] = s.t_range ?? [0, Math.PI * 2];
        ctx.beginPath();
        let pen = false;
        for (let k = 0; k <= 600; k++) {
          const t = t0 + ((t1 - t0) * k) / 600;
          const x = c.x.evaluate({ ...vars, t });
          const y = c.y.evaluate({ ...vars, t });
          if (Number.isFinite(x) && Number.isFinite(y)) {
            pen ? ctx.lineTo(toX(x), toY(y)) : ctx.moveTo(toX(x), toY(y));
            pen = true;
          } else pen = false;
        }
        ctx.stroke();
      } else if (s.kind === "points" && s.points) {
        ctx.setLineDash([]);
        for (const [x, y] of s.points) {
          ctx.beginPath();
          ctx.arc(toX(x), toY(y), 3.5, 0, 7);
          ctx.fill();
        }
      }
      ctx.setLineDash([]);
      // Tangent line at tangent_at with its point and slope.
      if (s.tangent_at !== undefined && c?.fn) {
        const x0t = evalExpr(s.tangent_at, NaN);
        const y0t = fnAt(s, c, x0t);
        const m = c.fn.derivative("x", { ...vars, x: x0t });
        if (Number.isFinite(x0t) && Number.isFinite(y0t) && Number.isFinite(m)) {
          ctx.strokeStyle = col;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(toX(x0), toY(y0t + m * (x0 - x0t)));
          ctx.lineTo(toX(x1), toY(y0t + m * (x1 - x0t)));
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(toX(x0t), toY(y0t), 4.5, 0, 7);
          ctx.fill();
          ctx.strokeStyle = theme.bg;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    });

    // Vectors with clean arrowheads.
    for (const v of spec.vectors ?? []) {
      const x0v = evalExpr(v.from?.[0], 0);
      const y0v = evalExpr(v.from?.[1], 0);
      const x1v = evalExpr(v.to[0], 0);
      const y1v = evalExpr(v.to[1], 0);
      if (![x0v, y0v, x1v, y1v].every(Number.isFinite)) continue;
      const col = colorOf(theme, v.color ?? "b");
      ctx.strokeStyle = ctx.fillStyle = col;
      ctx.lineWidth = 2;
      ctx.setLineDash(v.dashed ? [5, 4] : []);
      const ax = toX(x0v);
      const ay = toY(y0v);
      const bx = toX(x1v);
      const by = toY(y1v);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(by - ay, bx - ax);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - 9 * Math.cos(ang - 0.45), by - 9 * Math.sin(ang - 0.45));
      ctx.lineTo(bx - 9 * Math.cos(ang + 0.45), by - 9 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
      if (v.label) {
        const lx = Math.min(PAD.l + pw - 30, Math.max(PAD.l + 4, bx + 7));
        const ly = Math.min(PAD.t + ph - 4, Math.max(PAD.t + 12, by - 7));
        ctx.fillText(v.label, lx, ly);
      }
    }

    for (const p of spec.points ?? []) {
      const x = evalExpr(p.x, NaN);
      const y = evalExpr(p.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const col = colorOf(theme, p.color ?? "c");
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(toX(x), toY(y), 4, 0, 7);
      ctx.fill();
      if (p.label) {
        ctx.fillText(p.label, Math.min(PAD.l + pw - 30, toX(x) + 7), Math.max(PAD.t + 12, toY(y) - 7));
      }
    }

    // Crosshair snapped to the closest fn curve at the hovered x.
    if (hover && hover.px >= PAD.l && hover.px <= PAD.l + pw && hover.py >= PAD.t && hover.py <= PAD.t + ph) {
      const hx = x0 + (hover.px - PAD.l) / sx;
      let best: { y: number; i: number; d: number } | null = null;
      for (const [i, s] of seriesList.entries()) {
        const y = fnAt(s, compiled[i], hx);
        if (!Number.isFinite(y)) continue;
        const d = Math.abs(toY(y) - hover.py);
        if (d < 24 && (!best || d < best.d)) best = { y, i, d };
      }
      ctx.strokeStyle = theme.dim;
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      const snapY = best ? toY(best.y) : hover.py;
      ctx.beginPath();
      ctx.moveTo(hover.px, PAD.t);
      ctx.lineTo(hover.px, PAD.t + ph);
      ctx.moveTo(PAD.l, snapY);
      ctx.lineTo(PAD.l + pw, snapY);
      ctx.stroke();
      ctx.setLineDash([]);
      if (best) {
        const col = colorOf(theme, seriesList[best.i].color ?? PALETTE[best.i % 4]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(hover.px, snapY, 4.5, 0, 7);
        ctx.fill();
      }
      const hy = best ? best.y : y0 + (PAD.t + ph - hover.py) / sy;
      const label = `(${fmt(hx)}, ${fmt(hy)})`;
      ctx.fillStyle = theme.text;
      const tw = ctx.measureText(label).width;
      ctx.fillText(label, Math.min(Math.max(hover.px + 8, PAD.l + 2), PAD.l + pw - tw - 2), Math.max(snapY - 8, PAD.t + 10));
    }
    ctx.restore();
  });

  // Keep the canvas the wrap's size.
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(redraw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [redraw]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    drag.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cv = canvas.current;
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    setHover({ px: e.clientX - r.left, py: e.clientY - r.top });
    if (drag.current) {
      const v = equalize(view.current, r.width - PAD.l - PAD.r, r.height - PAD.t - PAD.b);
      const dx = ((drag.current.x - e.clientX) * (v.x1 - v.x0)) / Math.max(1, r.width - PAD.l - PAD.r);
      const dy = ((e.clientY - drag.current.y) * (v.y1 - v.y0)) / Math.max(1, r.height - PAD.t - PAD.b);
      view.current.x0 += dx;
      view.current.x1 += dx;
      view.current.y0 += dy;
      view.current.y1 += dy;
      drag.current = { x: e.clientX, y: e.clientY };
      redraw();
    }
  };
  const zoomAt = useCallback(
    (clientX: number, clientY: number, deltaY: number) => {
      const cv = canvas.current;
      if (!cv) return;
      const r = cv.getBoundingClientRect();
      const pw = Math.max(1, r.width - PAD.l - PAD.r);
      const ph = Math.max(1, r.height - PAD.t - PAD.b);
      const v = equalize(view.current, pw, ph);
      const mx = v.x0 + ((clientX - r.left - PAD.l) / pw) * (v.x1 - v.x0);
      const my = v.y0 + (1 - (clientY - r.top - PAD.t) / ph) * (v.y1 - v.y0);
      const f = deltaY > 0 ? 1.15 : 1 / 1.15;
      view.current = {
        x0: mx - (mx - v.x0) * f,
        x1: mx + (v.x1 - mx) * f,
        y0: my - (my - v.y0) * f,
        y1: my + (v.y1 - my) * f,
      };
      redraw();
    },
    [equalize, redraw],
  );
  // React wheel handlers are passive in Chromium/WebView2: a native listener
  // can actually preventDefault so zooming doesn't scroll the chat.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, e.deltaY);
    };
    cv.addEventListener("wheel", h, { passive: false });
    return () => cv.removeEventListener("wheel", h);
  }, [zoomAt]);

  const errors = compiled.map((c, i) => (c?.error ? `Serie ${i + 1}: ${c.error}` : null)).filter(Boolean) as string[];

  const readoutRows = useMemo(() => {
    const rows: { label: string; value: string; color?: string }[] = [];
    for (const r of spec.readouts ?? []) {
      const n = compileCached(r.expr)?.evaluate(vars) ?? NaN;
      rows.push({ label: r.label, value: `${fmt(n)}${r.unit ? ` ${r.unit}` : ""}`, color: r.color });
    }
    for (const [i, s] of (spec.series ?? []).entries()) {
      const c = compiled[i];
      if (s.area && c?.fn) {
        const a = evalExpr(s.area.from);
        const b = evalExpr(s.area.to, 1);
        if (a < b) rows.push({ label: `$\\int_{${fmt(a)}}^{${fmt(b)}} f\\,dx$`, value: fmt(c.fn.integral("x", a, b, vars)), color: s.color });
      }
      if (s.tangent_at !== undefined && c?.fn) {
        const x0t = evalExpr(s.tangent_at, NaN);
        const m = c.fn.derivative("x", { ...vars, x: x0t });
        if (Number.isFinite(m)) rows.push({ label: `Pendiente en $x = ${fmt(x0t)}$`, value: fmt(m), color: s.color });
      }
    }
    return rows;
  }, [spec, compileCached, vars, compiled, evalExpr]);

  if (opened) {
    return (
      <figure className="visual is-opened" aria-label={`Gráfico: ${spec.title}`} data-testid="plot">
        <figcaption className="visual-title">
          <span>{spec.title}</span>
          <span className="row">
            <button type="button" className="btn ghost small" onClick={onClose}>
              Cerrar panel
            </button>
          </span>
        </figcaption>
        <p className="muted small demo-opened">Este gráfico está abierto en el panel de la derecha.</p>
      </figure>
    );
  }

  return (
    <figure className={`visual plot-card ${expanded ? "is-expanded" : ""}`} aria-label={`Gráfico: ${spec.title}`} data-testid="plot">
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
          <button type="button" className="btn ghost small" onClick={() => { view.current = { x0: spec.x_range[0], x1: spec.x_range[1], y0: spec.y_range[0], y1: spec.y_range[1] }; redraw(); }}>
            Restablecer vista
          </button>
          {onOpen && (
            <button type="button" className="btn ghost small" onClick={onOpen}>
              Abrir en el panel
            </button>
          )}
        </span>
      </figcaption>
      <div className="plot-canvas-wrap" ref={wrap}>
        <canvas ref={canvas} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onPointerLeave={() => { drag.current = null; setHover(null); }} aria-label={spec.title} role="img" />
      </div>
      {errors.map((e) => (
        <p key={e} className="muted small plot-error" role="status">
          {e}
        </p>
      ))}
      {((spec.series ?? []).some((s) => s.label) || (spec.vectors ?? []).some((v) => v.label)) && (
        <div className="plot-legend">
          {(spec.series ?? []).map((s, i) =>
            s.label ? (
              <span key={i} className="plot-legend-item">
                <i style={{ background: colorOf(theme, s.color ?? PALETTE[i % 4]) }} />
                <span dangerouslySetInnerHTML={{ __html: mathHtml(s.label) }} />
              </span>
            ) : null,
          )}
          {(spec.vectors ?? []).map((v, i) =>
            v.label ? (
              <span key={`v${i}`} className="plot-legend-item">
                <i style={{ background: colorOf(theme, v.color ?? "b") }} />
                <span dangerouslySetInnerHTML={{ __html: mathHtml(v.label) }} />
              </span>
            ) : null,
          )}
        </div>
      )}
      {readoutRows.length > 0 && (
        <div className="plot-readouts">
          {readoutRows.map((r, i) => (
            <span key={i} className="plot-readout">
              <i style={{ background: colorOf(theme, r.color as VizColor) }} />
              <span dangerouslySetInnerHTML={{ __html: mathHtml(r.label) }} /> = <b className="plot-value">{r.value}</b>
            </span>
          ))}
        </div>
      )}
      {spec.params && spec.params.length > 0 && (
        <div className="plot-controls">
          {spec.params.map((p) => (
            <label key={p.name} className="plot-param">
              <span className="plot-param-name" dangerouslySetInnerHTML={{ __html: mathHtml(p.label ?? p.name) }} />
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step ?? (p.max - p.min) / 200}
                value={values[p.name] ?? p.value}
                onChange={(e) => setValues((v) => ({ ...v, [p.name]: Number(e.target.value) }))}
                aria-label={p.label ?? p.name}
              />
              <span className="plot-param-value">
                {fmt(values[p.name] ?? p.value)}
                {p.unit ? ` ${p.unit}` : ""}
              </span>
            </label>
          ))}
          {!reduced && animParam && (
            <button type="button" className="btn ghost small" aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
              {playing ? "Pausa" : "Reproducir"}
            </button>
          )}
        </div>
      )}
    </figure>
  );
}
