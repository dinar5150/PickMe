const media = navigator.mediaDevices;
let ctx,
  master,
  worklet,
  source,
  stream,
  session,
  correction = 'none',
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
  for (const id of ['detectorMode', 'device', 'channel', 'division', 'bars', 'bpmInput', 'delay', 'threshold'])
    $(id).disabled = busy;
  for (const id of ['autoFloor', 'calibrate', 'checkLatency', 'autoDelay', 'delay'])
    $(id).disabled = !connected || busy;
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
function setDelay(kind, ms, info) {
  $('stabilityInfo').textContent = '';
  correction = kind;
  $('delay').value = ms;
  const labels = { none: 'Без поправки', browser: 'Оценка', manual: 'Вручную', measured: 'Замер' };
  $('mode').textContent = labels[kind] + (ms ? ' · ' + ms + ' мс' : '');
  $('calInfo').textContent = info;
}
function resetDelay() {
  let ms = null;
  if (stream) {
    const hint = latencyHint(ctx, stream.getAudioTracks()[0].getSettings());
    ms = hint.ms;
    const names = ['Вход', 'обработка', 'выход'];
    $('hardware').textContent =
      hint.parts
        .map((v, i) => names[i] + ' ' + (v === null ? '—' : v.toFixed(1) + ' мс'))
        .join(' · ') +
      ' · ' +
      ctx.sampleRate +
      ' Гц. Прочерк означает, что надёжной оценки нет.';
  } else $('hardware').textContent = 'Подключите вход, чтобы увидеть данные браузера.';
  if (ms)
    setDelay(
      'browser',
      ms,
      'Оценка браузера задаёт границы подхода. До калибровки показываем только ровность.',
    );
  else
    setDelay(
      'none',
      0,
      stream
        ? 'Браузер не дал полной оценки. Ровность можно тренировать без поправки.'
        : 'Можно начать без калибровки и проверить ровность игры.',
    );
}
function configure() {
  const threshold = val('threshold');
  $('db').textContent = threshold + ' дБ';
  $('threshold').style.setProperty('--pos', (threshold + 65) * 2 + '%');
  $('meterBar').querySelector('b').style.left = ((threshold + 75) / 75) * 100 + '%';
  const demo = session?.demo;
  worklet?.port.postMessage({
    threshold: demo ? -40 : threshold,
    channel: demo ? 0 : val('channel'),
    step: session?.round?.step,
    hybrid: !!session?.hybrid,
  });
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
    await ctx.audioWorklet.addModule('timing/detector.js?v=hybrid1');
    worklet = new AudioWorkletNode(ctx, 'pick-detector', { outputChannelCount: [1] });
    worklet.connect(ctx.destination);
    worklet.port.onmessage = ({ data }) => {
      if (data.attack !== undefined) {
        if (session?.hybrid) session.hybrid.accept(data);
        else onAttack(data.attack);
      }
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
        if (session) progress(data.time, data.rms);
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
    resetDelay();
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
  current?.hybrid?.close();
  session = null;
  cancel();
  if (current?.round) report(current, ctx.currentTime);
  if (current?.check) $('stabilityInfo').textContent = '';
  if (current?.clicks || current?.noise) {
    $('phase').textContent = 'Интервал между ударами';
    $('delta').textContent = '—';
  }
  if (current?.round) configure();
  if (current?.demo) {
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
    check = kind === 'check',
    cal = kind === 'cal' || check;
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
  clearReading();
  $('dots').replaceChildren();
  $('delta').textContent = '—';
  if (cal) {
    const clicks = check
      ? Array.from({ length: 40 }, (_, i) => first + i * 0.5)
      : [0, 0.73, 1.34, 2.18, 2.83, 3.63].map((t) => first + t);
    session = { check, clicks, hits: [], end: clicks.at(-1) + 0.52 };
    $('phase').textContent = 'Задержка тракта';
    if (check) $('stabilityInfo').textContent = 'Не играйте. Дождитесь окончания проверки.';
    message(
      'Измерение',
      check
        ? 'Не играйте. Проверяем стабильность возврата клика.'
        : 'Не играйте. Шесть щелчков должны вернуться на выбранный вход.',
    );
    clicks.forEach((t) => click(t, true));
  } else {
    const bpm = bounded('bpmInput', 90),
      division = val('division'),
      bars = demo ? 4 : val('bars');
    const delay = demo ? 0 : bounded('delay', 0);
    const beat = 60 / bpm;
    const round = new Round({ start: first + beat * 4, bpm, division, bars, delay });
    session = { round, demo, first, beat, bars, division, end: round.end, leaks: new Set() };
    if (!demo && $('detectorMode').value === 'hybrid') {
      session.hybrid = startHybrid(session, ctx.sampleRate);
    }
    configure();
    const label = demo ? 'Пример' : 'Чистый вход';
    session.aligned = demo || correction === 'manual' || correction === 'measured';
    showMode(session.aligned);
    $('source').textContent =
      label +
      ' · ' +
      bpm +
      ' BPM · ' +
      $('division').selectedOptions[0].textContent +
      (demo ? '' : session.aligned ? ' · ' + $('mode').textContent : ' · интервалы');
    $('phase').textContent = 'Приготовьтесь';
    $('history').hidden = false;
    $('plot').replaceChildren(
      ...round.slots.slice(session.aligned ? 0 : 1).map(() => {
        const el = document.createElement('i');
        el.className = 'miss';
        return el;
      }),
    );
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
  if (!s || s.noise) return;
  if (s.clicks) {
    s.hits.push(at);
    return;
  }
  const r = s.round;
  if (at < r.start + r.delay - r.window) {
    const beat = Math.floor((at - s.first - r.delay) / s.beat);
    if (beat >= 0 && beat < 4) s.leaks.add(beat);
    if (s.leaks.size >= 3)
      stop(
        'На входе есть атаки во время отсчёта. Уберите клик и минус из входного канала и не играйте до конца отсчёта.',
      );
    return;
  }
  if (at >= r.end) return;
  const interval = r.record(at);
  const ms = s.aligned ? r.hit(at) : interval;
  if (!s.aligned && ms == null) {
    clearReading();
    $('phase').textContent = 'Жду следующий удар';
    $('delta').textContent = '—';
    return;
  }
  if (ms === undefined) return;
  reading = { ...r.recentError(s.aligned), aligned: s.aligned };
  renderReading();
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
// Keep the signed, per-attack measurement available even in the calmer view.
let reading = null;
let showLast = false;
function clearReading() {
  reading = null;
  $('readoutSwap').hidden = true;
}
function renderReading() {
  if (!reading) return;
  const { last, error, count, aligned } = reading;
  const label = aligned ? 'Последний удар' : 'Последний интервал';
  const signed = format(last);
  const mean = Math.round(error) + ' мс';
  const button = $('readoutSwap');
  button.hidden = false;
  button.textContent = (showLast ? 'Средняя ошибка · ' + mean : label + ' · ' + signed) + '  ⇅';
  button.setAttribute('aria-label', button.textContent + ' — показать крупно');
  $('phase').textContent = showLast
    ? $('legend').children[Math.abs(last) <= 25 ? 1 : last < 0 ? 0 : 2].textContent
    : 'Средняя ошибка · ' + count + ' из 4';
  const unit = document.createElement('small');
  unit.textContent = 'мс';
  const value = Math.round(showLast ? last : error);
  $('delta').replaceChildren((showLast && value > 0 ? '+' : '') + String(value), unit);
}
$('readoutSwap').onclick = () => {
  showLast = !showLast;
  renderReading();
};
function showMode(aligned) {
  const labels = aligned ? ['Раньше', 'В долю', 'Позже'] : ['Короче', 'Ровно', 'Длиннее'];
  labels.forEach((v, i) => ($('legend').children[i].textContent = v));
  $('absolute').hidden = !aligned;
  $('axis').textContent = aligned ? 'Удары' : 'Интервалы';
  $('direction').textContent = aligned
    ? 'Выше — позже · ниже — раньше'
    : 'Выше — длиннее · ниже — короче';
  $('note').textContent =
    'Ошибка интервала — среднее отклонение от заданной длительности по модулю. Минус в сравнении конца с началом означает ускорение, плюс — замедление. Разница чётных и нечётных интервалов помогает заметить неравномерный переменный штрих. ' +
    (aligned
      ? 'Смещение и разброс считаются по ударам, совпавшим с сеткой.'
      : 'Для сравнения с кликом измерьте задержку. × обозначает слишком длинный или короткий интервал.');
}
function report(s, time) {
  const r = s.round;
  const relative = rhythm(r.intervals);
  const duration = (v) => (v === null ? '—' : Math.round(v) + ' мс');
  $('intervalError').textContent = duration(relative.error);
  $('drift').textContent = format(relative.drift);
  $('swing').textContent = duration(relative.swing);
  if (!s.aligned) {
    plot(r.intervals, () => true);
    return relative;
  }
  const stats = r.summary(time);
  $('accurate').textContent = stats.accurate + ' / ' + (stats.hits + stats.missed);
  $('mean').textContent = format(stats.mean);
  $('spread').textContent = stats.spread === null ? '—' : Math.round(stats.spread) + ' мс';
  $('missed').textContent = stats.missed;
  $('extra').textContent = stats.extra;
  plot(r.slots, (i) => time >= r.start + r.delay + i * r.step + r.window);
  return stats;
}
function plot(values, expired) {
  values.forEach((v, i) => {
    if (!$('plot').children[i]) $('plot').append(document.createElement('i'));
    const el = $('plot').children[i];
    const missed = v === null && expired(i);
    const state = v === null ? (missed ? '×' : '') : format(v);
    if (el.dataset.state === state) return;
    el.dataset.state = state;
    el.title = i + 1 + ' · ' + state;
    el.className = v === null ? 'miss' : '';
    el.textContent = missed ? '×' : '';
    if (v !== null) {
      el.style.setProperty('--y', Math.max(4, Math.min(96, 50 - v / 2)) + '%');
      el.style.setProperty('--color', Math.abs(v) <= 25 ? 'var(--focus)' : '#e79051');
    }
  });
}
function progress(now, rms) {
  const s = session;
  if (s.noise) {
    if (now < s.start) return;
    s.noise.push(rms);
    $('delta').textContent = Math.max(0, s.end - now).toFixed(1) + ' с';
    if (now < s.end) return;
    const db = noiseThreshold(s.noise);
    stop();
    if (db === null) {
      $('delta').textContent = '—';
      message(
        'Порог сохранён',
        'Сигнал отсутствует или слишком громкий. Проверьте канал и повторите с заглушёнными струнами.',
      );
    } else {
      $('threshold').value = db;
      configure();
      $('phase').textContent = 'Порог входа';
      $('delta').textContent = db + ' дБ';
      message(
        'Порог настроен',
        'Сыграйте несколько нот и проверьте, что счётчик растёт на один за удар.',
      );
    }
    return;
  }
  if (s.clicks) {
    if (s.check) {
      const remaining = Math.max(0, Math.ceil(s.end - now));
      $('delta').textContent = remaining + ' с';
      $('stabilityInfo').textContent = 'До конца проверки ' + remaining + ' с';
      if (now < s.end) return;
      const result = stability(s.clicks, s.hits);
      stop();
      if (!result) {
        $('stabilityInfo').textContent =
          'Есть пропуски или лишние атаки. Проверьте возврат и порог.';
        message('Нет замера', 'Проверьте loopback. Поправка не изменилась.');
        return;
      }
      const { initial, drift, p95, max, within, count } = result;
      const signedMs = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);
      const diff =
        correction === 'manual' || correction === 'measured'
          ? ' Разница с поправкой ' + signedMs(initial - val('delay')) + ' мс.'
          : '';
      $('stabilityInfo').textContent =
        'Начальная задержка ' +
        initial.toFixed(1) +
        ' мс.' +
        diff +
        ' К концу изменилась на ' +
        signedMs(drift) +
        ' мс. В пределах ±1 мс от начальной — ' +
        within +
        ' из ' +
        count +
        '. Для 95% отклонение до ' +
        p95.toFixed(1) +
        ' мс, максимум ' +
        max.toFixed(1) +
        ' мс.';
      $('phase').textContent = 'Разброс · 95% щелчков';
      $('delta').textContent = p95.toFixed(1) + ' мс';
      message('Проверено', 'Отключите возврат клика перед игрой. Поправка не изменилась.');
      return;
    }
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
    setDelay(
      'measured',
      result.ms,
      'Совпало ' +
        result.count +
        ' из 6 · разброс ' +
        result.jitter.toFixed(1) +
        ' мс. ' +
        (result.count >= 5 && result.jitter <= 3
          ? 'Стабильный возврат.'
          : 'Для проверки повторите замер.') +
        ' Убедитесь, что путь совпадает с гитарным.',
    );
    $('phase').textContent = 'Задержка тракта';
    $('delta').textContent = result.ms + ' мс';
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
  // Allow for peak confirmation (48 ms), FFT centering and onset backtracking.
  const scoredThrough = now - 0.08;
  const stats = report(s, scoredThrough);
  if (scoredThrough < s.end || s.hybrid?.waiting()) return;
  stop();
  if (!s.aligned) {
    const advice =
      stats.error === null || stats.count < r.slots.length * 0.65
        ? 'Мало последовательных ударов. Проверьте канал и порог. Играйте по одной ноте на клик.'
        : Math.abs(stats.drift) > 12
          ? (stats.drift < 0 ? 'К концу вы ускорились.' : 'К концу вы замедлились.') +
            ' Попробуйте удержать исходный темп.'
          : stats.swing > 15
            ? 'Короткие и длинные интервалы чередуются. Попробуйте выровнять штрихи вниз и вверх.'
            : stats.error > 25
              ? 'Снизьте темп на 5 BPM и выровняйте интервалы.'
              : 'Интервалы ровные. Для проверки попадания в клик измерьте задержку.';
    message('Готово', advice);
    return;
  }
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
$('checkLatency').onclick = () => run('check');
$('calibrate').onclick = () => run('cal');
$('threshold').oninput = configure;
$('autoFloor').onclick = () => {
  if (ctx.state !== 'running') {
    message('Звук приостановлен', 'Подключите вход заново.');
    return;
  }
  const start = ctx.currentTime + 0.35;
  session = { noise: [], start, end: start + 1.5 };
  $('phase').textContent = 'Заглушите струны';
  clearReading();
  $('dots').replaceChildren();
  $('delta').textContent = '1.5 с';
  message('Шум входа', 'Не играйте до конца замера.');
  controls();
};
$('autoDelay').onclick = resetDelay;
$('delay').onchange = () => {
  const ms = bounded('delay', 0);
  if (ms)
    setDelay(
      'manual',
      ms,
      'Ручная поправка. Точность попадания в клик зависит от введённого значения.',
    );
  else setDelay('none', 0, 'Без калибровки показываем только интервалы.');
};
$('bpmInput').onchange = () => bounded('bpmInput', 90);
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
  if (e.target.closest('dialog')) return;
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
const detectorMode = $('detectorMode');
function describeDetector() {
  const hybrid = detectorMode.value === 'hybrid';
  $('detectorName').textContent = hybrid ? 'Hybrid ML' : 'Classic DSP';
  $('detectorHint').textContent = hybrid
    ? 'Уточняет время атаки во время игры. Сомнительные удары сохраняют время DSP. Пример и калибровка работают в Classic DSP.'
    : 'Исходная оценка времени атаки по сигналу гитары.';
  $('hybridStatus').textContent = '';
}
try {
  if (localStorage.getItem('pickme.detector') === 'hybrid') detectorMode.value = 'hybrid';
} catch {}
detectorMode.onchange = () => {
  describeDetector();
  try { localStorage.setItem('pickme.detector', detectorMode.value); } catch {}
};
describeDetector();
volume(val('volume'));
configure();
controls();
devices();
