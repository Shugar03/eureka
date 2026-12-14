import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AMBIENT_OPTIONS, clampVolume, createAmbientEngine, DEFAULT_AMBIENT_VOLUME, loadAmbientVolume, saveAmbientVolume } from "./ambient";

const param = () => ({
  value: 0,
  setValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  setTargetAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
});
const node = (extra: Record<string, unknown> = {}) => ({
  connect: vi.fn(function (this: { connect: unknown }, n: unknown) {
    return n;
  }),
  disconnect: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  ...extra,
});
type FakeSource = { onended?: () => void; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
class FakeAudioContext {
  currentTime = 0;
  state = "running";
  sampleRate = 8000;
  destination = node();
  created = { gains: 0, sources: 0, filters: 0 };
  resume = vi.fn();
  createGain = vi.fn(() => (this.created.gains++, node({ gain: param() })));
  createBiquadFilter = vi.fn(() => (this.created.filters++, node({ frequency: param(), Q: param() })));
  createBufferSource = vi.fn(() => (this.created.sources++, node({ buffer: null, loop: false }) as unknown as FakeSource));
  createDynamicsCompressor = vi.fn(() => node({ threshold: param(), ratio: param() }));
  createBuffer = vi.fn((_ch: number, len: number, _rate: number) => ({ duration: len / 8000, getChannelData: () => new Float32Array(len) }));
  decodeAudioData = vi.fn(async () => ({ duration: 10 }) as unknown as AudioBuffer);
}

let fake: FakeAudioContext | null = null;
const sources = () => (fake!.createBufferSource as ReturnType<typeof vi.fn>).mock.results.map((r) => r.value as FakeSource);
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

beforeEach(() => {
  fake = null;
  vi.stubGlobal(
    "AudioContext",
    class extends FakeAudioContext {
      constructor() {
        super();
        fake = this;
      }
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) })),
  );
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ambient volume", () => {
  it("clamps to [0, 1] and falls back on junk", () => {
    expect(clampVolume(0.3)).toBe(0.3);
    expect(clampVolume(4)).toBe(1);
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume("x")).toBe(DEFAULT_AMBIENT_VOLUME);
    expect(clampVolume(NaN)).toBe(DEFAULT_AMBIENT_VOLUME);
  });

  it("persists and repairs a broken value", () => {
    expect(loadAmbientVolume()).toBe(DEFAULT_AMBIENT_VOLUME);
    saveAmbientVolume(0.7);
    expect(loadAmbientVolume()).toBe(0.7);
    localStorage.setItem("la.ambient", "{oops");
    expect(loadAmbientVolume()).toBe(DEFAULT_AMBIENT_VOLUME);
    localStorage.setItem("la.ambient", JSON.stringify({ volume: 9 }));
    expect(loadAmbientVolume()).toBe(1);
  });
});

describe("AMBIENT_OPTIONS", () => {
  it("has the nine sounds in order", () => {
    expect(AMBIENT_OPTIONS.map((o) => o.id)).toEqual(["storm", "campfire", "waterfall", "cafe", "ocean", "night", "train", "white", "brown"]);
    expect(AMBIENT_OPTIONS.map((o) => o.label)).toEqual(["Tormenta", "Fogata", "Cascada", "Cafetería", "Olas", "Noche", "Tren", "Ruido blanco", "Ruido marrón"]);
  });
});

