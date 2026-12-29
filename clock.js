// All times in seconds. Use the same timeline for screen and audio.
function position(c, t) {
  const beats = parseInt(c.meter, 10);
  let start = 0,
    end = Infinity,
    bpm = c.bpm,
    cycle = 1,
    rest = false;
  if (c.mode === 'interval') {
    const length = c.work + c.rest;
    cycle = Math.floor(t / length) + 1;
    start = (cycle - 1) * length;
    rest = t >= start + c.work;
    if (rest) start += c.work;
    end = start + (rest ? c.rest : c.work);
  }
  if (c.mode === 'speed') {
    while (bpm < c.target) {
      end = start + (c.bars * beats * 60) / bpm;
      if (t < end) break;
      start = end;
      bpm = Math.min(bpm + c.step, c.target);
      cycle++;
      end = Infinity;
    }
  }
  const period = 60 / bpm;
  const index = Math.floor((t - start) / period);
  const bar = Math.floor(index / beats);
  const silent = c.mode === 'gap' && bar % (c.loud + c.quiet) >= c.loud;
  return { start, end, cycle, rest, bpm, period, bar, silent, beat: index % beats, beats };
}

// Half-open scheduling windows. After a stall, skip all expired attacks.
function events(c, from, until, emit) {
  while (from < until) {
    const p = position(c, from);
    const stop = Math.min(until, p.end);
    if (c.mode === 'interval' && from === p.start && c.cue) emit(from, 'cue', p.rest);
    const unit = p.period / c.division;
    if (c.click && !(p.rest && c.auto)) {
      let n = Math.floor((from - p.start) / unit);
      if (p.start + n * unit < from) n++;
      for (; p.start + n * unit < stop; n++) {
        const bar = Math.floor(n / (c.division * p.beats));
        if (c.mode === 'gap' && bar % (c.loud + c.quiet) >= c.loud) continue;
        const accent = n % (p.beats * c.division) === 0;
        emit(p.start + n * unit, n % c.division ? 'sub' : accent ? 'accent' : 'beat');
      }
    }
    from = stop;
  }
}
if (typeof module !== 'undefined') module.exports = { position, events };
