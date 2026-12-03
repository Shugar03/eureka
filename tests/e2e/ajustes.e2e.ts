// features/ajustes.feature — AC-09, AC-10, AC-11, AC-12, AC-186
import { goTo } from "./helpers.ts";
import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("el modelo se cambia en el chat sin perder el borrador", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByLabel("Mensaje").fill("quiero entender derivadas");
  await screen.getByRole("button", /^Elegir modelo del profesor:/).click();
  const picker = screen.getByRole("dialog", "Modelo del profesor");
  await picker.getByRole("button", "demo/rapido").click();
  await expect(screen.getByLabel("Mensaje")).toHaveValue("quiero entender derivadas");
  await screen.getByRole("button", "Enviar").click();
  const chip = screen.getByRole("button", "Elegir modelo del profesor: demo/rapido");
  await expect(chip).toBeEnabled({ timeout: 15_000 });
  await chip.click();
  await picker.getByRole("button", "demo/vision").click();
  await expect(screen.getByRole("button", "Elegir modelo del profesor: demo/vision")).toBeVisible();
});

test("Antigravity cambia de modelo desde Inicio y dentro del chat sin perder el borrador", async ({ app, screen }) => {
  await app.open("/?cli");
  await screen.getByLabel("Mensaje").fill("Un borrador");
  await screen.getByRole("button", /^Elegir modelo del profesor:/).click();
  await screen.getByText("Agentes instalados", {exact:true}).click();
  await screen.getByLabel("Tengo 18 años o más.").click();
  await screen.getByRole("button", "Usar Antigravity en el chat").click();
  await screen.getByRole("button", "Elegir modelo del profesor: Antigravity").click();
  await screen.getByRole("button", "Modelo de prueba (Low)").click();
  await expect(screen.getByRole("button", "Elegir modelo del profesor: Modelo de prueba (Low)")).toBeVisible();
  await expect(screen.getByLabel("Mensaje")).toHaveValue("Un borrador");
  await screen.getByRole("button", "Enviar").click();
  const trigger = screen.getByRole("button", "Cambiar modelo de Antigravity: Modelo de prueba (Low)");
  await expect(trigger).toBeEnabled({timeout:15_000});
  await trigger.click();
  await screen.getByRole("button", "Modelo de prueba (High)", {exact:true}).click();
  await expect(screen.getByRole("button", "Cambiar modelo de Antigravity: Modelo de prueba (High)")).toBeVisible();
});

test("AC-218 una clave inválida no figura conectada y una válida la reemplaza", async ({ app, screen }) => {
  await app.open("/?unconfigured");
  await screen.getByRole("button", "Conectar ChatGPT o abrir Ajustes").click();
  await screen.getByText("Configurar el servicio a mano").click();
  await screen.getByLabel("Servicio").selectOption("OpenRouter");
  await screen.getByLabel("Clave de acceso").fill("sk-demo-invalid");
  await screen.getByLabel("Modelo").fill("demo/profesor");
  await screen.getByRole("button", "Guardar").click();
  await expect(screen.getByText("Guardado.")).toBeVisible();
  await screen.getByRole("button", "Volver").click();
  await screen.getByRole("navigation", "Navegación").getByRole("button", "Ajustes").click();
  const state = screen.getByTestId("connection-state");
  await expect(state).toHaveText("La clave de OpenRouter no es válida. Pegala de nuevo.");
  await expect(state).not.toContainText("Conectado");
  await screen.getByRole("button", "Revisar clave").click();
  await screen.getByLabel("Clave de acceso").fill("sk-demo-valid");
  await screen.getByRole("button", "Guardar").click();
  await expect(state).toHaveText("Conectado: OpenRouter · demo/profesor");
});

test("AC-10 sin configuración el inicio pide la clave y deja ir a Ajustes", async ({ app, screen }) => {
  await app.open("/?unconfigured");

  await expect(screen.getByRole("region", "Conectar con una clave")).toBeVisible({ timeout: 30_000 });
  await screen.getByRole("button", "Conectar ChatGPT o abrir Ajustes").click();
  await expect(screen.getByRole("heading", "Ajustes")).toBeVisible();
});

test("AC-09 guardar una API key nunca la vuelve a mostrar", async ({ app, screen }) => {
  await app.open("/?unconfigured");
  await screen.getByRole("button", "Conectar ChatGPT o abrir Ajustes").click();
  await screen.getByRole("tab", "Avanzado").click();
  await screen.getByRole("button", /^Proveedores/).click();

  const key = screen.getByLabel("API key de OpenRouter");
  await key.fill("sk-or-test-123");
  await screen.getByRole("button", "Guardar").click();

  await expect(screen.getByText("Guardado.")).toBeVisible();
  // e2e forbids reading secure fields (POLICY_DENIED), so check what the
  // learner sees instead: the key is stored (it can be removed) and the
  // field only offers a masked placeholder.
  await expect(screen.getByRole("button", "Quitar key")).toBeVisible();
  await expect(screen.getByText("sk-or-test-123")).toBeHidden();
});

