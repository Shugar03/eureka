// Ambient background sounds for the Pomodoro: real CC0 field recordings
// served from /public/ambient (storm, campfire, waterfall) plus procedural
// stereo white noise. One sound at a time, never starts by itself, and
// only the volume persists between visits.

import type { IconName } from "../components/Icon";

export type AmbientId = "storm" | "campfire" | "waterfall" | "cafe" | "ocean" | "night" | "train" | "white" | "brown";

export interface AmbientOption {
  id: AmbientId;
  label: string;
  icon: IconName;
}

export const AMBIENT_OPTIONS: readonly AmbientOption[] = [
  { id: "storm", label: "Tormenta", icon: "storm" },
  { id: "campfire", label: "Fogata", icon: "flame" },
  { id: "waterfall", label: "Cascada", icon: "waterfall" },
  { id: "cafe", label: "Cafetería", icon: "coffee" },
  { id: "ocean", label: "Olas", icon: "waves" },
  { id: "night", label: "Noche", icon: "moon" },
  { id: "train", label: "Tren", icon: "train" },
  { id: "white", label: "Ruido blanco", icon: "noise" },
  { id: "brown", label: "Ruido marrón", icon: "brownNoise" },
];

export const DEFAULT_AMBIENT_VOLUME = 0.45;
const KEY = "la.ambient";

export function clampVolume(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_AMBIENT_VOLUME;
}

export function loadAmbientVolume(): number {
  try {
    return clampVolume(JSON.parse(localStorage.getItem(KEY) ?? "{}").volume);
  } catch {
    return DEFAULT_AMBIENT_VOLUME;
  }
}

export function saveAmbientVolume(v: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ volume: clampVolume(v) }));
  } catch {
    /* private mode: it still applies for this visit */
  }
}

const SAMPLES: Partial<Record<AmbientId, string>> = {
  storm: "/ambient/storm.mp3",
  campfire: "/ambient/campfire.mp3",
  waterfall: "/ambient/waterfall.mp3",
  cafe: "/ambient/cafe.mp3",
  ocean: "/ambient/ocean.mp3",
  night: "/ambient/night.mp3",
  train: "/ambient/train.mp3",
};

function makeNoise(c: AudioContext, seconds: number, fill: (d: Float32Array) => void): AudioBuffer {
  const buf = c.createBuffer(2, Math.floor(c.sampleRate * seconds), c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    fill(d);
    let peak = 0;
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < d.length; i++) d[i] = (d[i] / peak) * 0.9;
  }
  return buf;
}

