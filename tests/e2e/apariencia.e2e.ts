// features/apariencia.feature — AC-14
import { test } from "@e2e-dev/web";
import type { Screen } from "e2e";
import { expect } from "e2e";

// Settings and the quick picker share one saved theme.
async function openTheme(screen: Screen) {
  await screen.getByRole("button", "Ajustes").click();
  await screen.getByRole("tab", "Mi espacio").click();
}

test("AC-14 arranca en oscuro aunque el sistema esté en claro", async ({ app, screen, browser }) => {
  await browser.emulateMedia({ colorScheme: "light" });
  await app.open("/");

  await expect(browser.locator("html")).toHaveAttribute("data-theme", "dark");
  await openTheme(screen);
  await expect(screen.getByRole("radio", "Tema oscuro")).toHaveAttribute("aria-checked", "true");
});

test("AC-14 el tema elegido se recuerda al recargar", async ({ app, screen, browser }) => {
  await app.open("/");

  await openTheme(screen);
  await screen.getByRole("radio", "Tema claro").click();
  await expect(browser.locator("html")).toHaveAttribute("data-theme", "light");

  await app.open("/");
  await expect(browser.locator("html")).toHaveAttribute("data-theme", "light");
  await openTheme(screen);
  await expect(screen.getByRole("radio", "Tema claro")).toHaveAttribute("aria-checked", "true");

  await screen.getByRole("radio", "Tema oscuro").click();
  await expect(browser.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("elegir tema desde la cabecera no abre trabajos de navegación", async ({ app, screen, browser }) => {
  await app.open("/");
  await screen.getByRole("button", "Ajustes").click();
  await expect(screen.getByRole("navigation", "Trabajos abiertos")).toHaveCount(0);
  await screen.getByRole("button", /^Tema:/).click();
  await screen.getByRole("group", "Apariencia").getByRole("button", "Claro").click();
  await expect(browser.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(screen.getByRole("heading", "Ajustes")).toBeVisible();
  await screen.getByRole("button", "Tema: Claro").click();
  await screen.getByRole("button", "Personalizar color de acento").click();
  await expect(screen.getByRole("tab", "Mi espacio")).toHaveAttribute("aria-selected", "true");
});
