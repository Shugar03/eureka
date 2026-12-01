// Whole-app integration in jsdom: the real React tree + api.ts + IPC Channel,
// against the scripted fake backend (the same one the web e2e use).
import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { StrictMode } from "react";
import { flushSync } from "react-dom";
import App from "./App";
import { CodeScreen } from "./components/code/CodeScreen";
import { ProjectPanel } from "./components/code/ProjectPanel";
import { PomodoroProvider } from "./components/pomodoro/PomodoroContext";
import { resetQuotePrefsCache } from "./components/quotes/useQuotePrefs";
import { install } from "./e2e/mockBackend";

beforeAll(() => install());

describe("Código", () => {
  it("makes each nonempty console output a named Tab stop", async () => {
    render(<CodeScreen seed={{ lang: "python", title: "Ejemplo", code: 'print("antes")\nx = 1/0' }} />);
    await screen.findByText("Python 3.14.7");
    expect(screen.queryByRole("region", { name: "Salida" })).not.toBeInTheDocument();
    const execute = screen.getByRole("button", { name: "Ejecutar" });
    await userEvent.click(execute);
    const output = within(await screen.findByRole("region", { name: "Salida" }));
    const stdout = output.getByRole("region", { name: "Resultado del programa" });
    const stderr = output.getByRole("region", { name: "Diagnóstico del programa" });
    expect(stdout).toHaveTextContent("antes");
    expect(stderr).toHaveTextContent("ZeroDivisionError");
    await userEvent.tab();
    expect(stdout).toHaveFocus();
    await userEvent.tab();
    expect(stderr).toHaveFocus();
  });

  it("makes project diagnostics a named Tab stop even when tests pass", async () => {
    render(<ProjectPanel lang="python" />);
    await userEvent.type(screen.getByLabelText("Nombre del proyecto"), "Proyecto de prueba");
    await userEvent.click(screen.getByRole("button", { name: "Crear desde plantilla" }));
    await userEvent.click(await screen.findByRole("button", { name: "Probar (tests)" }));
    const output = within(await screen.findByRole("region", { name: "Salida del proyecto" }));
    const stderr = output.getByRole("region", { name: "Diagnóstico del programa" });
    expect(stderr).toHaveTextContent("Ran 2 tests");
    expect(stderr).toHaveAttribute("tabindex", "0");
    expect(output.queryByRole("region", { name: "Resultado del programa" })).not.toBeInTheDocument();
  });
});

const pendingQuestion = () => screen.findByTestId("question-pending", {}, { timeout: 5000 });

async function answer(opts: { text?: string; option?: string; confidence: number }) {
  const q = within(await pendingQuestion());
  if (opts.option) await userEvent.click(q.getByRole("radio", { name: opts.option }));
  if (opts.text) await userEvent.type(q.getByLabelText("Tu respuesta"), opts.text);
  await userEvent.click(q.getByRole("radio", { name: new RegExp(`^Confianza ${opts.confidence}:`) }));
  await userEvent.click(q.getByRole("button", { name: opts.option ? "Comprobar" : "Responder" }));
}

