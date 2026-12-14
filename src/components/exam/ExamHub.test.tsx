import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, libraryApi } from "../../api";
import type { BookSummary, Exam, SubjectHub } from "../../types";
import { ExamView } from "./ExamView";
import { install } from "../../e2e/mockBackend";

beforeAll(() => install());
afterEach(() => vi.restoreAllMocks());

const exam: Exam = {
  id: "e1",
  name: "Análisis I",
  created_at: "2026-01-01T00:00:00",
  updated_at: "2026-01-02T00:00:00",
  kind: "subject",
  lang: null,
  schedule: [],
  goal: { exam_date: "2099-06-01", passing_pct: null, hours_per_week: null },
  domains: [{ id: "d1", name: "Límites", weight: 100, topics: [{ id: "t1", title: "Límites", objectives: ["definición"], session_id: null, exercises_passed: 0 }] }],
  mocks: [],
  review: [],
  cheat_sheet: null,
};

const book: BookSummary = {
  id: "b1",
  title: "Cálculo de Stewart",
  file_name: "stewart.pdf",
  created_at: "2026-01-01T00:00:00",
  pages: 40,
  sections: 12,
  scanned: 0,
  chars: 9000,
  exam_ids: ["e1"],
  source_kind: "file",
};

const otherBook: BookSummary = { ...book, id: "b2", title: "Álgebra de Baldor", file_name: "baldor.pdf", exam_ids: [] };

const hub: SubjectHub = {
  exam,
  course: null,
  upcoming_dates: [
    { id: "f1", term_id: "t", course_id: "c1", kind: "parcial", title: "Primer parcial", date: "2099-03-15", time: "09:00", notes: "", done: false, grade: null },
  ],
  books: [book],
  classes: [{ id: "cl1", title: "Clase 3: límites", course_id: "c1", day: "2026-02-10", seconds: 3600, parts: 1, has_notes: true }],
  decks: [{ id: "k1", name: "Análisis I", source: { kind: "exam", id: "e1" }, updated_at: "2026-01-02", total: 20, new: 5, due: 7 }],
  weak_topics: ["Límites"],
  next_action: { kind: "cards", label: "Repasar 7 tarjetas pendientes", detail: "Análisis I", target_id: "k1" },
};

const view = (p: Partial<Parameters<typeof ExamView>[0]> = {}) => (
  <ExamView id="e1" onBack={vi.fn()} onOpenSession={vi.fn()} onChanged={vi.fn()} onOpenDeck={vi.fn()} onOpenCode={vi.fn()} {...p} />
);

function stub(hubData: SubjectHub | null = hub) {
  vi.spyOn(api, "getExam").mockResolvedValue(exam);
  vi.spyOn(api, "listSessions").mockResolvedValue([]);
  const hubSpy = vi.spyOn(api, "getSubjectHub");
  if (hubData) hubSpy.mockResolvedValue(hubData);
  else hubSpy.mockRejectedValue(new Error("unknown command"));
}

describe("ExamView · hub de materia", () => {
  it("renders the 4 tabs and Resumen with next action + dates", async () => {
    stub();
    render(view());
    await screen.findByTestId("readiness");
    const tabs = screen.getByRole("tablist", { name: "Secciones de la materia" });
    for (const name of ["Resumen", "Temario y clases", "Fuentes (1)", "Simulacros y repaso"]) {
      expect(within(tabs).getByRole("tab", { name })).toBeInTheDocument();
    }
    expect(screen.getByText("Repasar 7 tarjetas pendientes")).toBeInTheDocument();
    expect(screen.getByText("Primer parcial")).toBeInTheDocument();
    expect(screen.getByText(/^A reforzar:/)).toHaveTextContent("Límites");
  });

  it("next_action CTA opens the due deck", async () => {
    stub();
    const onOpenDeck = vi.fn();
    render(view({ onOpenDeck }));
    await screen.findByText("Repasar 7 tarjetas pendientes");
    await userEvent.click(screen.getByRole("button", { name: "Empezar" }));
    expect(onOpenDeck).toHaveBeenCalledWith("k1");
  });

  it("Fuentes lists linked books, links and unlinks via libraryApi", async () => {
    stub();
    const link = vi.spyOn(libraryApi, "linkExam").mockResolvedValue({ ...otherBook, exam_ids: ["e1"] });
    vi.spyOn(libraryApi, "list").mockResolvedValue([book, otherBook]);
    render(view());
    await userEvent.click(await screen.findByRole("tab", { name: /Fuentes/ }));

    expect(screen.getByText("Cálculo de Stewart")).toBeInTheDocument();
    expect(screen.getByText("PDF")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Vincular libro de la biblioteca" }));
    await screen.findByLabelText("Libros de la biblioteca");
    expect(screen.queryByText("Cálculo de Stewart", { selector: ".hub-picker strong" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Vincular" }));
    expect(link).toHaveBeenCalledWith("b2", "e1", true);

    await userEvent.click(screen.getByRole("button", { name: "Desvincular" }));
    expect(link).toHaveBeenCalledWith("b1", "e1", false);
  });

  it("Simulacros shows the linked deck due count and opens it", async () => {
    stub();
    const onOpenDeck = vi.fn();
    render(view({ onOpenDeck }));
    await userEvent.click(await screen.findByRole("tab", { name: "Simulacros y repaso" }));
    expect(await screen.findByText(/7 para hoy/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Repasar tarjetas" }));
    expect(onOpenDeck).toHaveBeenCalledWith("k1");
  });

  it("falls back cleanly when getSubjectHub is unavailable", async () => {
    stub(null);
    render(view());
    await screen.findByTestId("readiness");
    expect(screen.queryByText("Empezar")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Temario y clases" }));
    expect(await screen.findByText("Ruta de estudio")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /^Fuentes$/ }));
    expect(await screen.findByText(/Todavía no hay fuentes vinculadas/)).toBeInTheDocument();
  });
});
