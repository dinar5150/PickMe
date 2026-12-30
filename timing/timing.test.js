const assert = require('node:assert/strict');
const Detector = require('./detector');
const { Round, estimateDelay, rhythm, stability } = require('./score');

function checkSignal(rate, spacing) {
  const detector = new Detector(rate);
  let seed = 41;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const times = Array.from({ length: 16 }, (_, i) => 0.3 + i * spacing + 0.008 * Math.sin(i));
  const hits = [];
  let pick = -1;
  for (let i = 0; i < rate * (times.at(-1) + 0.3); i++) {
    const now = i / rate;
    if (now >= times[pick + 1]) pick++;
    let x = 0.001 * noise();
    if (pick >= 0) {
      const t = now - times[pick],
        phase = t * 2 * Math.PI * 110;
      const ring = Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.17 * Math.sin(5 * phase);
      x += (0.16 + (pick % 3) * 0.045) * (Math.exp(-t * 15) * ring + noise() * Math.exp(-t * 410));
    }

    const attack = detector.push(x, i, 0.01);
    if (attack !== undefined) hits.push(attack / rate);
  }
  assert.equal(hits.length, times.length);
  times.forEach((t, i) => assert.ok(Math.abs(t - hits[i]) < 0.003));
}
for (const rate of [44100, 48000])
  for (const spacing of [0.25, 0.125, 0.09]) checkSignal(rate, spacing);
// Repeated notes at nearly constant loudness, or one sustained note followed by a mute.
function checkRinging(rate, frequency, repeat) {
  const detector = new Detector(rate);
  const hits = [];
  for (let frame = 0; frame < rate * 4; frame++) {
    const elapsed = frame / rate;
    const t = repeat ? elapsed % 0.25 : elapsed;
    const phase = 2 * Math.PI * frequency * t + (repeat ? 0 : frequency * 0.003 * Math.sin(32 * t));
    const wave = Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.17 * Math.sin(5 * phase);
    const sample = !repeat && elapsed > 2.8 ? 0 : 0.1 * Math.exp(-t * 0.5) * wave;
    const at = detector.push(sample, frame, 0.01);
    if (at !== undefined) hits.push(at / rate);
  }
  assert.equal(hits.length, repeat ? 16 : 1, JSON.stringify({ rate, frequency, repeat, hits }));
  hits.forEach((time, i) => assert.ok(Math.abs(time - i * 0.25) < 0.004));
}
for (const rate of [44100, 48000]) {
  for (const frequency of [82.41, 110, 329.63]) {
    checkRinging(rate, frequency, true);
    checkRinging(rate, frequency, false);
  }
}

// A quiet re-pick can be more than 12 dB below the ringing note.
for (const rate of [44100, 48000]) {
  for (const frequency of [82.41, 220, 329.63]) {
    const detector = new Detector(rate);
    const hits = [];
    for (let frame = 0; frame < rate * 2; frame++) {
      const elapsed = frame / rate;
      const phase = 2 * Math.PI * frequency * (elapsed % 0.25);
      const level = Math.floor(elapsed * 4) % 2 ? 0.03 : 0.13;
      const wave = Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.17 * Math.sin(5 * phase);
      const onset = detector.push(level * wave, frame, 0.01);
      if (onset !== undefined) hits.push(onset / rate);
    }
    assert.equal(hits.length, 8);
    hits.forEach((time, i) => assert.ok(Math.abs(time - i * 0.25) < 0.004));
  }
}

// Pick contact before an isolated note should not become an early hit.
// In a run at 180 BPM, an early sixteenth can be less than 55 ms away.
function checkPickTiming(rate, times, contact) {
  const detector = new Detector(rate);
  detector.setStep(60 / 180 / 4);
  const hits = [];
  for (let frame = 0; frame < rate; frame++) {
    let sample = 0;
    for (const time of times) {
      const age = frame / rate - time;
      if (age >= 0) sample += 0.15 * Math.sin(2 * Math.PI * 660 * age) * Math.exp(-age * 55);
      if (contact && age >= -0.032 && age < 0) {
        const touch = age + 0.032;
        sample += 0.006 * Math.sin(2 * Math.PI * 300 * touch) * Math.exp(-touch * 140);
      }
    }
    const at = detector.push(sample, frame, 0.00316);
    if (at !== undefined) hits.push({ time: at / rate, lag: (frame - at) / rate });
  }
  assert.equal(hits.length, times.length);
  hits.forEach(({ time, lag }, i) => {
    assert.ok(Math.abs(time - times[i]) < 0.003);
    if (i && !contact) assert.ok(lag < 0.04);
  });
  detector.setStep();
  assert.equal(detector.lockout, Math.round(rate * 0.055));
}
for (const rate of [44100, 48000]) {
  checkPickTiming(rate, [0.2, 0.7], true);
  checkPickTiming(rate, [0.2, 0.25, 0.365, 0.448, 0.531, 0.615], false);
}

