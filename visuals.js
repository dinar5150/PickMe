const $ = (id) => document.getElementById(id);
const paths = {
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  sliders: 'M3 7h3m4 0h11M3 17h11m4 0h3M6 4h4v6H6zM14 14h4v6h-4z',
  down: 'M6 9l6 6 6-6',
  sound: 'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8 M18 4q8 8 0 16',
  mute: 'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
  timer: 'M9 2h6m-3 0v3m6 2 2-2M12 9v5l3 1M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  metro: 'M4 21 9 3h6l5 18zM12 17l8-12M6 17h12',
  gap: 'M2 9v6m4-10v14m4-9v4m5-4v4m4-9v14m4-10v4',
  speed: 'M3 17a10 10 0 1 1 18 0H3M12 14l5-6M6 12h1m5-6v1',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  skip: 'M5 5v14l11-7zM19 5v14',
  tap: 'M9 10V5a2 2 0 1 1 4 0v7l2-1 5 2v5l-2 4H9l-6-7q0-3 3-2l3 2zM5 8Q3 3 7 2M17 3q2 2 1 5',
  play: 'M6 4v16l13-8z',
  pause: 'M6 5h4v14H6zM15 5h4v14h-4z',
  arrow: 'M5 19 19 5M6 5h13v13',
  music:
    'M9 17V5l12-3v13M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
};
function icon(name, size = 19) {
  const fill = ['play', 'pause'].includes(name) ? 'currentColor' : 'none';
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document
  .querySelectorAll('[data-icon]')
  .forEach((x) => x.insertAdjacentHTML('afterbegin', icon(x.dataset.icon)));
const resources = [
  ['MVSEP', 'Разделение на стемы', 'mvsep.com/en', 'gap', '#e0f9bc'],
  ['Songsterr', 'Табы для гитары', 'www.songsterr.com', 'music', '#dfddff'],
  [
    'Скачать табы',
    'Songsterr Downloader · GP и MIDI',
    'www.songsterr-downloader.com/',
    'download',
    '#ffe0c5',
  ],
];
function highlightSection() {
  const hash = location.hash === '#resources' ? '#resources' : '#practice';
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === hash) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  });
}
window.addEventListener('hashchange', highlightSection);
highlightSection();
$('links').innerHTML = resources
  .map(
    ([name, desc, url, i, color]) =>
      `<a href="https://${url}" title="Внешний сайт · ${url}" target="_blank" rel="noopener noreferrer"><i style="background:${color}">${icon(i, 25)}</i><span><b>${name}</b>${desc}</span>${icon('arrow', 17)}</a>`,
  )
  .join('');
function wave() {
  const canvas = $('wave'),
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w) return;
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  for (let i = 0; i < 48; i++) {
    const f = i / 47;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const u = x / w,
        edge = Math.pow(Math.abs(2 * u - 1), 1.45);
      const y =
        h *
        (0.59 + 0.075 * f + edge * (0.24 * Math.sin(10 * u + f * 2.7 - 2.8) + 0.22 * f - 0.115));
      ctx.lineTo(x, y);
    }
    const ink = ctx.createLinearGradient(0, 0, w, 0);
    for (const [x, a] of [
      [0, 0.68],
      [0.23, 0.17],
      [0.5, 0.025],
      [0.77, 0.17],
      [1, 0.68],
    ])
      ink.addColorStop(x, `rgba(182,251,103,${a * (1 - f * 0.68)})`);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
}
new ResizeObserver(wave).observe($('wave'));
