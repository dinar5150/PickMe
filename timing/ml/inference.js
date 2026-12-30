// 24 ms at 48 kHz. Each bin covers 12 samples.
function localize(x, t, model) {
  const keep = { time: t, mass: 0, applied: false };
  if (t < 578 || t + 576 > x.length) return keep;
  let f = Array.from({ length: 3 }, () => new Float64Array(96));
  for (let j = 0; j < 96; j++) {
    for (let i = t - 576 + 12 * j; i < t - 564 + 12 * j; i++) {
      const a = x[i],
        b = x[i - 1],
        c = x[i - 2];
      f[0][j] += a * a;
      f[1][j] += (a - b) ** 2;
      f[2][j] += (a - 2 * b + c) ** 2;
    }
  }
  for (const row of f) {
    const logs = row.map((v) => Math.log(v / 12 + 1e-11));
    const mean = logs.reduce((a, b) => a + b) / 96;
    row.set(logs.map((v) => (v - mean) / 3));
  }
  for (let layer = 0; layer < 6; layer += 2) {
    f = model[layer].map((filter, k) => {
      const y = new Float64Array(96).fill(model[layer + 1][k]);
      for (let c = 0; c < f.length; c++) {
        const w = filter[c],
          src = f[c];
        for (let l = 0; l < 7; l++) {
          const a = w[l];
          for (let j = Math.max(0, 3 - l); j < Math.min(96, 99 - l); j++)
            y[j] += a * src[j + l - 3];
        }
      }
      return layer === 4 ? y : y.map((v) => Math.max(0, v));
    });
  }
  const logits = f[0].slice(16, 80),
    peak = Math.max(...logits);
  const p = logits.map((v) => Math.exp(v - peak)),
    sum = p.reduce((a, b) => a + b);
  const k = p.indexOf(1);
  const mass = p.reduce((s, v, i) => s + (Math.abs(i - k) <= 3 ? v : 0), 0) / sum;
  const delta = (k - 32) * 12 + 6;
  // Only accept concentrated predictions away from the search boundary.
  const applied = mass >= 0.8 && Math.abs(delta) <= 288;
  return { time: applied ? t + delta : t, mass, applied };
}
function refine(x, t, rate) {
  const w = Math.round(rate * 0.0005),
    start = t - 15 * w;
  if (start < 1 || t + 30 * w > x.length) return t;
  const energy = new Float64Array(44 * w + 1);
  let sum = 0,
    peak = 0;
  for (let i = start; i < t + 30 * w; i++) {
    sum += (x[i] - x[i - 1]) ** 2;
    if (i >= start + w) sum -= (x[i - w] - x[i - w - 1]) ** 2;
    if (i >= start + w - 1) {
      energy[i - start - w + 1] = sum;
      peak = Math.max(peak, sum);
    }
  }
  const bg = energy.slice(0, 6 * w).sort();
  const floor = (bg[3 * w] + bg[3 * w - 1]) / 2;
  if (peak <= floor * 12) return t;
  return start + energy.findIndex((e) => e > floor + 0.08 * (peak - floor)) + Math.floor(w / 2);
}
function hybrid(x, t, model) {
  const net = localize(x, t, model);
  let power = 0,
    background = 0,
    slope = 0,
    curve = 0;
  if (t < 578 || t + 576 > x.length) return { ...net, time: t, method: 'DSP' };
  for (let i = t - 576; i < t + 576; i++) {
    if (i < t - 336) background += x[i] ** 2;
    if (i >= t) {
      power += x[i] ** 2;
      slope += (x[i] - x[i - 1]) ** 2;
      curve += (x[i] - 2 * x[i - 1] + x[i - 2]) ** 2;
    }
  }
  if (power > 240 * background) {
    if (curve < 0.03 * slope && net.applied) return { ...net, method: 'CNN' };
    const edge = refine(x, t, 48000);
    if (Math.abs(edge - t) <= 480) return { ...net, time: edge, method: 'DI' };
  }
  return { ...net, time: t, method: 'DSP' };
}
// Run after a candidate has 20 ms of future audio. No tempo or grid inputs.
function score(x, t, rate, [weights, bias, out, base]) {
  const w = Math.round(rate / 1000),
    f = new Float64Array(120);
  let sum = 0;
  for (let j = 0; j < 40; j++) {
    let power = 0,
      slope = 0,
      curve = 0;
    for (let i = t + (j - 20) * w; i < t + (j - 19) * w; i++) {
      const a = x[i] || 0,
        b = x[i - 1] || 0,
        c = x[i - 2] || 0;
      power += a * a;
      slope += (a - b) ** 2;
      curve += (a - 2 * b + c) ** 2;
    }
    for (const [k, v] of [power, slope, curve].entries()) {
      f[40 * k + j] = Math.log(1e-10 + v / w);
      sum += f[40 * k + j];
    }
  }
  let logit = base[0];
  for (let k = 0; k < bias.length; k++) {
    let h = bias[k];
    for (let j = 0; j < 120; j++) h += weights[k][j] * (f[j] - sum / 120);
    logit += Math.max(0, h) * out[0][k];
  }
  return 1 / (1 + Math.exp(-logit));
}
// The network expects 48 kHz. Keep the hardware clock and convert only this window.
function estimate(samples, rate, gate, onset) {
  const x =
    rate === 48000
      ? samples
      : Float32Array.from({ length: 1922 }, (_, i) => {
          const index = (samples.length >> 1) + ((i - 961) * rate) / 48000;
          const a = Math.floor(index);
          return samples[a] + (samples[a + 1] - samples[a]) * (index - a);
        });
  const mid = x.length >> 1;
  if (score(x, mid, 48000, gate.weights) < gate.cut) return { offset: 0, method: 'uncertain' };
  const { time, method } = hybrid(x, mid, onset);
  return { offset: (time - mid) / 48000, method };
}
if (typeof module !== 'undefined') module.exports = estimate;