function white(d: Float32Array) {
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
// Leaky-integrator brown noise.
function brown(d: Float32Array) {
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
}

interface Voice {
  id: AmbientId;
  gain: GainNode;
  sources: Set<AudioScheduledSourceNode>;
  nodes: Set<AudioNode>;
  timers: Set<ReturnType<typeof setTimeout>>;
  stopped: boolean;
}

export interface AmbientEngine {
  play(id: AmbientId, volume: number): void;
  setVolume(volume: number): void;
  stop(): void;
  current(): AmbientId | null;
}

export function createAmbientEngine(): AmbientEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let whiteBuf: AudioBuffer | null = null;
  let brownBuf: AudioBuffer | null = null;
  let voice: Voice | null = null;
  let volume = DEFAULT_AMBIENT_VOLUME;
  const decoded = new Map<AmbientId, AudioBuffer>();
  const loading = new Map<AmbientId, Promise<AudioBuffer | null>>();
  // Bumped on every play/stop so async decodes can't race a stale sound in.
  let gen = 0;

  function audio(): AudioContext | null {
    try {
      ctx ??= new AudioContext();
      if (ctx.state === "suspended") void ctx.resume();
      if (!master) {
        master = ctx.createGain();
        master.gain.value = volume;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.ratio.value = 3;
        master.connect(comp).connect(ctx.destination);
      }
      return ctx;
    } catch {
      return null;
    }
  }

  /** Runs `fn` after `delay` ms; `fn` returns the next delay (0 = one-shot). */
  function later(v: Voice, delay: number, fn: () => number): void {
    const t = setTimeout(() => {
      v.timers.delete(t);
      if (v.stopped) return;
      let next = 0;
      try {
        next = fn();
      } catch {
        /* a torn-down context must never crash the scheduler */
      }
      if (!v.stopped && next > 0) later(v, next, fn);
    }, delay);
    v.timers.add(t);
  }

  function filter(type: BiquadFilterType, frequency: number): BiquadFilterNode {
    const f = ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    return f;
  }

  /** Procedural noise stream: looped buffer → band-limit filters → gain. */
  function startNoise(v: Voice, buf: AudioBuffer, hpHz: number, lpHz: number, level: number) {
    const c = ctx!;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const hp = filter("highpass", hpHz);
    const lp = filter("lowpass", lpHz);
    const g = c.createGain();
    g.gain.value = level;
    src.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(v.gain);
    src.start();
    v.sources.add(src);
    v.nodes.add(src);
    v.nodes.add(hp);
    v.nodes.add(lp);
    v.nodes.add(g);
  }

  /** White noise band-limited so it isn't piercing. */
  function startWhite(v: Voice) {
    whiteBuf ??= makeNoise(ctx!, 6, white);
    startNoise(v, whiteBuf, 60, 9500, 0.18);
  }

  /** Brown noise: deep rumble, low-passed heavily. */
  function startBrown(v: Voice) {
    brownBuf ??= makeNoise(ctx!, 8, brown);
    startNoise(v, brownBuf, 35, 420, 0.45);
  }

  async function loadSample(id: AmbientId, url: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return await ctx!.decodeAudioData(await res.arrayBuffer());
    } catch {
      return null;
    } finally {
      loading.delete(id);
    }
  }

  /** Gapless overlap-crossfade loop; trims MP3 encoder padding at both ends. */
  function startSampleLoop(v: Voice, buf: AudioBuffer) {
    const c = ctx!;
    const pad = Math.min(0.08, buf.duration * 0.02);
    const usable = Math.max(0.5, buf.duration - pad * 2);
    const xfade = Math.min(2.5, usable / 3);
    const scheduleChunk = (first: boolean) => {
      const src = c.createBufferSource();
      src.buffer = buf;
      const g = c.createGain();
      const t = c.currentTime;
      const fadeIn = first ? Math.min(0.45, usable / 4) : xfade;
      try {
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(1, t + fadeIn);
        g.gain.setValueAtTime(1, t + Math.max(fadeIn, usable - xfade));
        g.gain.linearRampToValueAtTime(0.0001, t + usable);
      } catch {
        try {
          g.gain.value = 1;
        } catch {
          /* mock without ramps */
        }
      }
      src.connect(g).connect(v.gain);
      v.sources.add(src);
      v.nodes.add(g);
      // Self-release finished chunks so hours of looping hoard no nodes.
      src.onended = () => {
        v.sources.delete(src);
        v.nodes.delete(g);
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          /* nodes already gone */
        }
      };
      try {
        src.start(t, pad, usable);
        src.stop(t + usable + 0.05);
      } catch {
        /* mock without offset/duration start */
      }
      later(v, Math.max(100, (usable - xfade) * 1000), () => {
        scheduleChunk(false);
        return 0;
      });
    };
    scheduleChunk(true);
  }

  function kill(v: Voice) {
    v.stopped = true;
    for (const t of v.timers) clearTimeout(t);
    v.timers.clear();
    const c = ctx;
    if (!c) return;
    try {
      const t = c.currentTime;
      v.gain.gain.cancelScheduledValues(t);
      // exponentialRamp throws from 0: floor the start value first.
      v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), t);
      v.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    } catch {
      /* torn-down context: still clean up below */
    }
    setTimeout(() => {
      for (const s of v.sources) {
        try {
          s.stop();
        } catch {
          /* already stopped */
        }
      }
      for (const n of v.nodes) n.disconnect();
      v.gain.disconnect();
    }, 400);
  }

  return {
    play(id, vol) {
      if (voice?.id === id && !voice.stopped) {
        this.setVolume(vol);
        return;
      }
      if (voice) kill(voice);
      voice = null;
      gen++;
      const c = audio();
      if (!c) return;
      this.setVolume(vol);
      const v: Voice = { id, gain: c.createGain(), sources: new Set(), nodes: new Set(), timers: new Set(), stopped: false };
      const t = c.currentTime;
      try {
        v.gain.gain.setValueAtTime(0.0001, t);
        v.gain.gain.exponentialRampToValueAtTime(1, t + 0.45);
      } catch {
        v.gain.gain.value = 1;
      }
      v.gain.connect(master!);
      v.nodes.add(v.gain);
      voice = v;
      const url = SAMPLES[id];
      if (!url) {
        if (id === "brown") startBrown(v);
        else startWhite(v);
        return;
      }
      const myGen = gen;
      const cached = decoded.get(id);
      if (cached) {
        startSampleLoop(v, cached);
        return;
      }
      let p = loading.get(id);
      if (!p) {
        p = loadSample(id, url);
        loading.set(id, p);
      }
      void p.then((buf) => {
        if (buf) decoded.set(id, buf);
        if (myGen !== gen || v.stopped || !buf) return;
        startSampleLoop(v, buf);
      });
    },
    setVolume(vol) {
      volume = clampVolume(vol);
      if (!ctx || !master) return;
      const p = master.gain;
      const t = ctx.currentTime;
      try {
        p.setTargetAtTime(volume, t, 0.04);
      } catch {
        try {
          p.linearRampToValueAtTime(volume, t + 0.08);
        } catch {
          /* mock without ramps */
        }
      }
    },
    stop() {
      gen++;
      if (voice) kill(voice);
      voice = null;
    },
    current() {
      return voice && !voice.stopped ? voice.id : null;
    },
  };
}

// Module-level default engine so the app plays through a lazy singleton
// while tests use createAmbientEngine() in isolation.
let shared: AmbientEngine | null = null;
const engine = () => (shared ??= createAmbientEngine());

export const playAmbient = (id: AmbientId, volume: number) => engine().play(id, volume);
export const setAmbientVolumeEngine = (volume: number) => engine().setVolume(volume);
export const stopAmbient = () => shared?.stop();
