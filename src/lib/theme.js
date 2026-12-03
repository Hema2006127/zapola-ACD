// Light / dark theme. The first paint is handled by the inline script in index.html
// (so there's no white flash); this keeps React in sync and saves the choice.
const STORAGE_KEY = 'zabola_theme';
const META_COLORS = { light: '#132238', dark: '#0d1520' };

export function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // private mode — the theme still applies for this visit
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLORS[theme]);
}
