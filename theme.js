// Run before loading styles to avoid flashing the wrong theme on first paint.
(() => {
  const key = 'riffroom-theme';
  const media = matchMedia('(prefers-color-scheme: dark)');
  let choice;
  try {
    choice = localStorage.getItem(key);
  } catch {}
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
    document.getElementById('theme').addEventListener('click', () => {
      choice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      apply();
      try {
        localStorage.setItem(key, choice);
      } catch {}
    });
  });
})();
