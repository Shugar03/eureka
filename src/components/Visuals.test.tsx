import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DEMO_CSP, DemoFrame, DemoPane, withCsp } from "./DemoFrame";
import { ResearchCard } from "./ResearchCard";
import { Diagram } from "./Diagram";
import { buildTranscript } from "../lib/transcript";
import { PlotView, mathHtml } from "./visuals/PlotView";
import { ConceptMapView } from "./visuals/ConceptMapView";
import type { Session } from "../types";

describe("DemoFrame in the chat", () => {
  it("offers to open the demo in the panel, and shows a note instead of a second copy while it is open", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(<DemoFrame title="Demo" html="<p>hola</p>" onOpen={onOpen} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Abrir en el panel" }));
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(<DemoFrame title="Demo" html="<p>hola</p>" opened onOpen={onOpen} onClose={onClose} />);
    expect(screen.queryByTitle("Demo")).not.toBeInTheDocument();
    expect(screen.getByText(/abierta en el panel/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cerrar panel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("DemoPane", () => {
  const setup = () => {
    localStorage.removeItem("la.demoFit");
    const props = { title: "Demo", html: "<p>hola</p>", width: 520, onWidth: vi.fn(), onClose: vi.fn() };
    render(<DemoPane {...props} />);
    return props;
  };

  it("keeps the sandbox and the CSP, and adds only the size report", () => {
    setup();
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    const doc = frame.getAttribute("srcdoc") ?? "";
    expect(doc.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(doc).toContain("demo-size");
    for (const net of ["fetch", "XMLHttpRequest", "WebSocket", "sendBeacon"]) expect(doc).not.toContain(net);
  });

  it("maximizes over the window and Escape restores it", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    setup();
    const frame = document.querySelector("iframe")!;
    await userEvent.click(screen.getByRole("button", { name: "Maximizar" }));
    expect(screen.getByTestId("demo-pane")).toHaveClass("is-max");
    expect(document.querySelector("iframe")!).toBe(frame);
    await userEvent.keyboard("{Escape}");
    expect(screen.getByTestId("demo-pane")).not.toHaveClass("is-max");
  });

  it("remembers the Ajustar choice, shows the demo at real size without it, and closes", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const p = setup();
    const fit = screen.getByRole("button", { name: "Ajustar" });
    expect(fit).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(fit);
    expect(fit).toHaveAttribute("aria-pressed", "false");
    expect(localStorage.getItem("la.demoFit")).toBe("0");
    expect(document.querySelector("iframe")!).toHaveClass("is-real");
    expect(document.querySelector("iframe")!.getAttribute("srcdoc")).not.toContain("demo-size");
    await userEvent.click(screen.getByRole("button", { name: "Cerrar panel" }));
    expect(p.onClose).toHaveBeenCalledOnce();
  });

  it("the width handle answers the keyboard", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const p = setup();
    screen.getByRole("separator", { name: "Cambiar el ancho del panel" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(p.onWidth).toHaveBeenCalledWith(544);
  });
});

describe("DemoFrame invert (AC-175)", () => {
  it("inverts the frame's colors, keeps the sandbox and remembers the choice", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    localStorage.removeItem("la.demoInvert");
    const { unmount } = render(<DemoFrame title="Demo" html="<p>hola</p>" />);
    const button = screen.getByRole("button", { name: "Invertir colores" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(button);
    expect(screen.getByTitle("Demo")).toHaveClass("is-inverted");
    expect(screen.getByTitle("Demo").getAttribute("sandbox")).toBe("allow-scripts");
    expect(localStorage.getItem("la.demoInvert")).toBe("1");
    unmount();
    render(<DemoFrame title="Otra" html="<p>x</p>" />);
    expect(screen.getByTitle("Otra")).toHaveClass("is-inverted");
    await userEvent.click(screen.getByRole("button", { name: "Invertir colores" }));
    expect(screen.getByTitle("Otra")).not.toHaveClass("is-inverted");
    expect(localStorage.getItem("la.demoInvert")).toBe("0");
  });
});

describe("DemoFrame (NF-14)", () => {
  it("injects the CSP before anything else", () => {
    expect(withCsp("<p>x</p>").startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
    const withHead = withCsp('<html><head><script src="https://evil.test/x.js"></script></head></html>');
    expect(withHead.indexOf("Content-Security-Policy")).toBeLessThan(withHead.indexOf("<script"));
    expect(DEMO_CSP).toContain("default-src 'none'");
    expect(DEMO_CSP).not.toMatch(/connect-src|https?:/);
  });

  it("runs in a sandbox with scripts only (no same-origin, no top navigation)", () => {
    render(<DemoFrame title="Demo" html="<p>hola</p>" />);
    const frame = screen.getByTitle("Demo");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("srcdoc")).toContain("Content-Security-Policy");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
});

describe("ResearchCard", () => {
  it("shows the summary and sources opening outside the app", () => {
    render(
      <ResearchCard
        question="¿para qué sirve?"
        result={{ kind: "research", question: "q", summary: "Sirve [1].", sources: [{ title: "Física", url: "https://fisica.example/v" }], error: null }}
      />,
    );
    const link = screen.getByRole("link", { name: "Física" });
    expect(link).toHaveAttribute("href", "https://fisica.example/v");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText("fisica.example")).toBeInTheDocument();
  });

  it("explains why research did not run, and shows progress before the result", () => {
    const { rerender } = render(<ResearchCard question="q" result={null} />);
    expect(screen.getByText("Buscando…")).toBeInTheDocument();
    rerender(<ResearchCard question="q" result={{ kind: "research", question: "q", summary: "", sources: [], error: "búsqueda web no configurada" }} />);
    expect(screen.getByTestId("research-error")).toHaveTextContent("búsqueda web no configurada");
  });
});

describe("Diagram", () => {
  it("falls back to the source code when Mermaid cannot render", async () => {
    render(<Diagram title="Roto" code={"esto no es mermaid ((("} />);
    expect(await screen.findByText(/No se pudo dibujar/, {}, { timeout: 55_000 })).toBeInTheDocument();
    expect(screen.getByText("esto no es mermaid (((")).toBeInTheDocument();
  }, 60_000); // Mermaid is a big dynamic import: slow under Stryker's instrumentation and when the whole suite runs at once
});

describe("transcript visual and research items", () => {
  const call = (id: string, name: string, args: unknown) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
  const session = (messages: Session["messages"]): Session => ({
    id: "s",
    title: "t",
    goal: "g",
    phase: "teach",
    created_at: "",
    updated_at: "",
    findings: [],
    plan: [],
    pending_question: null,
    messages,
  });

  it("maps show_diagram, show_demo and research (with its result) to items", () => {
    const items = buildTranscript(
      session([
        {
          role: "assistant",
          tool_calls: [
            call("d", "show_diagram", { title: "D", mermaid: "graph TD; A-->B" }),
            call("m", "show_demo", { title: "M", html: "<p/>" }),
            call("r", "research", { question: "¿q?" }),
            call("x", "show_demo", { html: "<p/>" }),
          ],
        },
        { role: "tool", tool_call_id: "r", content: "Investigación", meta: { kind: "research", question: "¿q?", summary: "s", sources: [], error: null } },
      ]),
    );
    expect(items.map((i) => i.kind)).toEqual(["diagram", "demo", "research"]);
    const r = items[2];
    expect(r.kind === "research" && r.result?.summary).toBe("s");
  });
});

describe("withCsp + Eureka Visual Kit", () => {
  it("injects theme variables and the Eureka SDK after the CSP meta", () => {
    const doc = withCsp("<p>x</p>");
    expect(doc.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("data-eureka-kit"));
    expect(doc).toContain("--viz-a");
    expect(doc).toContain("window.Eureka");
    expect(doc).toContain("Eureka.fitCanvas");
    expect(doc).toContain("demo-error");
    expect(doc).toContain("demo-pause");
    // Still no network primitives anywhere.
    for (const net of ["fetch", "XMLHttpRequest", "WebSocket", "sendBeacon"]) expect(doc).not.toContain(net);
  });
});

describe("PlotView", () => {
  const spec = {
    title: "Onda",
    x_range: [-6, 6] as [number, number],
    y_range: [-4, 4] as [number, number],
    params: [{ name: "a", label: "a", min: 0, max: 4, value: 2 }],
    series: [{ expr: "a * sin(x)", label: "a\sin x", area: { from: 0, to: "a" }, tangent_at: 1 }],
    readouts: [{ label: "Amplitud", expr: "a" }],
  };

  it("renders the card with slider, legend, readout and controls without crashing in jsdom", () => {
    render(<PlotView spec={spec} />);
    expect(screen.getByTestId("plot")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "a" })).toBeInTheDocument();
    expect(screen.getByText("Amplitud")).toBeInTheDocument();
    expect(screen.getByText("Restablecer vista")).toBeInTheDocument();
  });

  it("survives a broken series and offers the panel", () => {
    const onOpen = vi.fn();
    render(<PlotView spec={{ ...spec, series: [{ expr: "x +" }] } as never} onOpen={onOpen} />);
    expect(screen.getByTestId("plot")).toBeInTheDocument();
    expect(screen.getByText(/Serie 1:/)).toBeInTheDocument();
  });

  it("shows the opened placeholder instead of a second canvas", () => {
    render(<PlotView spec={spec} opened onClose={vi.fn()} />);
    expect(screen.getByText(/abierto en el panel/)).toBeInTheDocument();
    expect(document.querySelector("canvas")).toBeNull();
  });
});

describe("mathHtml", () => {
  it("keeps plain text around $...$ segments and renders only the math with KaTeX", () => {
    const html = mathHtml("Derivada $f'(x)$");
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.body.textContent).toContain("Derivada");
    expect(doc.querySelector(".katex")).not.toBeNull();
    const outside = [...doc.body.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("");
    expect(outside).toContain("Derivada ");
  });

  it("escapes HTML in the plain parts", () => {
    expect(mathHtml("<b>$x$</b>")).toContain("&lt;b&gt;");
  });
});

describe("ConceptMapView", () => {
  const spec = {
    title: "Derivada",
    nodes: [
      { id: "lim", label: "Límite", group: "core" as const },
      { id: "der", label: "Derivada", summary: "La pendiente local.", group: "law" as const },
    ],
    edges: [{ from: "lim", to: "der", label: "define" }],
  };

  it("lays out nodes and edges, and inspects a node on click", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const onAsk = vi.fn();
    render(<ConceptMapView spec={spec} onAskConcept={onAsk} />);
    expect(screen.getByTestId("concept-map")).toBeInTheDocument();
    const node = screen.getByRole("button", { name: "Derivada" });
    await userEvent.click(node);
    expect(screen.getByTestId("cmap-inspector")).toHaveTextContent("La pendiente local.");
    expect(screen.getByTestId("cmap-inspector")).toHaveTextContent("Depende de: Límite");
    await userEvent.click(screen.getByRole("button", { name: "Preguntar por este concepto" }));
    expect(onAsk).toHaveBeenCalledWith("Derivada");
    await userEvent.keyboard("{Escape}");
  });

  it("selects a node with the keyboard", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    render(<ConceptMapView spec={spec} />);
    screen.getByRole("button", { name: "Límite" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("cmap-inspector")).toHaveTextContent("Conecta con: Derivada");
  });
});

describe("transcript show_plot / show_concept_map", () => {
  const call = (id: string, name: string, args: unknown) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
  const session = (messages: Session["messages"]): Session => ({
    id: "s", title: "t", goal: "g", phase: "teach", created_at: "", updated_at: "", findings: [], plan: [], pending_question: null, messages,
  });

  it("maps valid specs to items and skips failed or invalid ones", () => {
    const items = buildTranscript(
      session([
        {
          role: "assistant",
          tool_calls: [
            call("p", "show_plot", { title: "P", series: [{ expr: "x^2" }] }),
            call("m", "show_concept_map", { title: "M", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [] }),
            call("bad", "show_plot", { title: "X", series: [{ expr: "x" }] }),
            call("junk", "show_concept_map", { nodes: [] }),
          ],
        },
        { role: "tool", tool_call_id: "bad", content: "error: el gráfico necesita un título" },
      ]),
    );
    expect(items.map((i) => i.kind)).toEqual(["plot", "conceptMap"]);
    expect(items[0].kind === "plot" && items[0].spec.title).toBe("P");
    expect(items[1].kind === "conceptMap" && items[1].spec.nodes).toHaveLength(2);
  });
});
