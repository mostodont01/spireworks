// Tiny synthesized sound effects (no audio files).
let ctx: AudioContext | null = null;
let muted = localStorage.getItem("spireworks.mute") === "1";

export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; localStorage.setItem("spireworks.mute", m ? "1" : "0"); }

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; delay?: number; slide?: number } = {}) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + (opts.delay ?? 0);
  const o = a.createOscillator(), g = a.createGain();
  o.type = opts.type ?? "sine";
  o.frequency.setValueAtTime(freq, t);
  if (opts.slide) o.frequency.exponentialRampToValueAtTime(freq * opts.slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.08, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  place: () => tone(520, 0.07, { type: "triangle", vol: 0.05, slide: 1.4 }),
  remove: () => tone(260, 0.12, { type: "triangle", vol: 0.06, slide: 0.5 }),
  error: () => tone(150, 0.12, { type: "square", vol: 0.025 }),
  click: () => tone(880, 0.04, { type: "sine", vol: 0.03 }),
  contract: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, { type: "triangle", vol: 0.07, delay: i * 0.11 })),
  finish: () => {
    [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 1.2, { type: "triangle", vol: 0.07, delay: i * 0.14 }));
    [261.6, 392].forEach((f) => tone(f, 2.4, { type: "sine", vol: 0.05, delay: 0.9 }));
  },
};
