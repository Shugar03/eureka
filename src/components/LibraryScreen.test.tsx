import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { libraryApi } from "../api";
import { LibraryScreen } from "./LibraryScreen";

it("labels results and empty results with the submitted query, not the draft", async () => {
  const list = vi.spyOn(libraryApi, "list").mockResolvedValue([]);
  const search = vi.spyOn(libraryApi, "search")
    .mockResolvedValueOnce([{ book_id: "one", section_id: 1, book_title: "Análisis", section: "Derivadas", page: null, snippet: "La pendiente de la tangente", text: "La pendiente de la tangente", score: 1 }])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error("No se pudo buscar"));
  try {
    render(<LibraryScreen onOpenSession={() => {}} />);
    const input = screen.getByRole("textbox", { name: "Buscar en la biblioteca" });
    await userEvent.type(input, "derivadas{Enter}");
    expect(await screen.findByRole("heading", { name: "Resultados para «derivadas»" })).toBeVisible();
    await userEvent.clear(input);
    await userEvent.type(input, "zzzzq");
    expect(screen.getByRole("heading", { name: "Resultados para «derivadas»" })).toBeVisible();
    expect(screen.getByText("La pendiente de la tangente")).toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Nada sobre «zzzzq» en la biblioteca" })).toBeVisible();
    await userEvent.clear(input);
    await userEvent.type(input, "error{Enter}");
    expect(await screen.findByText(/No se pudo buscar/)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Nada sobre «zzzzq» en la biblioteca" })).toBeVisible();
  } finally {
    list.mockRestore();
    search.mockRestore();
  }
});
