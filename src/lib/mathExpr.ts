// Safe math expressions for the visual engine: a recursive-descent parser to
// an AST plus a compiled closure. No eval, no new Function, ever.

export interface CompiledExpr {
  evaluate(vars: Record<string, number>): number;
  derivative(varName: string, vars: Record<string, number>, h?: number): number;
  integral(varName: string, from: number, to: number, vars: Record<string, number>, steps?: number): number;
}

const MAX_LEN = 300;
const MAX_DEPTH = 32;

type Vars = Record<string, number>;

type Node =
  | { k: "num"; v: number }
  | { k: "var"; name: string }
  | { k: "neg"; a: Node }
  | { k: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node }
  | { k: "fn"; name: string; args: Node[] };

type Fn = (...args: number[]) => number;

const CONSTS: Vars = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  inf: Infinity,
};

const FUNCS: Record<string, { fn: Fn; arity: number | [number, number] }> = {
  sin: { fn: Math.sin, arity: 1 },
  cos: { fn: Math.cos, arity: 1 },
  tan: { fn: Math.tan, arity: 1 },
  asin: { fn: Math.asin, arity: 1 },
  acos: { fn: Math.acos, arity: 1 },
  atan: { fn: Math.atan, arity: 1 },
  atan2: { fn: Math.atan2, arity: 2 },
  sinh: { fn: Math.sinh, arity: 1 },
  cosh: { fn: Math.cosh, arity: 1 },
  tanh: { fn: Math.tanh, arity: 1 },
  sqrt: { fn: Math.sqrt, arity: 1 },
  cbrt: { fn: Math.cbrt, arity: 1 },
  abs: { fn: Math.abs, arity: 1 },
  exp: { fn: Math.exp, arity: 1 },
  ln: { fn: Math.log, arity: 1 },
  log: { fn: Math.log10, arity: 1 },
  log2: { fn: Math.log2, arity: 1 },
  floor: { fn: Math.floor, arity: 1 },
  ceil: { fn: Math.ceil, arity: 1 },
  round: { fn: Math.round, arity: 1 },
  sign: { fn: Math.sign, arity: 1 },
  min: { fn: Math.min, arity: [2, 8] },
  max: { fn: Math.max, arity: [2, 8] },
  clamp: { fn: (x, lo, hi) => Math.min(hi, Math.max(lo, x)), arity: 3 },
  pow: { fn: Math.pow, arity: 2 },
  mod: { fn: (a, b) => ((a % b) + b) % b, arity: 2 },
  step: { fn: (x) => (x >= 0 ? 1 : 0), arity: 1 },
};

const FUNC_NAMES = Object.keys(FUNCS).sort((a, b) => b.length - a.length);

type Tok =
  | { t: "num"; v: number }
  | { t: "id"; name: string }
  | { t: "op"; op: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(src.slice(i));
      if (!m) throw new Error(`número mal formado cerca de «${src.slice(i, i + 8)}»`);
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: "id", name: m[0] });
      i += m[0].length;
      continue;
    }
    if ("+-*/^(),".includes(c)) {
      out.push({ t: "op", op: c });
      i++;
      continue;
    }
    throw new Error(`carácter no válido «${c}»`);
  }
  return out;
}

/** Splits an unknown identifier into implicit factors ("ax" → a·x, "xsin" before "(" → x·sin).
 *  Whole names win: params, constants and functions are matched first, longest first. */
function splitIdent(name: string, followedByParen: boolean, known: string[]): Tok[] {
  if (name in CONSTS || name in FUNCS || known.includes(name)) return [{ t: "id", name }];
  const names = [...known.filter((n) => n.length > 1), ...Object.keys(CONSTS)].sort((a, b) => b.length - a.length);
  const out: Tok[] = [];
  let i = 0;
  while (i < name.length) {
    const rest = name.slice(i);
    if (followedByParen && i > 0) {
      const fn = FUNC_NAMES.find((f) => rest === f);
      if (fn) {
        out.push({ t: "id", name: fn });
        return out;
      }
    }
    const whole = names.find((n) => rest.startsWith(n));
    if (whole) {
      out.push({ t: "id", name: whole });
      i += whole.length;
      continue;
    }
    const c = name[i];
    if (/[a-zA-Z_]/.test(c)) {
      out.push({ t: "id", name: c });
      i++;
    } else {
      // Trailing digits: "x2" is x · 2.
      const m = /^[0-9]+/.exec(name.slice(i))!;
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
    }
  }
  return out;
}

class Parser {
  private toks: Tok[] = [];
  private pos = 0;
  private depth = 0;

