// Windows lab: feed the same Opus recording to the real chat mic handler each
// time. Only the capture device is simulated; WebAudio, IPC and ASR are real.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, mkdirSync, existsSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";

const [exe, models, clip, ...selection] = process.argv.slice(2);
if (process.platform !== "win32" || !clip) throw Error("Uso: node scripts/bench-dictation.mjs <exe de release> <carpeta speech> <clip.webm> [parakeet-v3 whisper-tiny whisper-base]");
const audio = readFileSync(clip).toString("base64");
const holdMs = Number(process.env.LAB_RECORD_MS ?? 15000);
const runs = Number(process.env.LAB_RUNS ?? 4);
assert(Number.isFinite(holdMs) && holdMs >= 0 && Number.isInteger(runs) && runs > 0);
const modelIds = selection.length ? selection : ["parakeet-v3", "whisper-tiny", "whisper-base"];
for (const id of modelIds) {
  assert(["parakeet-v3", "whisper-tiny", "whisper-base"].includes(id) && existsSync(join(models, id)), `Falta el modelo local ${id}`);
}
const root = mkdtempSync(join(tmpdir(), "eureka-dictation-"));
const { promise: portReady, resolve: gotPort } = Promise.withResolvers();
const listener = createServer().listen(0, "127.0.0.1", () => listener.close(gotPort.bind(null, listener.address().port)));
const port = await portReady;
console.log(JSON.stringify({ cpu: cpus()[0].model.trim(), exe: resolve(exe), root, holdMs, runs,
  clipSha256: createHash("sha256").update(Buffer.from(audio, "base64")).digest("hex") }));
for (const model of modelIds) {
  const profile = join(root, model);
  mkdirSync(profile);
  symlinkSync(resolve(models), join(profile, "speech"), "junction");
  const empty = { provider_id: "", model: "" };
  writeFileSync(join(profile, "settings.json"), JSON.stringify({
    identity: { onboarded: true }, providers: [],
    roles: { prober: empty, teacher: empty, speech: { provider_id: "local", model } },
  }));
  const app = spawn(resolve(exe), [], { env: { ...process.env, LA_DATA_DIR: profile,
    WEBVIEW2_USER_DATA_FOLDER: join(profile, "webview"),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${port}` } });
  let browser;
  try {
    const endpoint = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 240; i++) {
      if (app.exitCode !== null) throw Error(`La app terminó: ${app.exitCode}`);
      const pages = await fetch(`${endpoint}/json/list`).then(r => r.json()).catch(() => []);
      if (pages.some(p => p.url.startsWith("http://tauri.localhost"))) break;
      await sleep(250);
    }
    browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? await context.waitForEvent("page");
    await page.waitForURL("http://tauri.localhost/**");
    const mic = page.getByRole("button", { name: "Hablar con el micrófono", exact: true });
    await mic.waitFor();
    const enter = page.getByRole("button", { name: "Entrar", exact: true });
    await page.addLocatorHandler(enter, () => enter.click());
    await page.evaluate(async ({ audio, model }) => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      const voice = (await invoke("get_settings")).roles.speech;
      if (voice.provider_id !== "local" || voice.model !== model ||
        !(await invoke("local_speech_status")).some(s => s.id === model && s.installed)) throw Error("Voz local no disponible");
      const blob = new Blob([Uint8Array.from(atob(audio), c => c.charCodeAt(0))], { type: "audio/webm;codecs=opus" });
      navigator.mediaDevices.getUserMedia = async () => new MediaStream();
      window.MediaRecorder = class {
        mimeType = blob.type;
        start() { window.warmupMs = null; }
        stop() {
          window.lab = { start: performance.now() };
          this.ondataavailable({ data: blob });
          this.onstop();
        }
      };
      const original = window.fetch;
      window.fetch = async (...args) => {
        if (String(args[0]).endsWith("/prepare_local_dictation")) {
          const t = performance.now();
          const response = await original(...args);
          window.warmupMs = Math.round(performance.now() - t);
          return response;
        }
        if (!String(args[0]).endsWith("/transcribe_audio")) return original(...args);
        const t = performance.now();
        const response = await original(...args);
        Object.assign(window.lab, { prepareMs: t - window.lab.start, requestMs: performance.now() - t });
        return response;
      };
    }, { audio, model });
    const draft = page.getByRole("textbox", { name: "Mensaje", exact: true });
    for (let n = 0; n < runs; n++) {
      await draft.fill("");
      await mic.click();
      const stop = page.getByRole("button", { name: "Terminar de grabar", exact: true });
      await stop.waitFor();
      await sleep(holdMs);
      await stop.click();
      const result = await page.waitForFunction(() => {
        const value = document.querySelector('textarea[aria-label="Mensaje"]').value;
        if (value.trim()) return { totalMs: Math.round(performance.now() - window.lab.start), warmupMs: window.warmupMs,
          prepareMs: Math.round(window.lab.prepareMs), requestMs: Math.round(window.lab.requestMs), words: value.trim().split(/\s+/).length };
        const error = document.querySelector(".mic-pop.is-error");
        if (error) throw Error(error.textContent);
      }, null, { timeout: 180000 });
      console.log(JSON.stringify({ model, run: n + 1, ...await result.jsonValue(),
        transcriptSha256: createHash("sha256").update(await draft.inputValue()).digest("hex") }));
    }
  } finally {
    await browser?.close();
    if (app.pid && app.exitCode === null) spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"], { stdio: "ignore" });
  }
}
