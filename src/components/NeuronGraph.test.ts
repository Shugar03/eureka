import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { NeuronGraph, wrap } from "./NeuronGraph";

vi.mock("./a11y/AccessibilityContext", () => ({ useAccessibility: () => ({ a: { reduce_motion: true } }) }));

describe("neuron labels (AC-176)", () => {
  it("keep the whole idea, in lines of about 30 characters", () => {
    const text = "La aceleración es el cambio de velocidad en el tiempo";
    const lines = wrap(text);
    expect(lines.join(" ")).toBe(text);
    expect(lines.every((l) => l.length <= 30)).toBe(true);
    expect(wrap("corta")).toEqual(["corta"]);
    expect(wrap("  dos   palabras ")).toEqual(["dos palabras"]);
  });
});

it("settles the graph without animation when movement is reduced in Eureka", async () => {
  const graph = { nodes: [{ id: "a", text: "a", sources: [] }, { id: "b", text: "b", sources: [] }], chains: [], edges: [{ from: "a", to: "b" }] };
  render(createElement(NeuronGraph, { graph, selected: null, onSelect: () => {}, cross: new Set<string>() }));
  const nodes = screen.getAllByTestId("graph-node");
  const positions = () => nodes.map((n) => n.getAttribute("transform"));
  const settled = positions();
  expect(settled[0]).not.toBe(settled[1]);
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(positions()).toEqual(settled);
});

it("refits the settled graph when measured unless the user has zoomed", () => {
  let resize!: (width: number, height: number) => void;
  vi.stubGlobal("ResizeObserver", class extends ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      resize = (width, height) => callback([{ contentRect: new DOMRect(0, 0, width, height) }] as ResizeObserverEntry[], this);
    }
  });
  try {
    const graph = { nodes: [{ id: "a", text: "a", sources: [] }, { id: "b", text: "b", sources: [] }], chains: [], edges: [{ from: "a", to: "b" }] };
    render(createElement(NeuronGraph, { graph, selected: null, onSelect: () => {}, cross: new Set<string>() }));
    const nodes = screen.getAllByTestId("graph-node");
    const layer = nodes[0].parentElement!;
    const transform = (element: Element) => element.getAttribute("transform")!.match(/-?[\d.]+/g)!.map(Number);
    const positions = nodes.map(transform);
    const initialScale = transform(layer)[2];

    act(() => resize(150, 150));
    const [x, y, scale] = transform(layer);
    expect(scale).toBeLessThan(initialScale);
    expect(nodes.map(transform)).toEqual(positions);
    for (const [nx, ny] of positions) {
      expect(x + nx * scale).toBeGreaterThan(0);
      expect(x + nx * scale).toBeLessThan(150);
      expect(y + ny * scale).toBeGreaterThan(0);
      expect(y + ny * scale).toBeLessThan(150);
    }

    fireEvent.wheel(layer, { deltaY: -300, clientX: 0, clientY: 0 });
    const userScale = transform(layer)[2];
    expect(userScale).toBeGreaterThan(scale);
    act(() => resize(300, 300));
    expect(transform(layer)[2]).toBe(userScale);
  } finally {
    vi.unstubAllGlobals();
  }
});
