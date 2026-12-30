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
  const accent = getComputedStyle(canvas).getPropertyValue('--accent').trim();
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
      ink.addColorStop(
        x,
        accent +
          Math.round(255 * a * (1 - f * 0.68))
            .toString(16)
            .padStart(2, '0'),
      );
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
}
new ResizeObserver(wave).observe($('wave'));
document.addEventListener('accentchange', wave);
