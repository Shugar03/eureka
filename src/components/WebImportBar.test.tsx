import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { libraryApi } from "../api";
import { WebImportBar } from "./WebImportBar";
import { install } from "../e2e/mockBackend";

beforeAll(() => install());
afterEach(() => vi.restoreAllMocks());

const result = (over: Partial<Parameters<typeof makeResult>[0]> = {}) => makeResult(over);
function makeResult({ pages = 1, warning = null }: { pages?: number; warning?: string | null }) {
  return {
    book: { id: "b1", title: "Documentación de ejemplo", file_name: "docs.html", created_at: "2026-01-01", pages: 0, sections: 4, scanned: 0, chars: 100, source_url: "https://docs.ejemplo.dev/", source_kind: "url" },
    warning,
    pages_crawled: pages,
  };
}

describe("WebImportBar", () => {
  it("imports a single page by default", async () => {
    const importUrl = vi.spyOn(libraryApi, "importUrl").mockResolvedValue(result() as never);
    const importSite = vi.spyOn(libraryApi, "importSite");
    const onImported = vi.fn();
    render(<WebImportBar onImported={onImported} />);
    await userEvent.type(screen.getByLabelText("URL a importar"), "https://docs.ejemplo.dev/guia/inicio.html");
    await userEvent.click(screen.getByRole("button", { name: "Importar" }));
    expect(importUrl).toHaveBeenCalledWith("https://docs.ejemplo.dev/guia/inicio.html", undefined, undefined);
    expect(importSite).not.toHaveBeenCalled();
    expect(onImported).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("URL a importar")).toHaveValue("");
  });

  it("hides the mode toggle and calls importUrl for YouTube links", async () => {
    const importUrl = vi.spyOn(libraryApi, "importUrl").mockResolvedValue(result() as never);
    const importSite = vi.spyOn(libraryApi, "importSite");
    render(<WebImportBar />);
    expect(screen.getByLabelText("Modo de importación")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("URL a importar"), "https://youtu.be/dQw4w9WgXcQ");
    expect(screen.queryByLabelText("Modo de importación")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Importar" }));
    expect(importUrl).toHaveBeenCalledWith("https://youtu.be/dQw4w9WgXcQ", undefined, undefined);
    expect(importSite).not.toHaveBeenCalled();
  });

  it("crawls a docs site in Documentación mode with the chosen limit", async () => {
    const importSite = vi.spyOn(libraryApi, "importSite").mockResolvedValue(result({ pages: 3 }) as never);
    render(<WebImportBar examId="e1" />);
    await userEvent.type(screen.getByLabelText("URL a importar"), "https://docs.ejemplo.dev/guia/");
    await userEvent.click(screen.getByRole("radio", { name: /Documentación/ }));
    await userEvent.selectOptions(screen.getByLabelText("Límite de páginas"), "50");
    await userEvent.click(screen.getByRole("button", { name: "Importar" }));
    expect(importSite).toHaveBeenCalledWith("https://docs.ejemplo.dev/guia/", undefined, 50, "e1");
  });

  it("can cancel an in-progress crawl", async () => {
    let resolveIt: (v: ReturnType<typeof result>) => void = () => {};
    vi.spyOn(libraryApi, "importSite").mockImplementation(() => new Promise((res) => (resolveIt = res)));
    const cancelSiteImport = vi.spyOn(libraryApi, "cancelSiteImport").mockResolvedValue();
    render(<WebImportBar />);
    await userEvent.type(screen.getByLabelText("URL a importar"), "https://docs.ejemplo.dev/guia/");
    await userEvent.click(screen.getByRole("radio", { name: /Documentación/ }));
    await userEvent.click(screen.getByRole("button", { name: "Importar" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(cancelSiteImport).toHaveBeenCalledOnce();
    resolveIt(result({ pages: 3 }));
  });

  it("shows errors without crashing", async () => {
    vi.spyOn(libraryApi, "importUrl").mockRejectedValue(new Error("Este video de YouTube no tiene subtítulos disponibles para importar."));
    render(<WebImportBar />);
    await userEvent.type(screen.getByLabelText("URL a importar"), "https://youtu.be/dQw4w9WgXcQ");
    await userEvent.click(screen.getByRole("button", { name: "Importar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no tiene subtítulos");
  });

  it("shows the SPA warning when the import reports one", async () => {
    vi.spyOn(libraryApi, "importUrl").mockResolvedValue(result({ warning: "Esta página carga su contenido con JavaScript (SPA); el texto extraído puede estar incompleto." }) as never);
    render(<WebImportBar />);
    await userEvent.type(screen.getByLabelText("URL a importar"), "https://spa.ejemplo.dev/");
    await userEvent.click(screen.getByRole("button", { name: "Importar" }));
    expect(await screen.findByRole("note")).toHaveTextContent("SPA");
  });
});
