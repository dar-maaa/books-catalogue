const STORAGE_KEY = 'library-theme';
const THEMES = ['light', 'dark', 'forest'];

/**
 * @returns {'light'|'dark'|'forest'}
 */
export function loadTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (THEMES.includes(value)) {
      return value;
    }
  } catch {
    /* Ignore a blocked or corrupt store and use the light palette. */
  }

  return 'light';
}

/**
 * @param {string} theme
 */
export function saveTheme(theme) {
  localStorage.setItem(STORAGE_KEY, theme);
}

/**
 * `data-theme` on <html> is what the CSS variables hang off.
 * @param {string} theme
 * @returns {'light'|'dark'|'forest'}
 */
export function applyTheme(theme) {
  const next = THEMES.includes(theme) ? theme : 'light';
  document.documentElement.dataset.theme = next;
  return next;
}
