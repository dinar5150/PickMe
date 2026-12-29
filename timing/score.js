// One slot per target. Keep the nearest attack, count duplicates as extras.
class Round {
  constructor({ start, bpm, division, bars, delay }) {
    this.start = start;
    this.delay = delay / 1000;
    this.step = 60 / bpm / division;
    this.window = Math.min(0.13, this.step / 2);
    this.slots = Array(4 * bars * division).fill(null);
    this.extra = 0;
    this.end = start + this.step * this.slots.length + this.delay;
  }
  hit(time) {
    const t = time - this.start - this.delay;
    const i = Math.round(t / this.step);
    if (i < 0 || i >= this.slots.length) return;
    const error = t - i * this.step;
    if (Math.abs(error) > this.window) {
      this.extra++;
      return;
    }
    const ms = error * 1000;
    if (this.slots[i] !== null) {
      this.extra++;
      if (Math.abs(this.slots[i]) <= Math.abs(ms)) return;
    }
    this.slots[i] = ms;
    return ms;
  }
  summary(time) {
    const values = this.slots.filter((v) => v !== null);
    const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const spread =
      values.length > 1
        ? Math.sqrt(values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length)
        : null;
    const missed = this.slots.filter(
      (v, i) => v === null && time >= this.start + this.delay + i * this.step + this.window,
    ).length;
    return {
      hits: values.length,
      accurate: values.filter((v) => Math.abs(v) <= 25).length,
      mean,
      spread,
      missed,
      extra: this.extra,
    };
  }
}

// Irregular spacing avoids confusing a steady rhythm with the calibration clicks.
function estimateDelay(clicks, hits) {
  const delays = [];
  for (const click of clicks) {
    const matches = hits.filter((t) => t >= click && t <= click + 0.4);
    if (matches.length === 1) delays.push((matches[0] - click) * 1000);
  }
  delays.sort((a, b) => a - b);
  const median = delays[Math.floor(delays.length / 2)];
  return delays.filter((d) => Math.abs(d - median) <= 9).length >= 4 ? Math.round(median) : null;
}
if (typeof module !== 'undefined') module.exports = { Round, estimateDelay };
