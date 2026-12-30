const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const estimate = require('./inference');
const gate = require('./gate.json');
const onset = require('./onset.json');

for (const rate of [44100, 48000]) {
  const size = 2 * (Math.ceil(rate * 0.02) + 3);
  const x = new Float32Array(size);
  const mid = size / 2;
  for (let i = mid; i < size; i++) {
    const t = (i - mid) / rate;
    x[i] = 0.2 * Math.sin(2 * Math.PI * 110 * t) * (1 - Math.exp(-t / 0.004));
  }
  const result = estimate(x, rate, gate, onset);
  assert.ok(Math.abs(result.offset) < 0.002, JSON.stringify(result));
  assert.ok(['DI', 'CNN'].includes(result.method));
}

let worker;
const hits = [];
const round = {};
const scope = {
  session: round,
  $: () => ({}),
  onAttack: (t) => hits.push(t),
  setTimeout,
  clearTimeout,
  Worker: class {
    constructor() {
      worker = this;
    }
    postMessage() {}
    terminate() {}
  },
};
vm.runInNewContext(fs.readFileSync(require.resolve('../hybrid'), 'utf8'), scope);
const handler = scope.startHybrid(round, 48000);
const hit = (attack) => handler.accept({ attack, samples: new Float32Array(1926) });
hit(1); // Still loading
worker.onmessage({ data: { ready: true } });
hit(2);
hit(3);
hit(4);
worker.onmessage({ data: { offset: 0.003 } });
worker.onerror();
hit(5);
assert.deepEqual(hits, [1, 2.003, 3, 4, 5]);
assert.equal(handler.waiting(), false);
handler.close();
console.log('Hybrid inference and fallback tests passed');