  constructor(src: string, known: string[]) {
    const raw = tokenize(src);
    // Implicit multiplication between letters lives inside identifiers the
    // lexer glued together ("ax", "xsin"): split them before parsing.
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i];
      const next = raw[i + 1];
      if (t.t === "id") this.toks.push(...splitIdent(t.name, next !== undefined && next.t === "op" && next.op === "(", known));
      else this.toks.push(t);
    }
  }

  private peek(): Tok | undefined {
    return this.toks[this.pos];
  }

  private next(): Tok | undefined {
    return this.toks[this.pos++];
  }

  parse(): Node {
    const n = this.additive();
    const t = this.toks[this.pos];
    if (t !== undefined) throw new Error(`sobra «${t.t === "op" ? t.op : "token"}» al final`);
    return n;
  }

  private additive(): Node {
    let a = this.multiplicative();
    for (;;) {
      const t = this.peek();
      if (t?.t === "op" && (t.op === "+" || t.op === "-")) {
        this.next();
        a = { k: "bin", op: t.op as "+" | "-", a, b: this.multiplicative() };
      } else return a;
    }
  }

  private startsPrimary(t: Tok | undefined): boolean {
    return !!t && (t.t === "num" || t.t === "id" || (t.t === "op" && t.op === "("));
  }

  private multiplicative(): Node {
    let a = this.unary();
    for (;;) {
      const t = this.peek();
      if (t?.t === "op" && (t.op === "*" || t.op === "/")) {
        this.next();
        a = { k: "bin", op: t.op as "*" | "/", a, b: this.unary() };
      } else if (this.startsPrimary(t)) {
        // Implicit multiplication: 2x, 2(x+1), (x+1)(x-1).
        a = { k: "bin", op: "*", a, b: this.unary() };
      } else return a;
    }
  }

  // -x^2 = -(x^2): the sign wraps the whole power.
  private unary(): Node {
    const t = this.peek();
    if (t?.t === "op" && t.op === "-") {
      this.next();
      return { k: "neg", a: this.unary() };
    }
    if (t?.t === "op" && t.op === "+") {
      this.next();
      return this.unary();
    }
    return this.power();
  }

  // ^ is right-associative and its exponent may be signed (2^-3).
  private power(): Node {
    const base = this.primary();
    const t = this.peek();
    if (t?.t === "op" && t.op === "^") {
      this.next();
      return { k: "bin", op: "^", a: base, b: this.unary() };
    }
    return base;
  }

  private primary(): Node {
    const t = this.next();
    if (!t) throw new Error("expresión incompleta");
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "id") {
      const next = this.peek();
      if (next?.t === "op" && next.op === "(") {
        const f = FUNCS[t.name];
        if (!f) throw new Error(`función desconocida «${t.name}»`);
        this.next();
        const args: Node[] = [];
        const close = this.peek();
        if (close?.t === "op" && close.op === ")") throw new Error(`«${t.name}» sin argumentos`);
        for (;;) {
          args.push(this.additive());
          const c = this.next();
          if (c?.t === "op" && c.op === ")") break;
          if (c?.t === "op" && c.op === ",") continue;
          throw new Error(`falta «)» en «${t.name}»`);
        }
        const need = f.arity;
        const bad = Array.isArray(need) ? args.length < need[0] || args.length > need[1] : args.length !== need;
        if (bad) throw new Error(`«${t.name}» espera ${Array.isArray(need) ? `${need[0]}..${need[1]}` : need} argumentos, recibió ${args.length}`);
        return { k: "fn", name: t.name, args };
      }
      if (t.name in CONSTS) return { k: "num", v: CONSTS[t.name] };
      return { k: "var", name: t.name };
    }
    if (t.t === "op" && t.op === "(") {
      if (++this.depth > MAX_DEPTH) throw new Error("expresión demasiado anidada");
      const n = this.additive();
      this.depth--;
      const c = this.next();
      if (c?.t !== "op" || c.op !== ")") throw new Error("falta «)»");
      return n;
    }
    throw new Error(`no se esperaba «${t.t === "op" ? t.op : "fin"}»`);
  }
}

function ev(n: Node, vars: Vars): number {
  switch (n.k) {
    case "num":
      return n.v;
    case "var":
      return vars[n.name] ?? NaN;
    case "neg":
      return -ev(n.a, vars);
    case "bin": {
      const a = ev(n.a, vars);
      const b = ev(n.b, vars);
      switch (n.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        case "^":
          return Math.pow(a, b);
      }
    }
    case "fn":
      return FUNCS[n.name].fn(...n.args.map((a) => ev(a, vars)));
  }
}

/**
 * Parses `raw` into an evaluatable expression. `known` names variables that
 * exist besides x/t/theta (the plot's params), so «v0» stays one name while
 * «ax» becomes a·x. Throws Error with a readable message on bad syntax.
 */
export function compileExpr(raw: string, known: string[] = []): CompiledExpr {
  const src = (raw ?? "").trim();
  if (!src) throw new Error("expresión vacía");
  if (src.length > MAX_LEN) throw new Error(`expresión demasiado larga (>${MAX_LEN} caracteres)`);
  const ast = new Parser(src, known).parse();
  const evaluate = (vars: Vars) => ev(ast, vars);
  return {
    evaluate,
    derivative(varName, vars, h) {
      const x = vars[varName] ?? 0;
      const step = h ?? Math.max(1e-5, Math.abs(x) * 1e-5);
      const up = evaluate({ ...vars, [varName]: x + step });
      const down = evaluate({ ...vars, [varName]: x - step });
      return (up - down) / (2 * step);
    },
    integral(varName, from, to, vars, steps = 200) {
      const n = Math.max(2, Math.min(10_000, Math.floor(steps / 2) * 2));
      const h = (to - from) / n;
      let sum = 0;
      for (let i = 0; i <= n; i++) {
        const w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
        sum += w * evaluate({ ...vars, [varName]: from + i * h });
      }
      return (sum * h) / 3;
    },
  };
}