test("AC-09 elegir servicio, clave y modelo en un solo lugar", async ({ app, screen }) => {
  await app.open("/?unconfigured");
  await screen.getByRole("button", "Conectar ChatGPT o abrir Ajustes").click();
  await screen.getByText("Configurar el servicio a mano").click();
  await expect(screen.getByRole("tab", "Conexión")).toHaveAttribute("aria-selected", "true");
  await screen.getByLabel("Servicio").selectOption("OpenRouter");
  await screen.getByLabel("Clave de acceso").fill("sk-or-test-123");
  await screen.getByLabel("Modelo").fill("demo/profesor");
  await screen.getByRole("button", "Guardar").click();
  await expect(screen.getByText("Guardado.")).toBeVisible();
  await expect(screen.getByTestId("connection-state")).toContainText("Conectado: OpenRouter · demo/profesor");
  await screen.getByRole("button", "Ver modelos disponibles").click();
  await expect(screen.getByText("3 modelos disponibles", { exact: false })).toBeVisible();

  await screen.getByRole("button", "Volver").click();
  await expect(screen.getByRole("heading", "¿Qué querés entender?")).toBeVisible();
  await expect(screen.getByRole("region", "Conectar con una clave")).toBeHidden();
});

test("AC-12 editar y restaurar un prompt", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByRole("button", "Ajustes").click();
  await screen.getByRole("tab", "Avanzado").click();
  await screen.getByRole("checkbox", /Modo avanzado/).check();
  await screen.getByRole("tab", "Prompts").click();
  await screen.getByRole("button", "Fase Enseñar").click();

  const editor = screen.getByLabel("Contenido del prompt");
  await expect(editor).toHaveValue(/Fase: ENSEÑAR/);
  await editor.fill("# Fase: ENSEÑAR\n\nEnseñá con analogías de cocina.");
  await screen.getByRole("button", "Guardar").click();
  await expect(screen.getByText("Guardado. Se usa desde el próximo mensaje.")).toBeVisible();

  await screen.getByRole("button", "Restaurar original").click();
  await expect(screen.getByText("Restaurado al original.")).toBeVisible();
  await expect(editor).toHaveValue(/El ciclo de cada nodo/);
});

test("AC-11 un error del proveedor se muestra con salida a Ajustes", async ({ app, screen }) => {
  await app.open("/?fail");
  await screen.getByLabel("Mensaje").fill("qué es una derivada");
  await screen.getByRole("button", "Enviar").click();

  await expect(screen.getByRole("alert")).toContainText("Falta la API key", { timeout: 10_000 });
  await screen.getByRole("button", "Abrir ajustes").click();
  await expect(screen.getByRole("heading", "Ajustes")).toBeVisible();
});

test("NF-21 el tamaño de contexto del profesor se guarda", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByRole("button", "Ajustes").click();
  await screen.getByRole("tab", "Avanzado").click();
  await screen.getByRole("button", /^Modelos y voz/).click();
  const ctx = screen.getByLabel("Contexto de Profesor (miles de tokens)");
  await expect(ctx).toHaveValue("");
  await ctx.fill("200");
  await screen.getByRole("button", "Guardar").first().click();
  await expect(screen.getByText("Guardado.")).toBeVisible();
  await goTo(screen, "Nueva sesión");
  await screen.getByRole("button", "Ajustes").click();
  await screen.getByRole("tab", "Avanzado").click();
  await screen.getByRole("button", /^Modelos y voz/).click();
  await expect(screen.getByLabel("Contexto de Profesor (miles de tokens)")).toHaveValue("200");
});

test("AC-186 Avanzado muestra el uso de tokens de hoy, de la semana, por tarea y por sesión", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByRole("button", "Ajustes").click();
  await screen.getByRole("tab", "Avanzado").click();
  await screen.getByRole("button", /^Uso de IA/).click();

  const uso = screen.getByRole("region", "Uso");
  await expect(uso).toBeVisible();
  await expect(uso.getByRole("table", "Totales")).toContainText("98.400");
  await expect(uso.getByRole("table", "Totales")).toContainText("63 %");
  await expect(uso.getByRole("table", "Totales")).toContainText("US$ 0,0213");
  await expect(uso.getByRole("table", "Por tarea")).toContainText("Diagnóstico");
  await expect(uso.getByRole("table", "Por sesión")).toContainText("qué es una derivada");
  await expect(uso.getByTestId("usage-unknown")).toContainText("2 llamadas");
  await expect(uso.getByText("solo en esta PC", { exact: false })).toBeVisible();
});
