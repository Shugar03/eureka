import { describe, expect, it } from "vitest";
import { compileExpr } from "./mathExpr";

const at = (src: string, vars: Record<string, number> = {}, known: string[] = []) => compileExpr(src, known).evaluate(vars);

describe("compileExpr", () => {
  it("evaluates numbers, constants and arithmetic with the right precedence", () => {
    expect(at("2 + 3 * 4")).toBe(14);
    expect(at("(2 + 3) * 4")).toBe(20);
    expect(at("10 / 4")).toBe(2.5);
    expect(at("1e-3 + 1")).toBeCloseTo(1.001);
    expect(at("pi")).toBeCloseTo(Math.PI);
    expect(at("tau")).toBeCloseTo(2 * Math.PI);
    expect(at("e")).toBeCloseTo(Math.E);
    expect(at("inf")).toBe(Infinity);
    expect(at("2^3^2")).toBe(512); // right associative
    expect(at("-x^2", { x: 3 })).toBe(-9); // the sign wraps the power
    expect(at("(-x)^2", { x: 3 })).toBe(9);
    expect(at("2^-3")).toBeCloseTo(0.125);
    expect(at("--3")).toBe(3);
    expect(at("- -x", { x: 5 })).toBe(5);
  });

  it("multiplies implicitly where it is unambiguous", () => {
    expect(at("2x", { x: 4 })).toBe(8);
    expect(at("2(x+1)", { x: 2 })).toBe(6);
    expect(at("2sin(x)", { x: Math.PI / 2 })).toBeCloseTo(2);
    expect(at("(x+1)(x-1)", { x: 3 })).toBe(8);
    expect(at("a*x", { a: 3, x: 5 })).toBe(15);
    expect(at("ax", { a: 3, x: 5 })).toBe(15); // glued letters split into factors
    expect(at("v0 * t", { v0: 10, t: 2 }, ["v0"])).toBe(20); // declared params stay whole
    expect(at("xsin(x)", { x: Math.PI / 2 })).toBeCloseTo(Math.PI / 2); // fn name wins at the end
  });

  it("knows the safe function set", () => {
    expect(at("sin(pi/2)")).toBeCloseTo(1);
    expect(at("cos(0)")).toBe(1);
    expect(at("sqrt(9)")).toBe(3);
    expect(at("cbrt(27)")).toBeCloseTo(3);
    expect(at("abs(-4)")).toBe(4);
    expect(at("exp(1)")).toBeCloseTo(Math.E);
    expect(at("ln(e)")).toBeCloseTo(1);
    expect(at("log(100)")).toBeCloseTo(2);
    expect(at("log2(8)")).toBeCloseTo(3);
    expect(at("floor(2.7)")).toBe(2);
    expect(at("ceil(2.1)")).toBe(3);
    expect(at("round(2.5)")).toBe(3);
    expect(at("sign(-3)")).toBe(-1);
    expect(at("min(3, 1, 2)")).toBe(1);
    expect(at("max(3, 1, 2)")).toBe(3);
    expect(at("clamp(9, 0, 5)")).toBe(5);
    expect(at("pow(2, 10)")).toBe(1024);
    expect(at("mod(7, 3)")).toBe(1);
    expect(at("mod(-1, 3)")).toBe(2);
    expect(at("step(-0.5)")).toBe(0);
    expect(at("step(0)")).toBe(1);
    expect(at("atan2(1, 1)")).toBeCloseTo(Math.PI / 4);
    expect(at("tanh(0)")).toBe(0);
  });

  it("uses declared params and reports NaN for unknown variables", () => {
    const c = compileExpr("a * sin(b * x)", ["a", "b"]);
    expect(c.evaluate({ a: 2, b: 3, x: Math.PI / 6 })).toBeCloseTo(2);
    expect(Number.isNaN(at("x + q", { x: 1 }))).toBe(true);
  });

  it("computes the derivative and the definite integral numerically", () => {
    const f = compileExpr("x^2");
    expect(f.derivative("x", { x: 3 })).toBeCloseTo(6, 4);
    expect(f.integral("x", 0, 1, {})).toBeCloseTo(1 / 3, 6);
    const g = compileExpr("a * x", ["a"]);
    expect(g.derivative("x", { x: 9, a: 4 })).toBeCloseTo(4, 4);
    expect(compileExpr("sin(x)").integral("x", 0, Math.PI, {})).toBeCloseTo(2, 5);
  });

  it("rejects invalid or hostile input without eval", () => {
    for (const bad of [
      "",
      "   ",
      "2 +",
      "(x + 1",
      "x + 1)",
      "x; alert(1)",
      "window.alert(1)",
      "eval(1)",
      "foo(x)", // unknown function
      "sin()", // no args
      "min(1)", // arity
      "2 = 2",
      "{x}",
      "x @ 1",
      `x + ${"1 + ".repeat(120)}1`,
      `${"(".repeat(40)}x${")".repeat(40)}`,
    ]) {
      expect(() => compileExpr(bad)).toThrowError(/./);
    }
    expect(() => compileExpr("a".repeat(301))).toThrowError(/larga/);
  });
});
