import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { reconnectDesktop } from "./launch.ts";

test("Windows: un archivo soltado y una pestaña PDF pasan por la biblioteca real", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByLabel("Mensaje").fill("Compará estos apuntes");
  const connection = await chromium.connectOverCDP(await reconnectDesktop());
  try {
    const context = connection.contexts()[0];
    const page = context.pages().find(p => p.url().startsWith("http://tauri.localhost"))!;
    const cdp = await context.newCDPSession(page);
    const input = page.getByRole("textbox", { name: "Mensaje" });
    await input.scrollIntoViewIfNeeded();
    const rect = (await input.boundingBox())!;
    const pdf = resolve("tests/fixtures/apuntes-fisica.pdf");
    const url = "https://apuntes.example/unidad-dos.pdf";
    const events: string[] = [];
    page.on("console", msg => { if (msg.text().startsWith("drop-lab:")) events.push(msg.text()); });
    await page.evaluate(() => {
      for (const type of ["dragenter", "dragover", "drop"]) document.addEventListener(type, event => {
        const e = event as DragEvent;
        console.log("drop-lab:", type, (e.target as HTMLElement).tagName, e.dataTransfer?.types.join(","), e.dataTransfer?.files.length);
      }, true);
    });
    for (const source of ["file", "url"] as const) {
      if (source === "url") await page.route(url, route => route.fulfill({
        status: 200, body: readFileSync(pdf),
        headers: { "Content-Type": "application/pdf", "Access-Control-Allow-Origin": "*" },
      }));
      const data = source === "file" ? { files: [pdf], items: [], dragOperationsMask: 1 }
        : { items: [{ mimeType: "text/uri-list", data: url }], dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"] as const) {
        await cdp.send("Input.dispatchDragEvent", { type, x: rect.x + 8, y: rect.y + 8, data });
      }
      const label = source === "file" ? "Quitar apuntes fisica" : "Quitar unidad dos";
      try { await page.getByRole("button", { name: label }).waitFor({ timeout: 15_000 }); }
      catch { throw Error(`${label}: ${events.join("; ")}. ${await page.locator(".attach-chips").allTextContents()}`); }
    }
    await expect(screen.getByLabel("Mensaje")).toHaveValue("Compará estos apuntes");
  } finally {
    await connection.close();
  }
});
