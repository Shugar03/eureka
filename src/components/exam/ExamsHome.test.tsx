import { expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../../api";
import { ExamsHome } from "./ExamsHome";

it("selects exactly one exam mode, with its corresponding title and help", async () => {
  const list = vi.spyOn(api, "listExams").mockResolvedValue([]);
  try {
    render(<ExamsHome onOpen={() => {}} />);
    const group = within(screen.getByRole("radiogroup", { name: "Qué vas a preparar" }));
    expect(group.getByRole("radio", { checked: true })).toHaveTextContent("Examen o certificación");
    await userEvent.click(group.getByRole("radio", { name: "Lenguaje de programación" }));
    expect(group.getByRole("radio", { checked: true })).toHaveTextContent("Lenguaje de programación");
    expect(screen.getByRole("heading", { name: "Aprender un lenguaje de programación" })).toBeVisible();
    expect(screen.getByText(/Una ruta por módulos/)).toBeVisible();
    expect(screen.getByText("guía oficial")).not.toBeVisible();
    await userEvent.click(group.getByRole("radio", { name: "Materia" }));
    expect(group.getByRole("radio", { checked: true })).toHaveTextContent("Materia");
    expect(screen.getByRole("heading", { name: "Cursar una materia" })).toBeVisible();
    expect(screen.getByText("programa")).toBeVisible();
  } finally {
    list.mockRestore();
  }
});
