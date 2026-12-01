// features/mi-espacio.feature — AC-78, AC-79, AC-80, AC-81 (web, scripted backend).
import { goTo } from "./helpers.ts";
import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import type { App, Screen } from "e2e";

type Browser = { evaluate: <T, A>(fn: (arg: A) => T | Promise<T>, arg: A) => Promise<T> };

const accent = (browser: Browser) => browser.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(), null);

async function openSpace(app: App, screen: Screen) {
  await app.open("/");
  await goTo(screen, "Ajustes");
  await screen.getByRole("tab", "Mi espacio").click();
  await expect(screen.getByRole("heading", "Color de acento")).toBeVisible();
}

test("el acento cambia sin pintar una imagen de fondo", async ({ app, screen, browser }) => {
  await openSpace(app, screen);
  const before = await accent(browser);
  await screen.getByRole("radio", "Coral").click();
  await expect.poll(() => accent(browser)).not.toBe(before);
  await expect(screen.getByRole("radio", "Coral")).toHaveAttribute("aria-checked", "true");
  await expect(screen.getByLabel("Elegir un color de acento")).toHaveValue("#e0675a");
});

test("AC-81 el nombre y el color se recuerdan y saludan", async ({ app, screen, browser }) => {
  await openSpace(app, screen);
  await screen.getByLabel("Tu nombre").fill("Ana");
  await screen.getByRole("radio", "Coral").click();
  await screen.getByRole("radio", "Tema claro").click();
  await app.open("/");
  await expect(screen.getByText(/^Buen(os días|as tardes|as noches), Ana$/)).toBeVisible({ timeout: 30_000 });
  await openSpace(app, screen);
  await expect(screen.getByLabel("Tu nombre")).toHaveValue("Ana");
  const wall = await browser.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--wallpaper"), null);
  expect(wall.trim()).toBe("");
  await expect(screen.getByRole("radio", "Coral")).toHaveAttribute("aria-checked", "true");
});
