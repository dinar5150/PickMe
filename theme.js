// Run before loading styles to avoid flashing the wrong theme on first paint.
(() => {
  const key = 'riffroom-theme';
  const accentKey = 'pickme-accent';
  const accents = [
    ['pink', 'Розовый', '#ff91c6', '#b41c64'],
    ['violet', 'Сиреневый', '#c4a4ff', '#7041b8'],
    ['blue', 'Голубой', '#85caff', '#1266a4'],
    ['mint', 'Мятный', '#66e5c4', '#056e59'],
    ['lime', 'Лайм', '#bdfa65', '#40721b'],
    ['peach', 'Персиковый', '#ffb17e', '#a94611'],
  ];
  const media = matchMedia('(prefers-color-scheme: dark)');
  const favicon = document.querySelector('link[rel="icon"]');
  let choice, accent;

  // One mark for the header and tab. A new URL avoids reusing the previous favicon.
  function pickIcon(color) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
      <path transform="rotate(12 24 24)" fill="${color}" stroke="#211823" stroke-width="2.7"
        d="M24 2C11 2 2 6 2 15C2 25 14 40 20 44Q24 47 28 44C34 40 46 25 46 15C46 6 37 2 24 2Z"/>
      <path fill="#211823" fill-rule="evenodd"
        d="M15 10H28Q38 10 37 19Q36 27 27 27H23L21 36 14 29 18 16H11ZM23 14V23L32 18.5Z"/>
    </svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  function syncLogo() {
    const image = document.querySelector('.brand img');
    if (image) image.src = favicon.href;
  }

  function setAccent(value) {
    const [id, , bright, ink] = accents.find(([id]) => id === value) || accents[0];
    accent = id;
    favicon.href = pickIcon(bright);
    syncLogo();
    const root = document.documentElement;
    root.style.setProperty('--accent', bright);
    root.style.setProperty('--ink', ink);
    document.dispatchEvent(new Event('accentchange'));
  }
  function setupAppearance() {
    const dialog = document.createElement('dialog');
    dialog.id = 'appearancePanel';
    dialog.setAttribute('aria-labelledby', 'appearanceTitle');
    dialog.innerHTML = `
      <form method="dialog">
        <h2 id="appearanceTitle">Оформление</h2>
        <fieldset><legend>Цвет акцента</legend>
          <div class="swatches">
            ${accents
              .map(
                ([id, name, bright]) =>
                  `<label style="--swatch:${bright}"><input type="radio" name="accent" value="${id}">${name}</label>`,
              )
              .join('')}
          </div>
        </fieldset>
        <button>Готово</button>
      </form>`;
    document.body.append(dialog);
    dialog.querySelector('form').elements.accent.value = accent;
    dialog.addEventListener('change', (event) => {
      setAccent(event.target.value);
      try {
        localStorage.setItem(accentKey, accent);
      } catch {}
    });
    document.getElementById('appearance').onclick = () => dialog.showModal();
  }
  try {
    choice = localStorage.getItem(key);
    accent = localStorage.getItem(accentKey);
  } catch {}
  setAccent(accent);
  if (!['light', 'dark'].includes(choice)) choice = null;

  function apply() {
    const dark = choice ? choice === 'dark' : media.matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const button = document.getElementById('theme');
    if (button) {
      button.title = dark ? 'Включить светлую тему' : 'Включить тёмную тему';
      button.setAttribute('aria-label', button.title);
    }
  }
  apply();
  media.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    syncLogo();
    setupAppearance();
    document.getElementById('theme').addEventListener('click', () => {
      choice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      apply();
      try {
        localStorage.setItem(key, choice);
      } catch {}
    });
  });
})();
