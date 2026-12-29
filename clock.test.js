const assert = require('node:assert/strict');
const { events, position } = require('./clock');
const c = {
  mode: 'interval',
  work: 180,
  rest: 120,
  click: true,
  auto: true,
  cue: true,
  meter: '4/4',
  division: 1,
  bpm: 120,
  loud: 2,
  quiet: 2,
  target: 128,
  step: 5,
  bars: 2,
};
function collect(from, to) {
  const out = [];
  events(c, from, to, (...args) => out.push(args));
  return out;
}
assert.equal(position(c, 180).rest, true);
assert.equal(position(c, 3050).cycle, 11);
assert.deepEqual(collect(179.9, 300.2), [
  [180, 'cue', true],
  [300, 'cue', false],
  [300, 'accent'],
]);
c.rest = 0;
assert.equal(position(c, 180).cycle, 2);
c.mode = 'gap';
assert.deepEqual(collect(4, 8), []);
assert.equal(collect(8, 9).length, 2);
c.mode = 'speed';
assert.equal(position(c, 4).bpm, 125);
assert.equal(position(c, 8).bpm, 128);
assert.equal(position(c, 400).bpm, 128);
c.mode = 'classic';
for (const d of [1, 2, 3, 4, 6]) {
  c.division = d;
  assert.equal(collect(0, 2).length, 4 * d);
}
for (const mode of ['classic', 'gap', 'interval', 'speed']) {
  Object.assign(c, { mode, meter: '7/8', bpm: 97, rest: 1, work: 3 });
  const all = collect(0, 58);
  const split = Array.from({ length: 58 }, (_, i) => collect(i, i + 1)).flat();
  assert.deepEqual(all, split);
}
console.log('Timing tests passed');
