const assert = require('node:assert/strict');
const Detector = require('./detector');
const { Round, estimateDelay } = require('./score');

function checkSignal(rate, wet, spacing) {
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
    if (wet) x = 0.3 * Math.tanh(x * 18);
    const attack = detector.push(x, i, 0.01, wet);
    if (attack !== undefined) hits.push(attack / rate);
  }
  assert.equal(hits.length, times.length);
  times.forEach((t, i) => assert.ok(Math.abs(t - hits[i]) < 0.003));
}
for (const rate of [44100, 48000])
  for (const wet of [false, true])
    for (const spacing of [0.25, 0.125, 0.09]) checkSignal(rate, wet, spacing);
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
  ),
  45,
);
assert.equal(estimateDelay(clicks, []), null);
assert.equal(estimateDelay(clicks, [0.51, 1.3, 1.95, 2.54]), null);
console.log('Attack, timing and calibration tests passed');
