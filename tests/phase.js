const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Detector = require('../timing/detector');

// First 120 ms of FreePats FSBS Electric Guitar Direct, bridge/E2_s1_01.flac.
// 48 kHz mono, signed 16-bit LE, normalized. CC0 1.0, September 2022.
// https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html#FSBS_Direct
const pcm = fs.readFileSync(path.join(__dirname, 'fixtures/e2.s16le'));
const rate = 48000;
const hop = Math.round(0.002 * rate);
const threshold = 10 ** (-50 / 20);
for (const gain of [0.04, 0.1, 0.2]) {
  const offsets = [];
  for (let shift = 0; shift < hop; shift++) {
    const detector = new Detector(rate);
    const start = 4800 + shift;
    const hits = [];
    for (let i = 0; i < start + pcm.length / 2; i++) {
      const sample = i < start ? 0 : (gain * pcm.readInt16LE(2 * (i - start))) / 32000;
      const t = detector.push(sample, i, threshold);
      if (t !== undefined) hits.push(t - start);
    }
    assert.equal(hits.length, 1);
    offsets.push(hits[0]);
  }
  const span = Math.max(...offsets) - Math.min(...offsets);
  console.log('E2 gain', gain, 'spread in samples', span);
  assert.ok(span <= rate / 1000, 'Moving a DI note across one FFT hop changed its time by >1 ms');
}
