import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
