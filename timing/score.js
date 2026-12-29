// One slot per target. Keep the nearest attack, count duplicates as extras.
class Round {
  constructor({ start, bpm, division, bars, delay }) {
    this.start = start;
    this.delay = delay / 1000;
    this.step = 60 / bpm / division;
    this.window = Math.min(0.13, this.step / 2);
    this.slots = Array(4 * bars * division).fill(null);
    this.extra = 0;
    this.intervals = [];
    this.end = start + this.step * this.slots.length + this.delay;
  }
  // Keep the raw spacing independent of nearest-slot matching.
  record(time) {
    const previous = this.previous;
    this.previous = time;
    if (previous === undefined) return;
    const dt = time - previous;
    const error = Math.abs(dt - this.step) < this.step / 2 ? (dt - this.step) * 1000 : null;
    this.intervals.push(error);
    return error;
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
  const good = delays.filter((d) => Math.abs(d - median) <= 9);
  if (good.length < 4) return null;
  const avg = average(good);
  return {
    ms: Math.round(median),
    count: good.length,
    jitter: Math.sqrt(average(good.map((d) => (d - avg) ** 2))),
  };
}

const average = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
function rhythm(intervals) {
  const valid = intervals.filter((v) => v !== null);
  const reliable = valid.length >= 4 && valid.length >= intervals.length * 0.75;
  const error = reliable ? average(valid.map(Math.abs)) : null;
  // Compare complete pairs so a long-short pattern doesn't masquerade as drift.
  const pairs = [];
  for (let i = 1; i < intervals.length; i += 2) {
    const a = intervals[i - 1],
      b = intervals[i];
    if (a !== null && b !== null) pairs.push([a, b]);
  }
  const half = Math.floor(pairs.length / 2);
  const drift =
    reliable && half >= 2
      ? average(pairs.slice(-half).flat()) - average(pairs.slice(0, half).flat())
      : null;
  // A missed pick could invert the parity of all subsequent intervals.
  const swing =
    pairs.length >= 4 && intervals.length === valid.length
      ? Math.abs(average(pairs.map(([a, b]) => a - b)))
      : null;
  return { count: valid.length, error, drift, swing };
}
if (typeof module !== 'undefined') module.exports = { Round, estimateDelay, rhythm };
