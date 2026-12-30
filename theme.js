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
  let choice, accent;
  function setAccent(value) {
    const [id, , bright, ink] = accents.find(([id]) => id === value) || accents[0];
    accent = id;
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