describe("createAmbientEngine", () => {
  it("is a safe no-op without AudioContext", () => {
    vi.stubGlobal("AudioContext", undefined);
    const e = createAmbientEngine();
    expect(() => {
      e.play("storm", 0.5);
      e.setVolume(0.2);
      e.stop();
    }).not.toThrow();
    expect(e.current()).toBeNull();
  });

  it("plays white and brown procedurally without touching the network", () => {
    const e = createAmbientEngine();
    for (const id of ["white", "brown"] as const) {
      e.play(id, 0.5);
      expect(e.current()).toBe(id);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(fake!.created.sources).toBe(2);
    for (const s of sources()) expect(s.start).toHaveBeenCalled();
  });

  it("fetches, decodes and plays each field recording", async () => {
    const e = createAmbientEngine();
    for (const id of ["storm", "campfire", "waterfall", "cafe", "ocean", "night", "train"] as const) {
      e.play(id, 0.5);
      const before = sources().length;
      expect(e.current()).toBe(id);
      await flush();
      expect(fetch).toHaveBeenCalledWith(`/ambient/${id}.mp3`);
      expect(sources().length).toBeGreaterThan(before);
    }
    expect(fake!.decodeAudioData).toHaveBeenCalledTimes(7);
  });

  it("reuses the decoded buffer when replaying a sample", async () => {
    const e = createAmbientEngine();
    e.play("storm", 0.5);
    await flush();
    e.stop();
    e.play("storm", 0.5);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fake!.decodeAudioData).toHaveBeenCalledTimes(1);
  });

  it("playing the same sound again only updates the volume", async () => {
    const e = createAmbientEngine();
    e.play("storm", 0.5);
    await flush();
    const count = sources().length;
    e.play("storm", 0.8);
    await flush();
    expect(sources().length).toBe(count);
    expect(e.current()).toBe("storm");
  });

  it("a rapid switch never plays the stale sound", async () => {
    const e = createAmbientEngine();
    e.play("storm", 0.5);
    e.play("campfire", 0.5);
    await flush();
    expect(e.current()).toBe("campfire");
    // Only campfire's chunk got scheduled (storm was superseded before resolve).
    const campfireSrcs = sources().length;
    expect(campfireSrcs).toBe(1);
  });

  it("stop() before decode finishes never starts the sound", async () => {
    const e = createAmbientEngine();
    e.play("storm", 0.5);
    e.stop();
    await flush();
    expect(e.current()).toBeNull();
    expect(sources().length).toBe(0);
  });

  it("loops with an overlapping crossfade and frees finished chunks", async () => {
    vi.useFakeTimers();
    const e = createAmbientEngine();
    e.play("storm", 0.5);
    await vi.advanceTimersByTimeAsync(0);
    expect(sources().length).toBe(1);
    // usable = 10 - 0.16 = 9.84s; xfade = 2.5s → next chunk at ~7340ms.
    await vi.advanceTimersByTimeAsync(7400);
    expect(sources().length).toBe(2);
    const first = sources()[0];
    first.onended!();
    expect(first.disconnect).toHaveBeenCalled();
    e.stop();
    expect(e.current()).toBeNull();
    expect(vi.getTimerCount()).toBe(1); // only kill()'s 400ms cleanup remains
  });

  it("stop() still stops and disconnects everything when the gain starts at 0", async () => {
    vi.useFakeTimers();
    const e = createAmbientEngine();
    e.play("white", 0.5);
    const active = sources();
    e.stop();
    vi.advanceTimersByTime(500);
    for (const s of active) {
      expect(s.stop).toHaveBeenCalled();
      expect(s.disconnect).toHaveBeenCalled();
    }
    expect(e.current()).toBeNull();
  });

  it("a failed fetch never throws or wedges the engine", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) })));
    const e = createAmbientEngine();
    e.play("storm", 0.5);
    expect(e.current()).toBe("storm");
    await flush();
    expect(sources().length).toBe(0);
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    e.play("campfire", 0.5);
    await flush();
    expect(sources().length).toBe(0);
    // Still recoverable: white keeps working.
    e.play("white", 0.5);
    expect(sources().length).toBe(1);
  });

  it("volume changes reach the master gain without clicking", () => {
    const e = createAmbientEngine();
    e.play("white", 0.5);
    e.setVolume(0.9);
    expect((fake!.createGain as ReturnType<typeof vi.fn>).mock.results.some((r) => (r.value as { gain: { setTargetAtTime: ReturnType<typeof vi.fn> } }).gain.setTargetAtTime.mock.calls.length > 0)).toBe(true);
  });
});
