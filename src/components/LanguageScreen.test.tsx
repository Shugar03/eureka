import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LanguageScreen } from "./LanguageScreen";

it("marks the actual language of the Speaking prompt, not the practice language", async () => {
  render(<LanguageScreen />);
  await userEvent.click(screen.getByRole("radio", { name: "Speaking" }));
  const prompt = screen.getByTestId("speaking-task");
  expect(prompt).toHaveTextContent("Some people think");
  expect(prompt).toHaveAttribute("lang", "en");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Idioma" }), "francés");
  await userEvent.click(screen.getByRole("button", { name: "Otra consigna" }));
  expect(prompt).toHaveTextContent("Describe a time");
  expect(prompt).toHaveAttribute("lang", "en");
});
