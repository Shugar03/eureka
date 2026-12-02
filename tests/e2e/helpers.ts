// Shared steps for the flow tests. They follow the scripted teacher in
// src/e2e/mockBackend.ts, so the questions and options are known in advance.
import { expect } from "e2e";
import type { App, Screen } from "e2e";

export const GOAL = "qué es una derivada";

export async function startSession(app: App, screen: Screen, goal = GOAL, query = "") {
  await app.open(`/${query}`);
  // A chat first: saying what you want to understand is what makes the agent start the method.
  await screen.getByLabel("Mensaje").fill(`Quiero entender ${goal}`);
  await screen.getByRole("button", "Enviar").click();
  await expect(pending(screen)).toBeVisible({ timeout: 10_000 });
}

/** The one question waiting for an answer. */
export const pending = (screen: Screen) => screen.getByRole("main").getByRole("region", "Pregunta pendiente");

export async function answer(
  screen: Screen,
  opts: { text?: string; option?: string; confidence?: number; thinking?: string },
) {
  const q = pending(screen);
  if (opts.option) await q.getByRole("radio", opts.option).click();
  if (opts.text) await q.getByRole("textbox", opts.option ? "Comentario" : "Tu respuesta").fill(opts.text);
  await q.getByRole("radio", new RegExp(`^Confianza ${opts.confidence ?? 4}:`)).click();
  if (opts.thinking) {
    await q.getByRole("button", "+ Contar cómo lo pensé").click();
    await q.getByRole("textbox", "Pensando en voz alta").fill(opts.thinking);
  }
  // AC-208: a question with its key is checked at once («Comprobar»); one without, «Responder».
  await q.getByRole("button", /^(Comprobar|Responder)$/).click();
}

/** Answers the two diagnostic questions; the agent then plans and starts teaching. */
export async function finishProbe(screen: Screen) {
  await answer(screen, { text: "por cada paso a la derecha sube 2", confidence: 4, thinking: "lo vi en el colegio" });
  await expect(pending(screen)).toContainText("Crece sin límite", { timeout: 10_000 });
  await answer(screen, { option: "A 0", confidence: 3 });
  await expect(pending(screen)).toContainText("zoom infinito", { timeout: 10_000 });
}

/** AC-208: finishes the tangent node (choice + own-words explanation). */
export async function finishTangent(screen: Screen) {
  await answer(screen, { option: "En la tangente", confidence: 4 });
  await expect(pending(screen)).toContainText("secante", { timeout: 15_000 });
  await answer(screen, { text: "la tangente toca la curva en un solo punto", confidence: 4 });
}

/** AC-208: finishes the derivative node (choice + own-words explanation). */
export async function finishDerivative(screen: Screen) {
  await expect(pending(screen)).toContainText("Última:", { timeout: 15_000 });
  await answer(screen, { option: "6", confidence: 5 });
  await expect(pending(screen)).toContainText("¿Qué significa", { timeout: 15_000 });
  await answer(screen, { text: "es la pendiente de la recta tangente", confidence: 5 });
}

export const phase = (screen: Screen, label: string) =>
  screen.getByRole("list", "Fases").getByRole("listitem").filter({ hasText: label });

export const planNode = (screen: Screen, id: string) => screen.getByTestId(`plan-${id}`);

/** Picks, in an exam question, every option whose text matches: one radio,
 *  or all matching checkboxes in an "Elegí N" question. */
export async function pick(question: ReturnType<Screen["getByRole"]>, option: RegExp) {
  const boxes = question.getByRole("checkbox", option);
  if (await boxes.count()) {
    for (const b of await boxes.all()) await b.check();
  } else await question.getByRole("radio", option).first().check();
}

/** Navigate the real desktop rail, including the grouped tool indexes. */
export async function goTo(screen: Screen, label: string) {
  const nav = screen.getByRole("navigation", "Navegación");
  const group = ["Grafo", "Acompañamiento", "Mi progreso", "Mi cursada", "Agenda", "Clases"].includes(label) ? "Más"
    : ["Mis rutas", "Práctica", "Exámenes", "Tarjetas", "Idiomas"].includes(label) ? "Estudiar" : null;
  if (group) await nav.getByRole("button", group).click();
  await (group ? screen.getByRole("main") : nav).getByRole("button", group ? new RegExp(`^${label}`) : label === "Nueva sesión" ? "Inicio" : label).click();
  // A workspace tab can still be inside the last deck or exam. These flows
  // request the tool's index, rather than resuming the current exercise.
  if (label === "Tarjetas" || label === "Exámenes" || label === "Práctica") {
    const index = screen.getByRole("button", `Volver a ${label}`);
    if (await index.isVisible()) await index.first().click();
  }
}

export async function showContext(screen: Screen, section: "Plan" | "Diagnóstico" = "Plan") {
  const open = screen.getByRole("button", "Ver plan");
  if (await open.isVisible()) await open.click();
  await screen.getByRole("complementary").getByRole("button", section).click();
}