// Sweep an attack across FFT hop boundaries. The acoustic onset is known in
// samples and deliberately unrelated to any click grid.
function checkOnsetPrecision(rate) {
  const hop = Math.round(rate * 0.002);
  const errors = [];
  for (let shift = 0; shift < hop; shift += 7) {
    const detector = new Detector(rate);
    const start = Math.round(rate * 0.084) + shift;
    const hits = [];
    for (let i = 0; i < start + rate * 0.12; i++) {
      const t = (i - start) / rate;
      const phase = 2 * Math.PI * 110 * t;
      const x =
        t < 0
          ? 0
          : 0.13 *
            (Math.sin(phase) +
              0.23 * Math.sin(3 * phase) +
              0.18 * Math.sin(6 * phase) +
              0.06 * Math.sin(11 * phase));
      const hit = detector.push(x, i, 0.00316);
      if (hit !== undefined) hits.push(hit);
    }
    assert.equal(hits.length, 1);
    errors.push((hits[0] - start) / rate);
  }
  assert.ok(Math.max(...errors.map(Math.abs)) < 0.0004);
  assert.ok(Math.max(...errors) - Math.min(...errors) < 0.0002);
}
for (const rate of [44100, 48000, 96000]) checkOnsetPrecision(rate);

// A sharp cutoff must not replace the onset within the peak search window.
for (const rate of [44100, 48000]) {
  const detector = new Detector(rate);
  const hits = [];
  for (let frame = 0; frame < rate * 2; frame++) {
    const t = (frame / rate) % (1 / 3);
    const at = detector.push(t < 0.04 ? Math.sin(440 * t * 2 * Math.PI) : 0, frame, 0.005);
    if (at !== undefined) hits.push(at / rate);
  }
  assert.equal(hits.length, 6);
  hits.forEach((time, i) => assert.ok(Math.abs(time - i / 3) < 0.004));
}
const round = new Round({ start: 2, bpm: 120, division: 2, bars: 1, delay: 60 });
[2.075, 2.305, 2.315, 2.815].forEach((t) => round.hit(t));
const summary = round.summary(round.end);
assert.equal(summary.hits, 3);
assert.equal(summary.extra, 1);
assert.equal(summary.missed, 5);
assert.equal(summary.accurate, 3);
assert.equal(Math.round(summary.mean), 5);
assert.equal(Math.round(summary.spread), 8);
const clicks = [0.4, 1, 1.8, 2.5, 3.2, 4];
assert.equal(
  estimateDelay(
    clicks,
    clicks.map((t, i) => t + (i === 0 ? 0.34 : 0.045)),
  ).ms,
  45,
);
assert.equal(estimateDelay(clicks, []), null);
assert.equal(estimateDelay(clicks, [0.51, 1.3, 1.95, 2.54]), null);
const { latencyHint, noiseThreshold } = require('./calibration');
assert.equal(noiseThreshold(Array(30).fill(0.001).concat(0.5)), -48);
for (const v of [0, 0.9]) assert.equal(noiseThreshold([v]), null);
const ctx = { baseLatency: 0.006, outputLatency: 0.02 };
assert.equal(latencyHint(ctx, {}).ms, null);
assert.equal(latencyHint(ctx, { latency: 0.014 }).ms, 40);
for (const shift of [0, 0.08, 0.23]) {
  const r = new Round({ start: 0, bpm: 120, division: 2, bars: 2, delay: 0 });
  for (let i = 0; i < 16; i++) r.record(i * 0.25 + shift);
  assert.ok(rhythm(r.intervals).error < 1e-6);
}
assert.equal(rhythm([1, 2, 3]).error, null);
assert.equal(rhythm([5, -5, 5, -5, 5, -5, 5, -5]).swing, 10);
assert.equal(rhythm([0, 0, 0, 0, -12, -12, -12, -12]).drift, -12);
assert.equal(rhythm([0, 0, 0, null, 0, 0, 0, 0, 0]).swing, null);

for (const rate of [44100, 48000]) {
  const detector = new Detector(rate);
  const hits = [];
  for (let i = 0; i < rate * 0.6; i++) {
    const t = i / rate - 0.1;
    const ring = t < 0 ? 0 : 0.1 * Math.sin(2 * Math.PI * 82.41 * t);
    const overtone =
      t > 0.2 ? 0.006 * Math.sin(2 * Math.PI * 3100 * t) * Math.exp(-250 * (t - 0.2)) : 0;
    const hit = detector.push(ring + overtone, i, 0.003);
    if (hit !== undefined) hits.push(hit / rate);
  }
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0] - 0.1) < 0.002);
}
{
  const preview = new Round({ start: 0, bpm: 120, division: 1, bars: 4, delay: 0 });
  [0, 0.52, 1, 1.52, 2].forEach((t) => preview.record(t));
  const recent = preview.recentError(false);
  assert.equal(Math.round(recent.error), 20);
  assert.equal(Math.round(recent.last), -20);
  assert.equal(recent.count, 4);
  preview.record(3);
  assert.equal(preview.recentError(false), null);
  preview.hit(0.04);
  preview.hit(0.48);
  preview.hit(0.51);
  assert.equal(preview.recentError(true).count, 2);
  assert.equal(Math.round(preview.recentError(true).error), 25);
  preview.hit(1.51);
  assert.equal(preview.recentError(true).count, 1);
}
{
  const ticks = Array.from({ length: 40 }, (_, i) => i / 2);
  const hits = ticks.map((t, i) => t + 0.07 + (i === 10 ? 0.022 : i >= 32 ? 0.004 : 0));
  const result = stability(ticks, hits);
  assert.equal(Math.round(result.initial), 70);
  assert.equal(Math.round(result.drift), 4);
  assert.equal(Math.round(result.max), 22);
  assert.equal(Math.round(result.p95), 4);
  assert.equal(result.within, 23);
  assert.equal(stability(ticks, hits.slice(1)), null);
  assert.equal(stability(ticks, [...hits, 0.12]), null);
}
console.log('Attack, timing and calibration tests passed');
