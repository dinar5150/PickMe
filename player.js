// A worker refreshes a rolling Web Audio queue, independently of animation frames.
function createPlayer(settings, { onUpdate, onFrame, onError }) {
  const lookahead = 10;
  let clickBus,
    cueBus,
    ctx,
    master,
    worker,
    interval,
    anchor,
    offset = 0,
    queued = 0,
    playing = false,
    frame,
    clockBase;
  const nodes = new Map();
  function tone(at, freq, level, duration, bus = clickBus) {
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(bus);
    nodes.set(osc, at);
    osc.onended = () => {
      nodes.delete(osc);
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(at);
    osc.stop(at + duration);
  }
  function cancel() {
    for (const osc of nodes.keys()) {
      osc.stop();
      osc.disconnect();
    }
    nodes.clear();
  }
  function sound(t, kind, rest) {
    const at = clockBase + t;
    if (kind === 'cue') {
      tone(at, rest ? 980 : 740, 0.42, 0.18, cueBus);
      tone(at + 0.09, rest ? 740 : 980, 0.42, 0.18, cueBus);
    } else if (kind === 'sub') tone(at, 620, 0.32, 0.022);
    else if (kind === 'beat') tone(at, 920, 0.65, 0.045);
    else tone(at, 1320, 0.94, 0.055);
  }
  const elapsed = () => (playing ? Math.max(offset, (Date.now() - anchor) / 1000) : offset);
  function tick() {
    if (!playing) return;
    const t = elapsed();
    if (ctx.state === 'running') {
      if (Math.abs(ctx.currentTime - t - clockBase) > 0.15) {
        cancel();
        clockBase = ctx.currentTime - t;
        queued = t;
      }
      if (queued - t < lookahead / 2) {
        events(settings, Math.max(queued, t), t + lookahead, sound);
        queued = t + lookahead;
      }
    }
    onUpdate();
  }
  function start() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.connect(ctx.destination);
      clickBus = ctx.createGain();
      cueBus = ctx.createGain();
      clickBus.connect(master);
      cueBus.connect(master);
      clickBus.gain.value = settings.clickLevel / 100;
      cueBus.gain.value = settings.cueLevel / 100;
      ctx.onstatechange = () => {
        if (playing && ctx.state !== 'running') pause();
        else tick();
      };
    }
    master.gain.value = settings.volume / 100;
    ctx.resume().catch(() => {
      pause();
      onError('Проверьте аудиовыход');
    });
    playing = true;
    anchor = Date.now() - offset * 1000 + 45;
    clockBase = ctx.currentTime - offset + 0.045;
    queued = offset;
    events(settings, offset, offset + lookahead, sound);
    queued += lookahead;
    try {
      const url = URL.createObjectURL(
        new Blob(['setInterval(()=>postMessage(0),200)'], { type: 'text/javascript' }),
      );
      worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = tick;
      worker.onerror = () => {
        worker?.terminate();
        if (playing) interval = setInterval(tick, 200);
      };
    } catch {
      interval = setInterval(tick, 200);
    }
    tick();
    animate();
  }
  function pause() {
    offset = elapsed();
    playing = false;
    worker?.terminate();
    worker = null;
    clearInterval(interval);
    cancelAnimationFrame(frame);
    cancel();
    onUpdate();
  }
  function reset() {
    pause();
    offset = 0;
    onUpdate();
  }
  function toggle() {
    playing ? pause() : start();
  }

  function animate() {
    if (!playing) return;
    onFrame(position(settings, elapsed()));
    frame = requestAnimationFrame(animate);
  }
  function skip() {
    const resume = playing;
    pause();
    const next = position(settings, offset).end;
    if (isFinite(next)) offset = next;
    resume ? start() : onUpdate();
  }
  function setLevel(key, v) {
    if (ctx) ({ volume: master, clickLevel: clickBus, cueLevel: cueBus })[key].gain.value = v / 100;
  }
  return {
    elapsed,
    tick,
    start,
    pause,
    reset,
    toggle,
    skip,
    setLevel,
    get playing() {
      return playing;
    },
  };
}
