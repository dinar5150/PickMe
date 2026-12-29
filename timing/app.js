const media = navigator.mediaDevices;
let ctx,
  master,
  worklet,
  source,
  stream,
  session,
  profile = 'di',
  pending = false;
let attacks = 0,
  channelCount = 0,
  request = 0;
const scheduled = new Set();
const val = (id) => Number($(id).value);
const format = (ms) =>
  ms === null ? '—' : (Math.round(ms) > 0 ? '+' : '') + Math.round(ms) + ' мс';
const bounded = (id, fallback) => {
  const el = $(id);
  const num =
    el.value === '' ? fallback : Math.max(+el.min, Math.min(+el.max, Math.round(el.value)));
  el.value = num;
  return num;
};

function controls() {
  const connected = !!stream,
    busy = !!session || pending;
  for (const id of ['device', 'channel', 'division', 'bars', 'bpmInput', 'delay', 'threshold'])
    $(id).disabled = busy;
  document.querySelectorAll('[data-profile]').forEach((b) => (b.disabled = busy));
  $('calibrate').disabled = !connected || busy;
  $('disconnect').hidden = !connected;
  $('demo').disabled = busy || connected;
  $('play').disabled = pending;
  $('play').innerHTML =
    icon(session ? 'pause' : 'play') +
    (session ? 'Стоп' : pending ? 'Подключение…' : connected ? 'Начать' : 'Подключить');
}
function message(status, text) {
  $('status').textContent = status;
  $('advice').textContent = text;
}
function resetDelay() {
  $('delay').value = 0;
  $('calInfo').textContent = 'Без поправки на задержку ориентируйтесь на разброс ударов.';
}
function configure() {
  const threshold = val('threshold');
  $('db').textContent = threshold + ' дБ';
  $('threshold').style.setProperty('--pos', (threshold + 65) * 2 + '%');
  $('meterBar').querySelector('b').style.left = ((threshold + 75) / 75) * 100 + '%';
  worklet?.port.postMessage({ threshold, channel: val('channel'), processed: profile === 'vst' });
}
function updateLevel(peak) {
  const db = 20 * Math.log10(Math.max(peak, 0.00001));
  const fill = $('meterBar').querySelector('i');
  fill.style.width = Math.max(0, Math.min(100, ((db + 75) / 75) * 100)) + '%';
  fill.style.background = peak > 0.98 ? '#ef715e' : '';
  $('level').textContent =
    peak > 0.98 ? 'Перегруз' : db < -75 ? 'Нет сигнала' : Math.round(db) + ' дБFS';
}
async function audio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.connect(ctx.destination);
    master.gain.value = val('volume') / 100;
    ctx.onstatechange = () => {
      if (ctx.state !== 'running' && session) stop('Звук прерван. Запустите подход заново.');
    };
  }
  await ctx.resume();
  if (!worklet) {
    await ctx.audioWorklet.addModule('timing/detector.js');
    worklet = new AudioWorkletNode(ctx, 'pick-detector', { outputChannelCount: [1] });
    worklet.connect(ctx.destination);
    worklet.port.onmessage = ({ data }) => {
      if (data.attack !== undefined) onAttack(data.attack);
      else {
        updateLevel(data.peak);
        if (stream && data.channels && channelCount !== data.channels) {
          channelCount = data.channels;
          $('channel').options[1].disabled = channelCount < 2;
          if (channelCount < 2) {
            $('channel').value = '0';
            configure();
          }
        }
        if (session) progress(data.time);
      }
    };
    configure();
  }
}
async function devices() {
  if (!media?.enumerateDevices) return;
  try {
    const list = (await media.enumerateDevices()).filter(
      (d) => d.kind === 'audioinput' && d.deviceId,
    );
    const old = stream?.getAudioTracks()[0]?.getSettings().deviceId || $('device').value;
    $('device').replaceChildren(new Option('По умолчанию', ''));
    list
      .filter((d) => d.deviceId !== 'default')
      .forEach((d, i) => $('device').add(new Option(d.label || 'Вход ' + (i + 1), d.deviceId)));
    if (Array.from($('device').options).some((o) => o.value === old)) $('device').value = old;
  } catch {
    /* Device names may be hidden until permission is granted. */
  }
}
function idle() {
  if (!session && !stream && ctx?.state === 'running') ctx.suspend().catch(() => {});
}
function release() {
  request++;
  pending = false;
  source?.disconnect();
  source = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  channelCount = 0;
  attacks = 0;
  $('detected').textContent = 'Атак · 0';
  $('channel').options[1].disabled = false;
  updateLevel(0);
  controls();
  idle();
}
async function connect() {
  const id = ++request;
  pending = true;
  controls();
  message('Доступ к входу', 'Разрешите браузеру доступ к микрофону, затем выберите вход карты.');
  try {
    if (!media?.getUserMedia || !window.AudioWorkletNode) throw Error('unsupported');
    await audio();
    if (request !== id) {
      idle();
      return;
    }
    const device = $('device').value;
    const input = await media.getUserMedia({
      audio: {
        ...(device ? { deviceId: { exact: device } } : {}),
        channelCount: { ideal: 2 },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    if (request !== id) {
      input.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = input;
    stream.getAudioTracks()[0].onended = () => {
      stop('Вход отключён.');
      release();
      resetDelay();
    };
    source = ctx.createMediaStreamSource(stream);
    source.connect(worklet);
    await devices();
    if (id !== request) return;
    message(
      'Проверка входа',
      'Сыграйте пару нот. Счётчик атак должен расти. Затем нажмите «Начать» и молчите один такт.',
    );
  } catch (err) {
    if (id !== request) return;
    release();
    message(
      'Нет доступа',
      err.name === 'NotAllowedError'
        ? 'Разрешите микрофон в настройках сайта и попробуйте ещё раз.'
        : err.message === 'unsupported'
          ? 'Откройте сайт через HTTPS в современном браузере.'
          : 'Вход недоступен. Проверьте драйвер, доступ из DAW и выбранное устройство.',
    );
  } finally {
    pending = false;
    controls();
  }
}

// All click times and detected attacks share the AudioContext clock.
function click(at, accent = false, synthetic = false) {
  const osc = ctx.createOscillator(),
    gain = ctx.createGain();
  osc.frequency.value = synthetic ? 185 : accent ? 1450 : 940;
  osc.type = synthetic ? 'sawtooth' : 'sine';
  gain.gain.setValueAtTime(synthetic ? 0.22 : accent ? 0.65 : 0.42, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + (synthetic ? 0.085 : 0.045));
  osc.connect(gain).connect(synthetic ? worklet : master);
  scheduled.add(osc);
  osc.onended = () => {
    scheduled.delete(osc);
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(at);
  osc.stop(at + 0.09);
}
function cancel() {
  for (const osc of scheduled) {
    osc.stop();
    osc.disconnect();
  }
  scheduled.clear();
}
function stop(text) {
  const current = session;
  session = null;
  cancel();
  if (current?.round) report(current, ctx.currentTime);
  if (current?.demo) {
    configure();
    $('detected').textContent = 'Атак · 0';
    attacks = 0;
  }
  $('beats')
    .querySelectorAll('i')
    .forEach((el) => el.classList.remove('on'));
  $('counter').textContent = '4/4';
  message(
    'Стоп',
    text ||
      (current?.demo
        ? 'Пример остановлен. Подключите свой вход.'
        : 'Подход остановлен. Нажмите «Начать» для новой попытки.'),
  );
  idle();
  controls();
}
async function run(kind) {
  if (session || pending) return;
  const demo = kind === 'demo',
    cal = kind === 'cal';
  if (!demo && !stream) return;
  if (!demo && (!val('volume') || val('channel') >= channelCount)) {
    message('Проверьте вход', 'Включите громкость клика и выберите доступный канал входа.');
    return;
  }
  pending = true;
  controls();
  const id = request;
  try {
    await audio();
  } catch {
    message(
      'Ошибка звука',
      'Не удалось запустить обработку звука. Используйте Chrome через HTTPS.',
    );
    return;
  } finally {
    pending = false;
    controls();
  }
  if (id !== request) return;
  const first = ctx.currentTime + 0.35;
  $('dots').replaceChildren();
  $('delta').textContent = '—';
  if (cal) {
    const clicks = [0, 0.73, 1.34, 2.18, 2.83, 3.63].map((t) => first + t);
    session = { clicks, hits: [], end: clicks.at(-1) + 0.52 };
    $('phase').textContent = 'Задержка тракта';
    message('Измерение', 'Не играйте. Шесть щелчков должны вернуться на выбранный вход.');
    clicks.forEach((t) => click(t, true));
  } else {
    const bpm = bounded('bpmInput', 90),
      division = val('division'),
      bars = demo ? 4 : val('bars');
    const delay = demo ? 0 : bounded('delay', 0);
    const beat = 60 / bpm;
    const round = new Round({ start: first + beat * 4, bpm, division, bars, delay });
    session = { round, demo, first, beat, bars, division, end: round.end, leaks: new Set() };
    if (demo) worklet.port.postMessage({ threshold: -40, channel: 0, processed: false });
    const label = demo ? 'Пример' : profile === 'di' ? 'Чистый вход' : 'После VST';
    $('source').textContent =
      label +
      ' · ' +
      bpm +
      ' BPM · ' +
      $('division').selectedOptions[0].textContent +
      (demo ? '' : delay ? ' · поправка ' + delay + ' мс' : ' · без поправки');
    $('phase').textContent = 'Приготовьтесь';
    $('history').hidden = false;
    $('plot').replaceChildren(...round.slots.map(() => document.createElement('i')));
    for (let i = 0; i < 4; i++) click(first + i * beat, i === 0);
    round.slots.forEach((_, i) => {
      const at = round.start + i * round.step;
      click(at, i % (division * 4) === 0);
      if (demo && i % 17 !== 10)
        click(at + Math.min(0.035, round.step * 0.29) * Math.sin(i * 1.76), false, true);
    });
    report(session, first);
    message(demo ? 'Пример' : 'Отсчёт', 'Слушайте четыре доли. Начните со следующего акцента.');
  }
  controls();
}
// Detect bleed during the count-in before grading the exercise.
function onAttack(at) {
  if (!stream && !session?.demo) return;
  $('detected').textContent = 'Атак · ' + ++attacks;
  const s = session;
  if (!s) return;
  if (s.clicks) {
    s.hits.push(at);
    return;
  }
  const r = s.round;
  if (at < r.start - r.window) {
    const beat = Math.floor((at - s.first) / s.beat);
    if (beat >= 0 && beat < 4) s.leaks.add(beat);
    if (s.leaks.size >= 3)
      stop(
        'На входе есть атаки во время отсчёта. Уберите клик и минус из входного канала и не играйте до конца отсчёта.',
      );
    return;
  }
  const ms = r.hit(at);
  if (ms === undefined) return;
  $('phase').textContent = Math.abs(ms) <= 25 ? 'В долю' : ms < 0 ? 'Раньше' : 'Позже';
  $('delta').innerHTML = (Math.round(ms) > 0 ? '+' : '') + Math.round(ms) + '<small>мс</small>';
  const dot = document.createElement('i');
  dot.style.left = Math.max(0, Math.min(100, 50 + ms / 2)) + '%';
  dot.classList.toggle('good', Math.abs(ms) <= 25);
  const dots = $('dots');
  dots.append(dot);
  if (dots.children.length > 8) dots.firstChild.remove();
  Array.from(dots.children)
    .reverse()
    .forEach((d, i) => (d.style.opacity = 1 / (1 + i)));
}
function report(s, time) {
  const r = s.round,
    stats = r.summary(time);
  $('accurate').textContent = stats.accurate + ' / ' + (stats.hits + stats.missed);
  $('mean').textContent = format(stats.mean);
  $('spread').textContent = stats.spread === null ? '—' : Math.round(stats.spread) + ' мс';
  $('missed').textContent = stats.missed;
  $('extra').textContent = stats.extra;
  r.slots.forEach((v, i) => {
    const el = $('plot').children[i];
    const missed = v === null && time >= r.start + r.delay + i * r.step + r.window;
    const state = v === null ? (missed ? '×' : '') : format(v);
    if (el.dataset.state === state) return;
    el.dataset.state = state;
    el.title = i + 1 + ' · ' + state;
    el.className = v === null ? 'miss' : '';
    el.textContent = missed ? '×' : '';
    if (v !== null) {
      el.style.setProperty('--y', Math.max(4, Math.min(96, 50 - v / 2)) + '%');
      el.style.setProperty('--color', Math.abs(v) <= 25 ? '#79ba39' : '#e79051');
    }
  });
  return stats;
}
function progress(now) {
  const s = session;
  if (s.clicks) {
    if (now < s.end) return;
    const result = estimateDelay(s.clicks, s.hits);
    stop();
    if (result === null) {
      message(
        'Нет замера',
        'Нет стабильного возврата. Проверьте loopback и порог. Предыдущая поправка сохранена.',
      );
      return;
    }
    $('delay').value = result;
    $('delta').textContent = result + ' мс';
    $('calInfo').textContent =
      'Измерено по возврату кликов. Проверьте, что путь совпадает с гитарным.';
    message('Измерено', 'Отключите возврат клика перед игрой.');
    return;
  }
  const r = s.round;
  const index = Math.floor((now - s.first) / s.beat);
  Array.from($('beats').children).forEach((el, i) =>
    el.classList.toggle('on', index >= 0 && index % 4 === i),
  );
  if (now < r.start) $('counter').textContent = 'Отсчёт · ' + Math.max(0, index + 1) + ' / 4';
  else {
    if (!s.started) {
      s.started = true;
      if ($('phase').textContent === 'Приготовьтесь') $('phase').textContent = 'Жду удар';
      message(
        s.demo ? 'Пример' : 'Игра',
        s.demo
          ? 'Тестовые импульсы проходят через тот же детектор.'
          : 'Один удар на каждый щелчок. Следите за разбросом.',
      );
    }
    $('counter').textContent = 'Такт ' + Math.min(s.bars, Math.floor(index / 4)) + ' / ' + s.bars;
  }
  const stats = report(s, now);
  if (now < s.end + 0.06) return;
  stop();
  const hint =
    stats.hits === 0
      ? 'Нет совпадений. Проверьте канал и порог входа.'
      : stats.missed > stats.hits / 3
        ? 'Много пропусков. Проверьте сигнал и попробуйте медленнее.'
        : stats.extra > stats.hits / 4
          ? 'Много лишних атак. Увеличьте порог или проверьте, не попадает ли в сигнал эхо.'
          : stats.spread > 25
            ? 'Попробуйте снизить темп на 5 BPM и выровнять удары.'
            : Math.abs(stats.mean) > 25
              ? 'Разброс небольшой, но есть смещение. Проверьте задержку тракта.'
              : 'Ровный темп. Попробуйте добавить 5 BPM.';
  message(
    s.demo ? 'Пример завершён' : 'Готово',
    s.demo ? 'Теперь подключите свой вход и сыграйте самостоятельно.' : hint,
  );
}
$('play').onclick = () => (session ? stop() : stream ? run('live') : connect());
$('disconnect').onclick = () => {
  stop('Вход отключён.');
  release();
  resetDelay();
};
$('device').onchange = () => {
  const reopen = !!stream;
  release();
  resetDelay();
  if (reopen) connect();
};
$('channel').onchange = () => {
  configure();
  resetDelay();
  attacks = 0;
  $('detected').textContent = 'Атак · 0';
};
$('demo').onclick = () => run('demo');
$('calibrate').onclick = () => run('cal');
$('threshold').oninput = configure;
$('delay').onchange = () => {
  const value = bounded('delay', 0);
  $('calInfo').textContent = value
    ? 'Ручная поправка вычитается из времени каждой атаки.'
    : 'Без поправки на задержку ориентируйтесь на разброс ударов.';
};
$('bpmInput').onchange = () => bounded('bpmInput', 90);
document.querySelectorAll('[data-profile]').forEach(
  (button) =>
    (button.onclick = () => {
      if (button.dataset.profile === profile) return;
      profile = button.dataset.profile;
      document
        .querySelectorAll('[data-profile]')
        .forEach((b) => b.setAttribute('aria-pressed', b === button));
      $('routeInfo').textContent =
        profile === 'di'
          ? 'Слушайте VST в DAW. Здесь выберите вход карты с гитарой без эффектов.'
          : 'Выберите loopback или виртуальный кабель с выходом VST. Только гитара, без клика и минуса.';
      resetDelay();
      configure();
    }),
);
let previousVolume = 65;
function volume(v) {
  if (v) previousVolume = v;
  $('volume').value = v;
  $('volume').style.setProperty('--pos', v + '%');
  $('mute').innerHTML = icon(v ? 'sound' : 'mute', 22);
  $('mute').ariaLabel = v ? 'Выключить звук' : 'Включить звук';
  if (master) master.gain.value = v / 100;
}
$('volume').oninput = () => volume(val('volume'));
$('mute').onclick = () => volume(val('volume') ? 0 : previousVolume);
window.addEventListener('pagehide', () => {
  if (session) stop('Подход завершён.');
  release();
  resetDelay();
  ctx?.suspend();
});
document.addEventListener('click', (e) => {
  if (e.detail > 0) e.target.closest('button')?.blur();
});
document.addEventListener('keydown', (e) => {
  if (
    e.code === 'Space' &&
    !e.repeat &&
    !e.target.closest('button,input,select,summary,a') &&
    (stream || session)
  ) {
    e.preventDefault();
    $('play').click();
  }
});
volume(val('volume'));
configure();
controls();
devices();
