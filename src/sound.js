// Breath and wind, made from filtered noise. Nothing plays until the listener asks.
export function createSound() {
  const ctx = new AudioContext();
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const voice = (type, freq, q) => {
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f).connect(g).connect(ctx.destination); src.start();
    return { f, g };
  };
  const breath = voice('bandpass', 420, 0.8), wind = voice('bandpass', 240, 2.5), cough = voice('lowpass', 520, 0.7);
  let before = 0;
  return {
    breathe(b, gust) {
      const t = ctx.currentTime, inward = b > before; before = b;
      breath.g.gain.setTargetAtTime(0.02 + 0.13 * Math.sin(Math.PI * b), t, 0.12);
      breath.f.frequency.setTargetAtTime(inward ? 620 : 380, t, 0.25);
      wind.g.gain.setTargetAtTime(gust * 0.16 * (0.6 + 0.4 * Math.sin(t * 0.7)), t, 0.5);
      wind.f.frequency.setTargetAtTime(210 + 140 * Math.sin(t * 0.43), t, 0.6);
    },
    cough(force) {
      const t = ctx.currentTime;
      for (const at of [0, 0.22]) {
        cough.g.gain.setTargetAtTime(0.10 + force * 0.35, t + at, 0.012);
        cough.g.gain.setTargetAtTime(0, t + at + 0.05, 0.05);
      }
    },
    stop() { ctx.close(); },
  };
}
