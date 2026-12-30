// Fixed grid, no human labels. Start = first sample of the excitation.
function straight(rate, count, step, mode, start = 0.25) {
  const starts = Array.from({ length: count }, (_, i) => Math.round((start + i * step) * rate));
  const audio = new Float32Array(starts.at(-1) + Math.round(rate * 0.4));
  let seed = 317;
  function noise() {
    seed = (seed * 16807) % 2147483647;
    return (2 * seed) / 2147483647 - 1;
  }
  for (let k = 0; k < count; k++) {
    const fixed = mode === 'repeat';
    if (fixed) seed = 317;
    const gain = fixed ? 0.12 : 0.11 + 0.07 * noise();
    const freq = fixed ? 82.41 : [82.41, 110, 146.83, 196, 246.94, 329.63][k % 6];
    const rise = mode === 'soft' ? 0.006 : 0.0004;
    const decay = mode === 'mute' ? 35 : 5;
    const length =
      mode === 'overlap'
        ? Math.round(rate * 0.35)
        : Math.min(Math.round(rate * 0.35), starts[k + 1] - starts[k] || Infinity);
    for (let i = 0; i < length; i++) {
      const t = i / rate,
        phase = t * 2 * Math.PI * freq;
      const ring = Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.18 * Math.sin(5 * phase);
      const pick =
        mode === 'soft'
          ? 0
          : noise() *
            0.16 *
            Math.exp(-t * 800) *
            (mode === 'overlap' ? 1 - Math.exp(-t / 0.001) : 1);
      const tail = Math.min(1, (length - i) / (rate * 0.012));
      audio[starts[k] + i] +=
        gain * (ring * (1 - Math.exp(-t / rise)) * Math.exp(-t * decay) * tail + pick);
    }
  }
  if (mode === 'ring') {
    for (let i = 0; i < audio.length; i++)
      audio[i] +=
        0.025 *
          Math.min(1, Math.max(0, ((i - starts[0]) / rate) * 50)) *
          Math.sin((2 * Math.PI * 82.41 * i) / rate) +
        noise() * 0.0005;
  }
  return { audio, starts };
}
function errors(starts, hits, rate, windowMs = 35) {
  let j = 0;
  const offsets = [];
  for (const start of starts) {
    while (j < hits.length && hits[j] < start - (windowMs * rate) / 1000) j++;
    if (j < hits.length && hits[j] <= start + (windowMs * rate) / 1000)
      offsets.push(((hits[j++] - start) * 1000) / rate);
  }
  const abs = offsets.map(Math.abs).sort((a, b) => a - b);
  return {
    n: starts.length,
    miss: starts.length - offsets.length,
    extra: hits.length - offsets.length,
    within1: abs.filter((x) => x <= 1).length,
    p95: abs[Math.ceil(abs.length * 0.95) - 1],
    max: abs.at(-1),
  };
}
if (typeof module !== 'undefined' && require.main === module) {
  const Detector = require('../timing/detector.js');
  for (const mode of ['repeat', 'mute', 'picked', 'ring', 'overlap', 'soft']) {
    for (const rate of [44100, 48000]) {
      const total = [];
      for (const [bpm, division] of [
        [90, 1],
        [120, 2],
        [137, 2],
        [180, 4],
      ]) {
        const step = 60 / bpm / division;
        const { audio, starts } = straight(rate, 48, step, mode);
        const detector = new Detector(rate);
        detector.setStep(step);
        const hits = [];
        for (let i = 0; i < audio.length; i++) {
          const hit = detector.push(audio[i], i, 10 ** (-50 / 20));
          if (hit !== undefined) hits.push(hit);
        }
        const result = errors(starts, hits, rate);
        if (['repeat', 'picked', 'mute'].includes(mode)) {
          require('node:assert/strict').ok(result.within1 === starts.length && result.extra === 0);
        }
        total.push({ bpm, division, ...result });
      }
      console.log(
        mode,
        rate,
        JSON.stringify(total, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v)),
      );
    }
  }
}
