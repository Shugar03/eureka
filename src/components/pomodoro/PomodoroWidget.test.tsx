import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PomodoroProvider } from "./PomodoroContext";
import { PomodoroWidget } from "./PomodoroWidget";

const setup = () =>
  render(
    <PomodoroProvider>
      <PomodoroWidget />
    </PomodoroProvider>,
  );

const LABELS = ["Tormenta", "Fogata", "Cascada", "Cafetería", "Olas", "Noche", "Tren", "Ruido blanco", "Ruido marrón"];
const toggle = () => screen.getByRole("button", { name: /^Ambiente/ });
const chip = (name: string) => screen.queryByRole("button", { name });
const vol = () => screen.queryByRole("slider", { name: "Volumen del sonido ambiente" });
const openCatalog = async () => {
  const { default: userEvent } = await import("@testing-library/user-event");
  await userEvent.click(toggle());
};

describe("PomodoroWidget ambient sounds", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the catalog collapsed by default", () => {
    setup();
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    for (const label of LABELS) expect(chip(label)).toBeNull();
    expect(vol()).toBeNull();
  });

  it("opens the catalog with all nine sounds, none active at first", async () => {
    setup();
    await openCatalog();
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    for (const label of LABELS) {
      expect(chip(label)).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("selects one sound, switches to another, and toggles off; the slider follows", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    setup();
    await openCatalog();
    await userEvent.click(chip("Tormenta")!);
    expect(chip("Tormenta")).toHaveAttribute("aria-pressed", "true");
    expect(vol()).toBeInTheDocument();
    await userEvent.click(chip("Cascada")!);
    expect(chip("Tormenta")).toHaveAttribute("aria-pressed", "false");
    expect(chip("Cascada")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(chip("Cascada")!);
    for (const label of LABELS) {
      expect(chip(label)).toHaveAttribute("aria-pressed", "false");
    }
    expect(vol()).toBeNull();
  });

  it("keeps the active sound, slider and Apagar reachable while collapsed", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    setup();
    await openCatalog();
    await userEvent.click(chip("Cafetería")!);
    await userEvent.click(toggle());
    for (const label of LABELS) expect(chip(label)).toBeNull();
    expect(screen.getByRole("button", { name: "Ambiente · Cafetería" })).toBeInTheDocument();
    expect(vol()).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Apagar" }));
    expect(vol()).toBeNull();
    expect(screen.getByRole("button", { name: "Ambiente" })).toBeInTheDocument();
  });

  it("remembers the volume", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    setup();
    await openCatalog();
    await userEvent.click(chip("Ruido blanco")!);
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(vol()!, { target: { value: "70" } });
    expect(localStorage.getItem("la.ambient")).toBe(JSON.stringify({ volume: 0.7 }));
  });

  it("the timer never touches the ambient sound", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    setup();
    await openCatalog();
    await userEvent.click(chip("Tormenta")!);
    await userEvent.click(toggle()); // collapse: the sound keeps playing
    await userEvent.click(screen.getByRole("button", { name: "Iniciar foco" }));
    expect(screen.getByRole("button", { name: "Ambiente · Tormenta" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pausar" }));
    await userEvent.click(screen.getByRole("button", { name: "Saltar al descanso" }));
    await userEvent.click(screen.getByRole("button", { name: "Reiniciar pomodoro" }));
    expect(screen.getByRole("button", { name: "Ambiente · Tormenta" })).toBeInTheDocument();
    expect(vol()).toBeInTheDocument();
  });
});
