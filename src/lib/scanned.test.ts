import { beforeEach, expect, it, vi } from "vitest";
import { libraryApi, ocrApi } from "../api";
import { pdfRenderer } from "./images";
import { addPdf } from "./scanned";

vi.mock("../api", () => ({
  libraryApi: { list: vi.fn(), import: vi.fn(), addOcrPages: vi.fn() },
  ocrApi: { available: async () => true, cached: async () => ({}), put: vi.fn(), page: vi.fn(), clear: vi.fn() },
}));
vi.mock("./bookText", () => ({ pdfBook: async () => ({ pages: 4, markdown: "", scanned: [1, 2, 3, 4] }) }));
vi.mock("./images", () => ({ pdfRenderer: vi.fn() }));
vi.mock("./ocr", async (load) => ({ ...(await load<typeof import("./ocr")>()), fileHash: async () => "same-pdf" }));

const close = vi.fn();
const file = { name: "programa.pdf", arrayBuffer: async () => new ArrayBuffer(0) } as File;
const old = { id: "original", title: "Programa", file_name: file.name, created_at: "", pages: 4, sections: 1, scanned: 0, chars: 40,
  ocr: { hash: "same-pdf", pending: [], read: 4, review: 0 } };
const result = { lines: [], markdown: "Texto", confidence: 1, chars: 5, review: [] };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(libraryApi.list).mockResolvedValue([old]);
  vi.mocked(pdfRenderer).mockResolvedValue({ close, render: async () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }) });
  vi.mocked(ocrApi.page).mockResolvedValue(result);
});

it("refreshes an already complete legacy scan once without creating a second book", async () => {
  const updated = { ...old, sections: 4, ocr: { ...old.ocr, layout_version: 1 } };
  vi.mocked(libraryApi.list).mockResolvedValueOnce([old]).mockResolvedValue([updated]);
  const opts = { confirm: async () => true };
  expect((await addPdf(file, "Programa", opts)).book).toEqual(updated);
  expect(libraryApi.addOcrPages).toHaveBeenCalledExactlyOnceWith(old.id, [1, 2, 3, 4].map(page => ({ page, markdown: "Texto", review: [] })), []);
  await addPdf(file, "Programa", opts);
  expect(ocrApi.page).toHaveBeenCalledTimes(4);
  expect(libraryApi.import).not.toHaveBeenCalled();
});

it("keeps the old book intact when the last page fails after a full batch", async () => {
  vi.mocked(ocrApi.page).mockImplementation(async (_w, _h, _data, p) => {
    if (p === 4) throw new Error("Página ilegible");
    return result;
  });
  await expect(addPdf(file, "Programa", { confirm: async () => true })).rejects.toBe("Página ilegible");
  expect(libraryApi.addOcrPages).not.toHaveBeenCalled();
  expect(ocrApi.clear).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
});