describe("App (jsdom + fake backend)", () => {
  it("runs a session from the goal to the plan", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Mensaje"), "qué es una derivada");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));

    expect(await pendingQuestion()).toHaveTextContent("pendiente 2");
    await userEvent.click(screen.getByRole("button", { name: "Ver plan" }));
    expect(screen.getByRole("list", { name: "Fases" }).querySelector("[aria-current='step']")).toHaveTextContent("Medir");

    await answer({ text: "sube 2", confidence: 4 });
    await userEvent.click(screen.getByRole("button", { name: "Diagnóstico" }));
    expect(await screen.findByText("sólido")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Plan" }));
    await screen.findByText("Crece sin límite", {}, { timeout: 5000 });
    await answer({ option: "A 0", confidence: 3 });

    expect(await screen.findByText(/zoom infinito/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Fases" }).querySelector("[aria-current='step']")).toHaveTextContent("Enseñar");
    expect(screen.getByTestId("plan-derivada")).toHaveAttribute("data-status", "pending");

    expect(screen.getByRole("button", { name: "Trabajo: qué es una derivada" })).toHaveAttribute("aria-current", "page");
  }, 20_000); // the whole goal → probe → plan flow; slow when the suite runs in parallel
});

describe("App shell", () => {
  it("keeps the daily quote modal and does not open the palette behind it", async () => {
    localStorage.setItem("la.quotes", JSON.stringify({ splash: true }));
    resetQuotePrefsCache();
    try {
      render(<App />);
      const quote = await screen.findByRole("dialog", { name: "Cita del día" });
      const enter = within(quote).getByRole("button", { name: "Entrar" });
      expect(enter).toHaveFocus();
      expect(document.querySelector("main")).toHaveAttribute("inert");
      await userEvent.tab({ shift: true });
      expect(enter).toHaveFocus();
      await userEvent.tab();
      expect(enter).toHaveFocus();
      await userEvent.keyboard("{Control>}k{/Control}");
      expect(screen.queryByRole("dialog", { name: "Paleta de comandos" })).not.toBeInTheDocument();
      await userEvent.click(within(quote).getByTestId("splash-quote"));
      expect(quote).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      expect(quote).not.toBeInTheDocument();
      expect(document.querySelector("main")).not.toHaveAttribute("inert");
    } finally {
      localStorage.removeItem("la.quotes");
      sessionStorage.removeItem("la.quoteSplashShown");
      resetQuotePrefsCache();
    }
  });

  it("opens the palette with Ctrl+K and runs a command", async () => {
    render(<App />);
    await userEvent.keyboard("{Control>}k{/Control}");
    const input = await screen.findByRole("combobox", { name: "Buscar comando" });
    await userEvent.type(input, "tema: claro{Enter}");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    await userEvent.click(await screen.findByRole("tab", { name: "Mi espacio" }));
    await userEvent.click(screen.getByRole("radio", { name: "Tema oscuro" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("gives release notes the first Escape before opening the enabled daily quote", async () => {
    const url = location.href;
    history.replaceState(null, "", "?splash");
    localStorage.setItem("la.quotes", JSON.stringify({ splash: true }));
    resetQuotePrefsCache();
    const { invoke } = (window as unknown as { __TAURI_INTERNALS__: { invoke: typeof import("@tauri-apps/api/core").invoke } }).__TAURI_INTERNALS__;
    const takeNews = vi.fn().mockReturnValueOnce({ version: "0.11.0", from: "0.10.0", notes: "Mejoras." }).mockReturnValue(null);
    mockIPC((cmd, args) => cmd === "update_whats_new"
      ? takeNews()
      : invoke(cmd, args));
    try {
      render(<StrictMode><App /></StrictMode>);
      const news = await screen.findByRole("dialog", { name: "Novedades de Eureka 0.11.0" });
      const done = within(news).getByRole("button", { name: "Listo" });
      expect(done).toHaveFocus();
      expect(takeNews).toHaveBeenCalledOnce();
      expect(screen.queryByTestId("splash-quote")).not.toBeInTheDocument();
      expect(document.querySelector("main")).toHaveAttribute("inert");
      const notes = within(news).getByRole("region", { name: "Notas de la versión" });
      await userEvent.tab();
      expect(notes).toHaveFocus();
      await userEvent.tab({ shift: true });
      expect(done).toHaveFocus();
      await userEvent.keyboard("{Control>}k{/Control}");
      expect(screen.queryByRole("dialog", { name: "Paleta de comandos" })).not.toBeInTheDocument();
      await userEvent.click(within(news).getByRole("heading"));
      expect(news).toHaveFocus();
      document.addEventListener("keydown", () => flushSync(() => {}), { once: true });
      const atWindow = vi.fn(() => screen.queryByRole("dialog", { name: "Cita del día" }));
      window.addEventListener("keydown", atWindow, { once: true });
      fireEvent.keyDown(news, { key: "Escape", bubbles: true, cancelable: true });
      expect(news).not.toBeInTheDocument();
      const quote = await screen.findByRole("dialog", { name: "Cita del día" });
      expect(atWindow).toHaveBeenCalledOnce();
      expect(atWindow).toHaveReturnedWith(quote);
      expect(within(quote).getByRole("button", { name: "Entrar" })).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      expect(quote).not.toBeInTheDocument();
      expect(document.querySelector("main")).not.toHaveAttribute("inert");
    } finally {
      install();
      history.replaceState(null, "", url);
      localStorage.removeItem("la.quotes");
      sessionStorage.removeItem("la.quoteSplashShown");
      resetQuotePrefsCache();
    }
  });

  it("returns focus to the mobile menu toggle when the palette closes the drawer", async () => {
    render(<App />);
    const menu = screen.getByRole("button", { name: "Abrir menú" });
    vi.spyOn(menu, "getClientRects").mockReturnValue([new DOMRect(0, 0, 44, 44)] as unknown as DOMRectList);
    await userEvent.click(menu);
    const drawer = screen.getByRole("dialog", { name: "Menú" });
    const search = within(drawer).getByRole("button", { name: "Buscar o ejecutar" });
    vi.spyOn(search, "getClientRects").mockReturnValue([new DOMRect(0, 0, 44, 44)] as unknown as DOMRectList);
    await userEvent.click(search);
    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("combobox", { name: "Buscar comando" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(menu).toHaveFocus();
  });

  it("routes to settings and back to where it was", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    expect(await screen.findByRole("heading", { name: "Ajustes" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(await screen.findByRole("heading", { name: "¿Qué querés entender?" })).toBeInTheDocument();
  });

  it("starts from an example and deletes with confirmation", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: /Tu día/ }));
    await userEvent.click(screen.getByRole("button", { name: "Qué es la entropía en termodinámica" }));
    await pendingQuestion();
    await userEvent.click(screen.getByRole("button", { name: "Volver a Sesiones" }));
    const region = await screen.findByRole("region", { name: "Sesiones" });
    const row = within(region).getByText("Qué es la entropía en termodinámica").closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /^Borrar/ }));
    await userEvent.click(within(within(row).getByRole("group", { name: /^Confirmar borrar/ })).getByRole("button", { name: "Borrar" }));
    await vi.waitFor(() => expect(within(region).queryByText("Qué es la entropía en termodinámica")).not.toBeInTheDocument());
  });

  it("only Ctrl/Cmd+K toggles the palette", async () => {
    render(<App />);
    await userEvent.keyboard("k");
    await userEvent.keyboard("{Control>}j{/Control}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.keyboard("{Meta>}K{/Meta}");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("shows exactly one screen per route", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    await screen.findByRole("heading", { name: "Ajustes" });
    expect(screen.queryByRole("heading", { name: "¿Qué querés entender?" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Más" }));
    await userEvent.click(screen.getByRole("button", { name: /^Grafo/ }));
    expect(await screen.findByRole("heading", { name: "Grafo de conocimiento" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ajustes" })).not.toBeInTheDocument();
  });

  it("on a phone the menu drawer closes when a screen is chosen", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    const menu = screen.getByRole("dialog", { name: "Menú" });
    await userEvent.click(within(menu).getByRole("button", { name: "Tarjetas" }));
    expect(await screen.findByRole("heading", { name: "Tarjetas" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Menú" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir menú" })).toHaveAttribute("aria-expanded", "false");
  });

describe("App: chat first (AC-89, AC-90)", () => {
  it("a greeting is just a chat: no diagnostic question, no plan panel", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Mensaje"), "hola");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    expect(await screen.findByText(/Contame qué te gustaría aprender/)).toBeInTheDocument();
    expect(screen.queryByTestId("question-pending")).toBeNull();
    expect(screen.queryByText("Diagnóstico")).toBeNull();
    expect(await screen.findByRole("textbox", { name: "Mensaje" })).toHaveAttribute("placeholder", expect.stringContaining("Escribí un mensaje"));
  });

  it("asking to learn makes the agent start the method by itself, in the same conversation", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Mensaje"), "hola, quiero aprender la derivada");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    expect(await screen.findByText("Empezó a aprender: la derivada")).toBeInTheDocument();
    expect(await pendingQuestion()).toHaveTextContent("pendiente 2");
    await userEvent.click(screen.getByRole("button", { name: "Ver plan" }));
    await userEvent.click(screen.getByRole("button", { name: "Diagnóstico" }));
    expect(await screen.findByText("Diagnóstico", { selector: "h2" })).toBeInTheDocument();
  });

  it("the agent can offer buttons, and tapping one is what makes it happen", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Mensaje"), "ayudame con un pomodoro");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    const group = await screen.findByRole("group", { name: "Empezar un pomodoro de 25 min" });
    expect(group).toHaveTextContent("25 min de foco");
    await userEvent.click(screen.getByRole("button", { name: "Abrir la biblioteca" }));
    expect(await screen.findByRole("heading", { name: "Biblioteca" })).toBeInTheDocument();
  });
});

  it("pasting a timetable in the chat gives a card to confirm; saving it fills Mi cursada", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Mensaje"), "este es mi horario: lunes de 10 a 12 Análisis con Pérez");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    const card = await screen.findByRole("region", { name: "Propuesta para Mi cursada" });
    expect(within(card).getByText("2 materias y 2 fechas")).toBeInTheDocument();
    expect(within(card).getByText("Análisis I")).toBeInTheDocument();
    expect(within(card).getByText(/Se guarda recién cuando lo confirmás/)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Guardar en Mi cursada" }));
    expect(await within(card).findByRole("status")).toHaveTextContent("Guardado en «2.º cuatrimestre 2026»");
    await userEvent.click(within(card).getByRole("button", { name: "Abrir Mi cursada" }));
    expect(await screen.findByRole("heading", { name: "Mi cursada" })).toBeInTheDocument();
    expect(await screen.findByRole("group", { name: "Horario semanal" })).toBeInTheDocument();
  });

describe("App: the agent runs the app's controls (AC-122)", () => {
  const say = async (text: string) => {
    await userEvent.type(screen.getByLabelText("Mensaje"), text);
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
  };

  it("starts and pauses the pomodoro, switches the theme and silences the sound, all by chat", async () => {
    localStorage.clear();
    render(
      <PomodoroProvider>
        <App />
      </PomodoroProvider>,
    );
    await say("empezá un pomodoro de 40 min");
    expect(await screen.findByText("Empezó un pomodoro de 40 min")).toBeInTheDocument();
    const clock = screen.getByRole("button", { name: /^Abrir Pomodoro/ });
    expect(clock).toHaveTextContent(/40:00|39:5\d/);

    await userEvent.type(await screen.findByRole("textbox", { name: "Mensaje" }), "pausá el pomodoro");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem("la.pomodoro") ?? "{}").running).toBe(false));
    expect(screen.getByText("Pausó el pomodoro")).toBeInTheDocument();

    await userEvent.type(await screen.findByRole("textbox", { name: "Mensaje" }), "poné el modo claro");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));

    await userEvent.type(await screen.findByRole("textbox", { name: "Mensaje" }), "apagá el sonido");
    await userEvent.click(screen.getByRole("button", { name: /Enviar/ }));
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem("la.sound") ?? "{}").enabled).toBe(false));
  });

  it("turns on the reminders it was asked for, keeping the other settings", async () => {
    localStorage.clear();
    render(
      <PomodoroProvider>
        <App />
      </PomodoroProvider>,
    );
    await say("recordame pararme y tomar agua");
    expect(await screen.findByText("Recordatorios: pararte cada 25 min, tomar agua cada 60 min")).toBeInTheDocument();
    const r = JSON.parse(localStorage.getItem("la.reminders") ?? "{}");
    expect(r).toMatchObject({ enabled: true, stand: true, standMinutes: 25, water: true, waterMinutes: 60 });
  });
});
});
