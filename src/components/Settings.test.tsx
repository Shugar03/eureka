import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Settings } from "./Settings";
import { install } from "../e2e/mockBackend";
import { AccessibilityProvider } from "./a11y/AccessibilityContext";
import { api, accessibilityApi, folderApi, usageApi } from "../api";
import { invalidateCatalogs } from "../lib/teacherModel";
import { TeacherPicker } from "./chat/TeacherPicker";
import { cachedShare, costText } from "./settings/UsageSection";

beforeAll(() => install());

describe("Settings › Avanzado (modelos)", () => {
  it("shows providers with key state and never the key", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Proveedores/ }));
    const key = await screen.findByLabelText("API key de OpenRouter");
    expect(key).toHaveAttribute("type", "password");
    expect(key).toHaveAttribute("placeholder", "•••••• guardada");
    expect(screen.getByLabelText("API key de OpenAI")).toHaveAttribute("placeholder", "API key");
    expect(screen.getAllByRole("button", { name: "Quitar key" })).toHaveLength(1);
  });

  it("saves a new key and reports it", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Proveedores/ }));
    await userEvent.type(await screen.findByLabelText("API key de OpenAI"), "sk-test");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Guardado.")).toBeInTheDocument();
    expect(screen.getByLabelText("API key de OpenAI")).toHaveValue("");
    expect(screen.getAllByRole("button", { name: "Quitar key" })).toHaveLength(2);
  });

  it("lists every model of the chosen provider, whatever is already typed", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Modelos y voz/ }));
    await screen.findByLabelText("Proveedor de Profesor");
    await userEvent.click(screen.getAllByRole("button", { name: "Listar modelos" })[0]);
    expect(await screen.findByText("3 modelos encontrados.")).toBeInTheDocument();
    const pick = screen.getByLabelText("Modelo de Profesor: elegir de la lista");
    // All of them, not only the ones matching the typed id (what a datalist did).
    expect(pick.querySelectorAll("option")).toHaveLength(4);
    const second = pick.querySelectorAll("option")[2].textContent!;
    await userEvent.selectOptions(pick, second);
    expect(screen.getByLabelText("Modelo de Profesor")).toHaveValue(second);
  });

  it("reports when a provider has no key", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Modelos y voz/ }));
    await userEvent.selectOptions(await screen.findByLabelText("Proveedor de Profesor"), "anthropic");
    await userEvent.click(screen.getAllByRole("button", { name: "Listar modelos" })[0]);
    expect(await screen.findByText(/No se pudieron listar los modelos/)).toBeInTheDocument();
  });

  it("disables listing models without a provider", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Modelos y voz/ }));
    await userEvent.selectOptions(screen.getByLabelText("Tarea"), "prober");
    expect(screen.getByRole("button", { name: "Listar modelos" })).toBeDisabled();
  });

  it("adds and removes providers", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Proveedores/ }));
    await screen.findByLabelText("API key de OpenRouter");
    const before = screen.getAllByLabelText("Nombre").length;
    await userEvent.click(screen.getByRole("button", { name: "+ Agregar proveedor" }));
    expect(screen.getAllByLabelText("Nombre")).toHaveLength(before + 1);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar Personalizado" }));
    expect(screen.getAllByLabelText("Nombre")).toHaveLength(before);
  });

  it("goes back", async () => {
    const onBack = vi.fn();
    render(<Settings onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe("Settings › modo avanzado", () => {
  beforeEach(() => localStorage.removeItem("la.advanced"));
  afterEach(() => localStorage.removeItem("la.advanced"));

  it("hides the prompts editor until advanced mode is turned on, and remembers it", async () => {
    const { unmount } = render(<Settings onBack={() => {}} />);
    expect(screen.queryByRole("tab", { name: "Prompts" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Avanzado" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Modo avanzado/ }));
    expect(screen.getByRole("tab", { name: "Prompts" })).toBeInTheDocument();
    unmount();
    render(<Settings onBack={() => {}} />);
    expect(screen.getByRole("tab", { name: "Prompts" })).toBeInTheDocument();
  });

  it("turning it off while editing prompts goes back to Conexión", async () => {
    localStorage.setItem("la.advanced", "1");
    render(<Settings onBack={() => {}} initialTab="prompts" />);
    await userEvent.click(screen.getByRole("checkbox", { name: /Modo avanzado/ }));
    expect(screen.queryByRole("tab", { name: "Prompts" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Conexión" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("Settings › Prompts", () => {
  it("edits, saves and restores a prompt", async () => {
    localStorage.setItem("la.advanced", "1");
    render(<Settings onBack={() => {}} />);
    await userEvent.click(screen.getByRole("tab", { name: "Prompts" }));
    const nav = await screen.findByRole("button", { name: "Fase Enseñar" });
    await userEvent.click(nav);
    const editor = screen.getByLabelText("Contenido del prompt") as HTMLTextAreaElement;
    expect(editor.value).toContain("Fase: ENSEÑAR");
    const save = screen.getByRole("button", { name: "Guardar" });
    expect(save).toBeDisabled();

    await userEvent.clear(editor);
    await userEvent.type(editor, "nuevo");
    await userEvent.click(save);
    expect(await screen.findByText("Guardado. Se usa desde el próximo mensaje.")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: "Fase Enseñar" })).getByTitle("Modificado")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Restaurar original" }));
    expect(await screen.findByText("Restaurado al original.")).toBeInTheDocument();
    expect((screen.getByLabelText("Contenido del prompt") as HTMLTextAreaElement).value).toContain("Fase: ENSEÑAR");
  });
});

describe("Settings › Accesibilidad (AC-73)", () => {
  it("saves each choice at once and applies display ones to the page", async () => {
    render(
      <AccessibilityProvider>
        <Settings onBack={() => {}} initialTab="accessibility" />
      </AccessibilityProvider>,
    );
    await userEvent.click(await screen.findByRole("checkbox", { name: /Más espacio entre letras/ }));
    await userEvent.click(screen.getByRole("radio", { name: "Muy grande" }));
    expect(document.documentElement.dataset.spacing).toBe("on");
    expect(document.documentElement.dataset.textSize).toBe("larger");
    await userEvent.click(screen.getByRole("checkbox", { name: /Lenguaje literal/ }));
    expect(await accessibilityApi.get()).toMatchObject({ spacing: true, text_size: "larger", literal: true });
    expect(screen.queryByText(/dislexia|TDAH|autismo/i)).toBeNull();
  });
});

describe("Settings › Accesibilidad: guardado", () => {
  it("announces when a change was saved, and the speed slider reads in words", async () => {
    render(
      <AccessibilityProvider>
        <Settings onBack={() => {}} initialTab="accessibility" />
      </AccessibilityProvider>,
    );
    await userEvent.click(await screen.findByRole("checkbox", { name: /Sin animaciones/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Guardado.");
    expect(screen.getByRole("slider", { name: "Velocidad de lectura" })).toHaveAttribute("aria-valuetext", expect.stringMatching(/veces$/));
  });

  it("goes back to what is stored when saving fails, and says so", async () => {
    const save = vi.spyOn(accessibilityApi, "save").mockRejectedValueOnce("no se pudo guardar");
    render(
      <AccessibilityProvider>
        <Settings onBack={() => {}} initialTab="accessibility" />
      </AccessibilityProvider>,
    );
    const box = await screen.findByRole("checkbox", { name: /Pasos cortos/ });
    const before = (box as HTMLInputElement).checked;
    await userEvent.click(box);
    expect(await screen.findByRole("alert")).toHaveTextContent("no se pudo guardar");
    expect((screen.getByRole("checkbox", { name: /Pasos cortos/ }) as HTMLInputElement).checked).toBe(before);
    save.mockRestore();
  });
});

describe("Settings › Voz en esta PC (AC-106)", () => {
  it("offers the local model only for Voz, shows the size, downloads it and can delete it", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Modelos y voz/ }));
    await userEvent.selectOptions(screen.getByLabelText("Tarea"), "speech");
    const provider = await screen.findByLabelText("Proveedor de Voz");
    await userEvent.selectOptions(provider, "En esta PC");
    expect(screen.queryByLabelText("Modelo de Voz")).toBeNull();
    const local = await screen.findByLabelText("Modelo de voz local");
    // AC-185: Parakeet v3 is what «En esta PC» picks.
    expect(local).toHaveValue("parakeet-v3");
    expect(screen.queryByRole("note")).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "Descargar (670 MB)" }));
    expect(await screen.findByRole("button", { name: "Borrar modelo" }, { timeout: 4000 })).toBeInTheDocument();
    expect(within(local).getByRole("option", { name: /Mejor calidad \(Parakeet v3\) · 670 MB · descargado/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Borrar modelo" }));
    expect(await screen.findByRole("button", { name: "Descargar (670 MB)" })).toBeInTheDocument();
  });

  it("lists Parakeet v3 first and keeps a Whisper someone chose (AC-185)", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Modelos y voz/ }));
    await userEvent.selectOptions(screen.getByLabelText("Tarea"), "speech");
    await userEvent.selectOptions(await screen.findByLabelText("Proveedor de Voz"), "En esta PC");
    const local = await screen.findByLabelText("Modelo de voz local");
    await within(local).findByRole("option", { name: /Whisper base/ });
    expect(within(local).getAllByRole("option").map((o) => o.textContent)).toEqual(["Mejor calidad (Parakeet v3) · 670 MB", "Liviano (Whisper tiny) · 151 MB", "Liviano, mejor (Whisper base) · 290 MB"]);
    await userEvent.selectOptions(local, "whisper-base");
    expect(local).toHaveValue("whisper-base");
    expect(screen.getByRole("button", { name: "Descargar (290 MB)" })).toBeInTheDocument();
  });
});

describe("Settings › Voz (AC-65)", () => {
  it("warns when the voice role has a text model, and stops when it is a transcription one", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Modelos y voz/ }));
    await userEvent.selectOptions(screen.getByLabelText("Tarea"), "speech");
    const model = await screen.findByLabelText("Modelo de Voz");
    expect(screen.queryByRole("note")).toBeNull();
    await userEvent.clear(model);
    await userEvent.type(model, "deepseek-v4.1-flash");
    expect(screen.getByRole("note")).toHaveTextContent("parece un modelo de texto");
    await userEvent.clear(model);
    await userEvent.type(model, "whisper-large-v3");
    expect(screen.queryByRole("note")).toBeNull();
    await userEvent.clear(model);
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("Settings › Conexión", () => {
  beforeEach(() => invalidateCatalogs());
  afterEach(() => vi.restoreAllMocks());
  const openManual = async () => userEvent.click(await screen.findByText("Configurar el servicio a mano"));

  const subscriber = { provider_id: "openai", account_id: "cuenta-1", email: null, expires: 1_900_000_000_000 };
  const allowed = { id: "modelo-del-plan", tools: true, context: 64000 };
  async function withSubscription(model: string) {
    const v = await api.getSettings();
    vi.spyOn(api, "getSettings").mockResolvedValue({ ...v, roles: { ...v.roles, teacher: { provider_id: "openai", model } } });
    vi.spyOn(api, "chatgptStatus").mockResolvedValue(subscriber);
  }

  it("shares verification, the list and a rejected refresh; reconnects without disconnecting", async () => {
    await withSubscription(allowed.id);
    const list = vi.spyOn(api, "chatgptModels").mockResolvedValue([allowed]);
    const disconnect = vi.spyOn(api, "chatgptDisconnect");
    vi.spyOn(api, "chatgptConnect").mockImplementation(async () => { invalidateCatalogs(); return subscriber; });
    render(<Settings onBack={() => {}} />);
    const state = await screen.findByTestId("connection-state");
    await waitFor(() => expect(state).toHaveTextContent(`Disponible con ChatGPT: ${allowed.id}`));
    await userEvent.click(screen.getByRole("button", { name: "Ver modelos disponibles" }));
    await screen.findByRole("button", { name: /modelo-del-plan/ });
    expect(list).toHaveBeenCalledTimes(1);
    list.mockRejectedValueOnce({ kind: "reconnect", message: "401" });
    await userEvent.click(screen.getByRole("button", { name: "Actualizar modelos" }));
    expect(state).toHaveTextContent("Volvé a conectar ChatGPT");
    expect(screen.queryByRole("button", { name: /modelo-del-plan/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Reconectar ChatGPT" }));
    await waitFor(() => expect(state).toHaveTextContent(`Disponible con ChatGPT: ${allowed.id}`));
    expect(disconnect).not.toHaveBeenCalled();
    expect(list).toHaveBeenCalledTimes(3);
  });

  it.each([{ models: [] }, { models: [allowed] }])("doesn't silently replace a model missing from the plan: $models", async ({ models }) => {
    await withSubscription("retirado");
    vi.spyOn(api, "chatgptModels").mockResolvedValue(models);
    const select = vi.spyOn(api, "selectTeacher");
    render(<Settings onBack={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("connection-state")).toHaveTextContent(models.length ? "retirado no está disponible" : "no devolvió modelos"));
    expect(select).not.toHaveBeenCalled();
  });

  it("a network failure offers a retry, not reconnection; chat reuses the recovered list", async () => {
    await withSubscription(allowed.id);
    const list = vi.spyOn(api, "chatgptModels").mockRejectedValueOnce({kind:"unavailable", message:"Sin red"}).mockResolvedValue([allowed]);
    const { unmount } = render(<Settings onBack={() => {}} />);
    await screen.findByText("Sin red");
    expect(screen.queryByRole("button", { name: "Reconectar ChatGPT" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Ver modelos disponibles" }));
    await screen.findByRole("button", { name: /modelo-del-plan/ });
    unmount();
    const { container } = render(<TeacherPicker onSettings={() => {}} />);
    // jsdom has no modal top layer; WebView2 covers the real dialog interaction.
    const dialog = container.querySelector("dialog")!;
    dialog.showModal = () => dialog.setAttribute("open", "");
    await userEvent.click(await screen.findByRole("button", { name: `Elegir modelo del profesor: ${allowed.id}` }));
    expect(await within(dialog).findByRole("button", { pressed: true })).toHaveTextContent(allowed.id);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("warns when auxiliary tasks use another provider and can put everything back on the teacher", async () => {
    const saved = await api.getSettings();
    const withAuxiliary = {
      ...saved,
      roles: {
        ...saved.roles,
        extractor: { provider_id: "opencode-go", model: "cheap" },
        practice: { provider_id: "opencode-go", model: "cheap" },
      },
    };
    vi.spyOn(api, "getSettings").mockResolvedValue(withAuxiliary);
    const reset = vi.spyOn(api, "resetAuxiliaryRoles").mockResolvedValue({
      ...withAuxiliary,
      roles: {
        ...withAuxiliary.roles,
        prober: { provider_id: "", model: "" },
        extractor: { provider_id: "", model: "" },
        practice: { provider_id: "", model: "" },
        researcher: { provider_id: "", model: "" },
      },
    });
    render(<Settings onBack={() => {}} />);
    const warning = await screen.findByRole("region", { name: "Tareas auxiliares con otro servicio" });
    expect(warning).toHaveTextContent("Extractor: OpenCode Go · cheap");
    expect(warning).toHaveTextContent("aunque el chat use el profesor principal");
    await userEvent.click(within(warning).getByRole("button", { name: "Usar el profesor principal para todo" }));
    expect(reset).toHaveBeenCalled();
    expect(await screen.findByText(/Listo: diagnóstico, extractor, práctica e investigación/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Tareas auxiliares con otro servicio" })).toBeNull();
  });

  it("checks saved credentials, independently of the dropdown", async () => {
    const pending: (() => void)[] = [];
    vi.spyOn(api, "checkProvider").mockImplementation(() => new Promise((done) => { pending.push(done); }));
    render(<Settings onBack={() => {}} />);
    await screen.findByLabelText("Servicio");
    await openManual();
    expect(screen.getByTestId("connection-state")).toHaveTextContent("Comprobando la conexión con OpenRouter");
    expect(screen.getByTestId("connection-state")).not.toHaveClass("warn-text");
    await userEvent.selectOptions(screen.getByLabelText("Servicio"), "anthropic");
    await act(async () => pending.forEach((resolve) => resolve()));
    expect(screen.getByTestId("connection-state")).toHaveTextContent("Conectado: OpenRouter");
  });

  it.each(["401 Unauthorized", "403", "invalid API key", "offline", "404", "429 quota"])("never claims a connection after %s", async (error) => {
    vi.spyOn(api, "checkProvider").mockRejectedValue(error);
    render(<Settings onBack={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("connection-state")).toHaveClass("warn-text"));
    const state = screen.getByTestId("connection-state");
    expect(state).not.toHaveTextContent("Conectado");
    expect(state).toHaveTextContent(/401|403|invalid/.test(error) ? "La clave de OpenRouter no es válida. Pegala de nuevo." : "No pude verificar la conexión con OpenRouter.");
  });

  it("a key the backend no longer finds is called missing, not invalid", async () => {
    vi.spyOn(api, "checkProvider").mockRejectedValue("falta la API key");
    render(<Settings onBack={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("connection-state")).toHaveTextContent("Falta la clave de OpenRouter. Pegala para conectarte."));
  });

  it("says when the saved teacher key is missing without trying it", async () => {
    const saved = await api.getSettings();
    vi.spyOn(api, "getSettings").mockResolvedValue({ ...saved, providers: saved.providers.map((p) => ({ ...p, has_key: false })) });
    const list = vi.spyOn(api, "checkProvider");
    render(<Settings onBack={() => {}} />);
    await screen.findByLabelText("Servicio");
    expect(screen.getByTestId("connection-state")).toHaveTextContent("Falta la clave de OpenRouter");
    expect(list).not.toHaveBeenCalled();
  });

  it("rechecks on save and ignores the previous teacher's pending result", async () => {
    const saved = await api.getSettings();
    vi.spyOn(api, "saveSettings").mockImplementation(async (input) => ({ ...saved, roles: input.roles, providers: saved.providers.map((p) => ({ ...p, has_key: true })) }));
    const pending: (() => void)[] = [];
    vi.spyOn(api, "checkProvider").mockImplementation((id) => id === "openrouter" ? new Promise((done) => { pending.push(done); }) : Promise.reject("401"));
    render(<Settings onBack={() => {}} />);
    await openManual();
    await userEvent.selectOptions(await screen.findByLabelText("Servicio"), "anthropic");
    await userEvent.type(screen.getByLabelText("Clave de acceso"), "replacement-key");
    await userEvent.type(screen.getByLabelText("Modelo"), "test-model");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.getByTestId("connection-state")).toHaveTextContent("La clave de Anthropic no es válida"));
    await act(async () => pending.forEach((resolve) => resolve()));
    expect(screen.getByTestId("connection-state")).not.toHaveTextContent("Conectado");
    expect(screen.getByTestId("connection-state")).toHaveTextContent("Anthropic");
  });

  it("offers ChatGPT first and keeps manual configuration available on demand", async () => {
    render(<Settings onBack={() => {}} />);
    expect(screen.getByRole("tab", { name: "Conexión" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("button", { name: "Conectar con ChatGPT" })).toBeVisible();
    expect(screen.getByLabelText("Clave de acceso")).not.toBeVisible();
    await openManual();
    expect(await screen.findByLabelText("Servicio")).toBeInTheDocument();
    expect(screen.getByLabelText("Clave de acceso")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Modelo")).toBeInTheDocument();
    expect(screen.queryByLabelText("Proveedor de Profesor")).toBeNull();
    expect(screen.queryByText(/Contexto del modelo/)).toBeNull();
  });

  it("asks for a model before saving, and saves the chosen one as the only model", async () => {
    render(<Settings onBack={() => {}} />);
    await openManual();
    const model = await screen.findByLabelText("Modelo");
    await userEvent.clear(model);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Elegí un modelo");
    await userEvent.type(model, "demo/otro");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Guardado.")).toBeInTheDocument();
    expect(screen.getByTestId("connection-state")).toHaveTextContent("demo/otro");
  });

  it("asks for the key when the service has none", async () => {
    render(<Settings onBack={() => {}} />);
    await openManual();
    await userEvent.selectOptions(await screen.findByLabelText("Servicio"), "anthropic");
    await userEvent.type(screen.getByLabelText("Modelo"), "algo");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Pegá tu clave");
  });
});

describe("Settings › navegación y carpetas", () => {
  afterEach(() => vi.restoreAllMocks());
  it("wraps arrow navigation, exposes linked panels, and has a single tab stop", async () => {
    render(<Settings onBack={() => {}} />);
    const tabs = screen.getAllByRole("tab");
    tabs[0].focus();
    const last = tabs[tabs.length - 1].textContent!;
    for (const [keys, expected] of [["{ArrowLeft}", last], ["{Home}", "Conexión"], ["{ArrowRight}", "Mi espacio"], ["{End}", last]]) {
      await userEvent.keyboard(keys);
      const selected = screen.getByRole("tab", { name: expected });
      expect(selected).toHaveFocus();
      expect(tabs.filter(t => t.tabIndex === 0)).toEqual([selected]);
      expect(screen.getByRole("tabpanel", { name: expected }).id).toBe(selected.getAttribute("aria-controls"));
    }
  });
  it("only reports no folders after a successful read; retry never repeats a share", async () => {
    let reject!: (reason: Error) => void;
    const read = vi.spyOn(folderApi, "list").mockImplementationOnce(() => new Promise((_, no) => { reject = no; })).mockResolvedValue([]);
    render(<Settings onBack={() => {}} initialTab="folders" />);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando carpetas");
    await act(async () => reject(new Error("sin acceso")));
    expect(screen.getByRole("alert")).toHaveTextContent("No pude leer tus carpetas");
    expect(screen.queryByText("Todavía no compartiste ninguna carpeta.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Reintentar lectura" }));
    await screen.findByText("Todavía no compartiste ninguna carpeta.");
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("Settings › Avanzado › Uso (AC-186)", () => {
  const zero = { calls: 0, known: 0, input: 0, output: 0, cached: null, reasoning: null, cost: null, ms: 0 };

  it("shows today, the last 7 days, the cached share, the tasks and the sessions", async () => {
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Uso de IA/ }));
    const uso = await screen.findByRole("region", { name: "Uso" });
    const totals = await within(uso).findByRole("table", { name: "Totales" });
    const today = within(totals).getByRole("row", { name: /Hoy/ });
    expect(today).toHaveTextContent("98.400");
    expect(today).toHaveTextContent("63 %");
    expect(today).toHaveTextContent("US$ 0,0213");
    expect(within(uso).getByTestId("usage-unknown")).toHaveTextContent("2 llamadas de los últimos 7 días sin datos del proveedor");
    expect(within(within(uso).getByRole("table", { name: "Por tarea" })).getByRole("row", { name: /Diagnóstico/ })).toHaveTextContent("52.400");
    expect(within(uso).getByRole("table", { name: "Por sesión" })).toHaveTextContent("qué es una derivada");
    expect(within(uso).getByText(/solo en esta PC/)).toBeInTheDocument();
  });

  it("says when nothing was recorded yet, and never invents a cost or a cache share", async () => {
    const spy = vi.spyOn(usageApi, "summary").mockResolvedValueOnce({ today: zero, week: zero, by_role: [], sessions: [], keep_days: 90 });
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Uso de IA/ }));
    expect(await screen.findByText("Todavía no hay llamadas registradas.")).toBeInTheDocument();
    expect(cachedShare({ ...zero, input: 100 })).toBe("—");
    expect(costText(zero)).toBe("—");
    expect(cachedShare({ ...zero, input: 1000, cached: 0 })).toBe("0 %");
    spy.mockRestore();
  });

  it("a failing read does not break the rest of the tab", async () => {
    const spy = vi.spyOn(usageApi, "summary").mockRejectedValueOnce("sin acceso");
    render(<Settings onBack={() => {}} initialTab="models" />);
    await userEvent.click(await screen.findByRole("button", { name: /^Uso de IA/ }));
    expect(await screen.findByText("No pude leer el uso: sin acceso")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Proveedores/ }));
    expect(screen.getByLabelText("API key de OpenRouter")).toBeInTheDocument();
    spy.mockRestore();
  });
});
