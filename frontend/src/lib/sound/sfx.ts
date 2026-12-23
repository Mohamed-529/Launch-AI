/**
 * Opt-in micro-sounds, synthesised with the Web Audio API (no audio files).
 * Default is OFF; nothing here ever plays unless the user flips `[SFX: ON]`.
 */

export type SfxName = "tick" | "step" | "ready";

let enabled = false;
let ctx: AudioContext | null = null;

export function setSfxEnabled(next: boolean): void {
  enabled = next;
  if (next) {
    // Created inside the click handler that enables SFX, satisfying autoplay policy.
    void getContext()?.resume();
  }
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

function tone(
  audio: AudioContext,
  opts: { freq: number; start: number; duration: number; gain: number; type?: OscillatorType },
): void {
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  const t0 = audio.currentTime + opts.start;
  osc.type = opts.type ?? "triangle";
  osc.frequency.setValueAtTime(opts.freq, t0);
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.exponentialRampToValueAtTime(opts.gain, t0 + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);
  osc.connect(amp).connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + opts.duration + 0.02);
}

export function playSfx(name: SfxName): void {
  if (!enabled) return;
  const audio = getContext();
  if (!audio) return;
  if (audio.state === "suspended") void audio.resume();

  switch (name) {
    case "tick":
      // 25 ms mechanical click.
      tone(audio, { freq: 900, start: 0, duration: 0.025, gain: 0.03, type: "square" });
      break;
    case "step":
      // Two soft rising notes when an agent step completes.
      tone(audio, { freq: 520, start: 0, duration: 0.07, gain: 0.025 });
      tone(audio, { freq: 700, start: 0.06, duration: 0.09, gain: 0.025 });
      break;
    case "ready":
      // Short, quiet chord when the ranking is ready.
      tone(audio, { freq: 440, start: 0, duration: 0.32, gain: 0.02, type: "sine" });
      tone(audio, { freq: 554.37, start: 0.02, duration: 0.32, gain: 0.018, type: "sine" });
      tone(audio, { freq: 659.25, start: 0.04, duration: 0.36, gain: 0.018, type: "sine" });
      break;
  }
}
