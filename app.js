/* Settings and controls */
const defaults = {
  mode: 'interval',
  bpm: 120,
  meter: '4/4',
  division: 1,
  work: 180,
  rest: 120,
  loud: 2,
  quiet: 2,
  target: 160,
  step: 5,
  bars: 4,
  clickLevel: 80,
  cueLevel: 65,
  volume: 65,
  click: true,
  auto: true,
  cue: true,
};
const settings = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem('riffroom-v2'));
  if (saved && typeof saved === 'object') {
    for (const [key, value] of Object.entries(defaults)) {
      if (typeof saved[key] === typeof value) settings[key] = saved[key];
    }
  }
} catch {}
function save() {
  try {
    localStorage.setItem('riffroom-v2', JSON.stringify(settings));
  } catch {}
}
const fmt = (s) => [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
const clamp = (v, min, max) => Math.max(min, Math.min(max, Math.round(v)));
const fields = {
  work: ['Игра', 1, 3599],
  rest: ['Отдых', 0, 3599],
  loud: ['Тактов с кликом', 1, 32],
  quiet: ['Без клика', 1, 32],
  target: ['Цель, BPM', 30, 300],
  step: ['Шаг, BPM', 1, 50],
  bars: ['Тактов на шаг', 1, 32],
};
const options = { click: 'Метроном', auto: 'Тишина на отдыхе', cue: 'Сигнал смены этапа' };
const hints = {
  interval: 'Пробел — старт и пауза',
  classic: 'Нажимайте T в ритм, чтобы задать темп',
  gap: 'Продолжайте играть, когда клик исчезнет',
  speed: 'Темп растёт по шагам до заданной цели',
};
const modes = {
  interval: ['work', 'rest'],
  gap: ['loud', 'quiet'],
  speed: ['target', 'step', 'bars'],
  classic: [],
};
for (const base of [4, 8])
  for (let n = 1; n <= 12; n++) $('meter').add(new Option(n + '/' + base, n + '/' + base));
if (!Object.hasOwn(modes, settings.mode)) settings.mode = defaults.mode;
for (const [key, [, min, max]] of Object.entries(fields))
  settings[key] = clamp(settings[key], min, max);
settings.bpm = clamp(settings.bpm, 30, 300);
settings.target = Math.max(settings.bpm, settings.target);
for (const key of ['meter', 'division']) {
  if (!Array.from($(key).options).some((o) => o.value === String(settings[key])))
    settings[key] = defaults[key];
}
for (const key of ['volume', 'cueLevel', 'clickLevel'])
  settings[key] = clamp(settings[key], 0, 100);
function paint(el) {
  el.style.setProperty('--pos', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
}

// Only replace fields on mode changes. Preserve keyboard focus while editing.
function buildFields() {
  $('params').innerHTML = modes[settings.mode]
    .map((k) => {
      const [label, min, max] = fields[k],
        time = k === 'work' || k === 'rest';
      const attributes = time
        ? 'type="text" maxlength="5" aria-describedby="error"'
        : 'type="number" min="' + min + '" max="' + max + '"';
      return `<label>${label}${time ? ' · мин:сек' : ''}<input data-field="${k}" ${attributes}></label>`;
    })
    .join('');
  $('params').hidden = settings.mode === 'classic';
  $('error').hidden = true;
  $('options').innerHTML = Object.entries(options)
    .filter(([k]) => k === 'click' || settings.mode === 'interval')
    .map(([k, label]) => `<label>${label}<input type="checkbox" data-field="${k}"></label>`)
    .join('');
}
function controls() {
  if ($('params').dataset.mode !== settings.mode) {
    $('params').dataset.mode = settings.mode;
    buildFields();
  }
  document
    .querySelectorAll('[data-mode]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === settings.mode));
  document.querySelectorAll('[data-field]').forEach((el) => {
    const key = el.dataset.field;
    if (el.type === 'checkbox') el.checked = settings[key];
    else if (!el.hasAttribute('aria-invalid'))
      el.value = el.type === 'text' ? fmt(settings[key]) : settings[key];
    if (key === 'target') el.min = settings.bpm;
    if (key === 'auto') el.disabled = !settings.click || !settings.rest;
  });
  for (const id of ['meter', 'division', 'bpm']) $(id).value = settings[id];
  $('tempo').value = settings.bpm;
  paint($('tempo'));
  $('tempoTitle').textContent = settings.mode === 'speed' ? 'Стартовый темп' : 'Темп';
  $('skip').hidden = !['interval', 'speed'].includes(settings.mode);
  const touch = matchMedia('(pointer:coarse)').matches;
  $('hint').textContent =
    touch && settings.mode === 'interval'
      ? settings.rest
        ? 'Игра ' + fmt(settings.work) + ' · отдых ' + fmt(settings.rest)
        : 'Без отдыха'
      : touch && settings.mode === 'classic'
        ? 'Задайте ритм кнопкой Tap Tempo'
        : hints[settings.mode];
  $('beats').innerHTML = '<i></i>'.repeat(parseInt(settings.meter, 10));
  render();
}

/* Playback display */
const player = createPlayer(settings, {
  onUpdate: render,
  onFrame: showBeat,
  onError: (message) => {
    $('status').textContent = message;
  },
});
function showBeat(p) {
  Array.from($('beats').children).forEach((el, i) =>
    el.classList.toggle('on', !p.silent && !p.rest && i === p.beat),
  );
}
function describePhase(p) {
  switch (settings.mode) {
    case 'interval':
      return { label: p.rest ? 'Отдых' : 'Игра', count: 'Цикл ' + p.cycle };
    case 'speed':
      return {
        label: p.bpm >= settings.target ? 'Цель достигнута · BPM' : 'Темп · BPM',
        count: 'Шаг ' + p.cycle,
      };
    case 'gap':
      // Leave the bar number hidden during a silent run.
      if (p.silent) return { label: 'Без клика', count: 'Gap Click' };
      return { label: 'С кликом · BPM', count: 'Такт ' + (p.bar + 1) };
    default:
      return { label: 'Темп · BPM', count: 'Такт ' + (p.bar + 1) };
  }
}

function render() {
  const playing = player.playing;
  const t = player.elapsed();
  const p = position(settings, t);
  const timed = settings.mode === 'interval';
  const { label, count } = describePhase(p);
  const value = timed ? fmt(Math.ceil(p.end - t)) : String(p.bpm);
  $('time').textContent = value;
  if ($('phase').textContent !== label) $('phase').textContent = label;
  $('status').textContent = playing ? 'Запущен' : t ? 'Пауза' : 'Готов';
  $('count').textContent = count;
  $('skip').disabled = !isFinite(p.end);
  const title = playing ? value + ' · ' + label + ' | PickMe' : 'PickMe · Метроном';
  if (document.title !== title) document.title = title;
  const action = playing ? 'Пауза' : t ? 'Продолжить' : 'Старт';
  if ($('play').dataset.state !== action) {
    $('play').dataset.state = action;
    $('play').innerHTML = playing ? icon('pause', 22) + 'Пауза' : icon('play', 22) + action;
  }
  if (!playing) showBeat(p);
}
/* Settings and transport events */
function change(key, value) {
  if (settings[key] === value) return;
  const structural =
    key === 'mode' || key === 'work' || key === 'rest' || settings.mode === 'speed';
  const resume = player.playing && key !== 'mode';
  if (structural) player.reset();
  else player.pause();
  settings[key] = value;
  if (key === 'mode' && value !== 'interval') settings.click = true;
  settings.target = Math.max(settings.bpm, settings.target);
  save();
  controls();
  if (resume) player.start();
}
$('modes').onclick = (e) => {
  const button = e.target.closest('button');
  if (button) change('mode', button.dataset.mode);
};
$('params').onchange = (e) => {
  const k = e.target.dataset.field,
    [, min, max] = fields[k];
  let v = e.target.value.trim();
  if (k === 'work' || k === 'rest') {
    if (!/^\d{1,2}:[0-5]\d$/.test(v) || (k === 'work' && !Number(v.replace(':', '')))) {
      e.target.setAttribute('aria-invalid', 'true');
      $('error').textContent = 'Введите время в формате 03:00. Игра — от 00:01.';
      $('error').hidden = false;
      return;
    }
    e.target.removeAttribute('aria-invalid');
    $('error').hidden = !$('params').querySelector('[aria-invalid]');
    const [m, s] = v.split(':').map(Number);
    v = m * 60 + s;
  }
  change(k, v === '' ? settings[k] : clamp(+v, min, max));
  controls();
};
$('options').onchange = (e) => change(e.target.dataset.field, e.target.checked);
$('meter').onchange = (e) => change('meter', e.target.value);
$('division').onchange = (e) => change('division', +e.target.value);
function tempo(v) {
  change('bpm', clamp(+v || settings.bpm, 30, 300));
  $('bpm').value = settings.bpm;
}
$('bpm').onchange = (e) => tempo(e.target.value);
$('tempo').oninput = (e) => {
  $('bpm').value = e.target.value;
  paint(e.target);
};
$('tempo').onchange = (e) => tempo(e.target.value);
document
  .querySelectorAll('[data-delta]')
  .forEach((b) => (b.onclick = () => tempo(settings.bpm + Number(b.dataset.delta))));
for (const key of ['clickLevel', 'cueLevel']) {
  const slider = $(key);
  const output = document.querySelector('output[for="' + key + '"]');
  slider.value = settings[key];
  paint(slider);
  output.value = slider.value + '%';
  slider.oninput = () => {
    settings[key] = +slider.value;
    paint(slider);
    output.value = slider.value + '%';
    save();
    player.setLevel(key, settings[key]);
  };
}
let lastVolume = settings.volume || 65;
function volume(v, persist = true) {
  settings.volume = v;
  if (v) lastVolume = v;
  player.setLevel('volume', v);
  $('volume').value = v;
  paint($('volume'));
  $('mute').innerHTML = icon(v ? 'sound' : 'mute', 22);
  $('mute').ariaLabel = v ? 'Выключить звук' : 'Включить звук';
  if (persist) save();
}
volume(settings.volume, false);
$('volume').oninput = (e) => volume(+e.target.value);
$('mute').onclick = () => volume(settings.volume ? 0 : lastVolume);
let taps = [];
function tap() {
  const now = performance.now();
  if (now - taps.at(-1) > 2200) taps = [];
  taps.push(now);
  taps = taps.slice(-6);
  if (taps.length > 1) tempo((60000 * (taps.length - 1)) / (now - taps[0]));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    $('tap').animate(
      [{ background: 'var(--accent)', color: '#151c10' }, { background: 'transparent' }],
      230,
    );
}
$('tap').onclick = tap;
function togglePlayback() {
  const invalid = $('params').querySelector('[aria-invalid]');
  if (invalid && !player.playing) {
    invalid.focus();
    return;
  }
  player.toggle();
}
$('play').onclick = togglePlayback;
$('reset').onclick = player.reset;
$('skip').onclick = player.skip;
// A pointer click must not redirect the next Space to a tempo or mode button.
document.addEventListener('click', (e) => {
  if (e.detail > 0) e.target.closest('button,summary')?.blur();
});
document.addEventListener('keydown', (e) => {
  if (e.target.closest('dialog')) return;
  if (e.key === 'Enter' && e.target.matches('input[type=text],input[type=number]')) e.target.blur();
  if (e.key === 'Escape' && e.target.matches('#params input')) {
    const input = e.target;
    input.removeAttribute('aria-invalid');
    $('error').hidden = !$('params').querySelector('[aria-invalid]');
    controls();
    input.blur();
  }
  if (e.target.closest('input,select,textarea') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Space' && !e.target.closest('button,summary')) {
    e.preventDefault();
    if (!e.repeat) togglePlayback();
  }
  if (e.code === 'KeyT' && !e.repeat) tap();
});
document.addEventListener('visibilitychange', player.tick);
window.addEventListener('pageshow', player.tick);
controls();
