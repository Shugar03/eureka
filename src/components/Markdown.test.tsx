import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Markdown } from "./Markdown";

describe("Markdown", () => {
  it("renders inline and display math with KaTeX", () => {
    const { container } = render(<Markdown text={"La pendiente $m=2$ y\n\n$$\n\\frac{1}{n}\n$$"} />);
    expect(container.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector(".katex-display")).not.toBeNull();
  });

  it("renders GFM tables and emphasis", () => {
    const { container } = render(<Markdown text={"**fuerte**\n\n| a | b |\n|---|---|\n| 1 | 2 |"} />);
    expect(container.querySelector("strong")?.textContent).toBe("fuerte");
    expect(container.querySelectorAll("td")).toHaveLength(2);
  });
});

describe("eureka fences", () => {
  it("renders an eureka-plot fence as a live PlotView", () => {
    const { container } = render(
      <Markdown text={"Mirá esto:\n\n```eureka-plot\n{\"title\":\"Parábola\",\"series\":[{\"expr\":\"x^2\"}]}\n```"} />,
    );
    expect(container.querySelector('[data-testid="plot"]')).not.toBeNull();
    expect(container.querySelector("pre")).toBeNull();
  });

  it("renders an eureka-map fence as a ConceptMapView", () => {
    const { container } = render(
      <Markdown text={'```eureka-map\n{"title":"Mapa","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"edges":[{"from":"a","to":"b"}]}\n```'} />,
    );
    expect(container.querySelector('[data-testid="concept-map"]')).not.toBeNull();
  });

  it("falls back to a code block for incomplete or invalid JSON", () => {
    const { container } = render(<Markdown text={'```eureka-plot\n{"title": "x", "series"\n```'} />);
    expect(container.querySelector('[data-testid="plot"]')).toBeNull();
    expect(container.querySelector("pre code")?.textContent).toContain('"title"');
    const bad = render(<Markdown text={'```eureka-map\n{"title":"x","nodes":[{"id":"a","label":"A"}]}\n```'} />);
    expect(bad.container.querySelector('[data-testid="concept-map"]')).toBeNull();
  });
});
