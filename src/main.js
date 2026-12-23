import './style.css';
import { MIN_QUERY_LENGTH, searchBooks } from './api/openLibrary.js';
import { loadFavorites, saveFavorites, toggleFavorite } from './storage/favorites.js';
import { applyTheme, loadTheme, saveTheme } from './storage/theme.js';
import { debounce } from './utils/debounce.js';
import { renderAuthorFilter, renderFavorites, renderResults } from './ui/render.js';

const SEARCH_DELAY_MS = 400;

const els = {
  form: document.querySelector('#search-form'),
  intro: document.querySelector('.intro'),
  footer: document.querySelector('.footer'),
  input: document.querySelector('#search-input'),
  author: document.querySelector('#author-filter'),
  results: document.querySelector('#results-list'),
  message: document.querySelector('#results-message'),
  introStatus: document.querySelector('#intro-status'),
  favorites: document.querySelector('#favorites-list'),
  favCount: document.querySelector('#favorites-count'),
};

const state = {
  books: [],
  author: '',
  query: '',
  favorites: loadFavorites(),
  /** @type {'idle'|'emptyQuery'|'short'|'loading'|'results'|'empty'|'error'} */
  status: 'idle',
  requestId: 0,
};

applyTheme(loadTheme());
syncThemeButtons();
render();

const runSearchDebounced = debounce(() => {
  runSearch();
}, SEARCH_DELAY_MS);

els.form.addEventListener('submit', (event) => {
  event.preventDefault();
  runSearchDebounced.cancel();
  if (els.input.value.trim() === '') {
    showEmptyQuery();
    return;
  }
  runSearch();
});

els.input.addEventListener('input', () => {
  if (els.input.value.trim() === '') {
    runSearchDebounced.cancel();
    runSearch();
    return;
  }
  runSearchDebounced();
});

els.author.addEventListener('change', () => {
  state.author = els.author.value;
  render();
});

// Delegated: cards are re-rendered after every search.
document.addEventListener('click', (event) => {
  const heart = event.target.closest('[data-action="toggle-favorite"]');
  if (heart) {
    onToggleFavorite(heart.dataset.id || '');
    return;
  }

  const themeButton = event.target.closest('[data-theme-choice]');
  if (themeButton) {
    const theme = applyTheme(themeButton.dataset.themeChoice || 'light');
    saveTheme(theme);
    syncThemeButtons();
  }
});

// Empty submit: show "Enter a query" and drop any pending response.
function showEmptyQuery() {
  state.requestId += 1;
  state.query = '';
  state.author = '';
  state.books = [];
  state.status = 'emptyQuery';
  render();
  els.input.focus({ preventScroll: true });
}

// Latest response wins: a stale request must not overwrite a newer query.
async function runSearch() {
  const query = els.input.value.trim();
  state.query = query;
  const requestId = ++state.requestId;
  state.author = '';

  if (query === '') {
    state.books = [];
    state.status = 'idle';
    render();
    return;
  }

  // Short queries would get a 422 from the API.
  if (query.length < MIN_QUERY_LENGTH) {
    state.books = [];
    state.status = 'short';
    render();
    return;
  }

  state.status = 'loading';
  // Keep current results on screen while the next search loads.
  if (!state.topLayout) {
    state.books = [];
  }
  render();

  try {
    const books = await searchBooks(query);
    if (requestId !== state.requestId) {
      return;
    }
    state.books = books;
    state.status = books.length > 0 ? 'results' : 'empty';
  } catch (error) {
    if (requestId !== state.requestId) {
      return;
    }
    state.books = [];
    state.status = error && error.code === 'QUERY_TOO_SHORT' ? 'short' : 'error';
  }

  render();
}

/**
 * @param {string} id
 */
function onToggleFavorite(id) {
  const book = state.books.find((item) => item.id === id)
    || state.favorites.find((item) => item.id === id);
  if (!book) {
    return;
  }

  state.favorites = toggleFavorite(state.favorites, book);
  saveFavorites(state.favorites);
  render();
}

// body.has-query switches from the centred start layout to the results layout.
function syncLayoutState() {
  if (state.status === 'results') {
    state.topLayout = state.books.length > 0;
  } else if (state.status !== 'loading') {
    state.topLayout = false;
  }
  document.body.classList.toggle('has-query', Boolean(state.topLayout));
  updateDock();
  renderIntroStatus();
  updateIntroShift();
}

// textContent keeps the query as plain text.
function renderIntroStatus() {
  const el = els.introStatus;
  let text = '';
  let isError = false;

  if (!state.topLayout) {
    if (state.status === 'loading') {
      text = 'Searching...';
    } else if (state.status === 'emptyQuery') {
      text = 'Enter a query';
    } else if (state.status === 'short') {
      text = 'Type at least 3 characters to search';
    } else if (state.status === 'empty') {
      text = 'No books match \u201C' + state.query + '\u201D. Try a different title or author.';
    } else if (state.status === 'error') {
      text = 'Network error';
      isError = true;
    }
  }

  el.textContent = text;
  el.classList.toggle('is-error', isError);
}


// Centre .intro between the header and the footer.
function updateIntroShift() {
  const intro = els.intro;
  const top = intro.offsetTop;
  const bottom = els.footer ? els.footer.offsetTop : window.innerHeight;
  const centeredTop = top + (bottom - top - intro.offsetHeight) / 2;
  const shift = Math.max(0, Math.round(centeredTop - top));
  document.documentElement.style.setProperty('--intro-shift', shift + 'px');
}

window.addEventListener('resize', updateIntroShift);

function render() {
  syncLayoutState();
  state.author = renderAuthorFilter(
    els.author,
    state.books,
    state.author,
    state.status === 'results' || (state.status === 'loading' && state.topLayout),
  );
  const visible = state.author
    ? state.books.filter((book) => book.authors.includes(state.author))
    : state.books;

  renderResults(els.results, els.message, visible, state);
  renderFavorites(els.favorites, els.favCount, state.favorites);
}

function syncThemeButtons() {
  const current = document.documentElement.dataset.theme || 'light';
  document.querySelectorAll('[data-theme-choice]').forEach((button) => {
    const active = button.dataset.themeChoice === current;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const menuBtn = document.querySelector('#theme-menu-btn');
  if (menuBtn) {
    menuBtn.dataset.theme = current;
    menuBtn.setAttribute('aria-label', 'Color theme: ' + current.charAt(0).toUpperCase() + current.slice(1));
  }
}

// Reveal the page after the first paint without transitions, waiting for web fonts (max 1s).
const fontsReady = document.fonts
  ? Promise.all([
    document.fonts.load('600 32px "Playfair Display"'),
    document.fonts.load('400 16px "Source Sans 3"'),
  ])
  : Promise.resolve();
const fontsTimeout = new Promise((resolve) => setTimeout(resolve, 1000));
Promise.race([fontsReady, fontsTimeout]).then(() => {
  updateIntroShift();
  requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    document.documentElement.classList.add('ready');
    document.documentElement.classList.remove('preload');
    // autofocus is ignored while the body is hidden, so focus the input now.
    if (document.activeElement === document.body || document.activeElement === els.input) {
      els.input.focus({ preventScroll: true });
    }
  });
  });
});

// Header shadow once the sentinel at the top of the page scrolls out of view.
var pageHeader = document.querySelector('.header');
const sentinel = document.querySelector('.scroll-sentinel');
if (pageHeader && sentinel && 'IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    pageHeader.classList.toggle('is-scrolled', !entry.isIntersecting);
  }).observe(sentinel);
}

// Dock the search form into the sticky header once results are shown and the
// form's slot has scrolled under the header. Measured on every scroll, once per frame.
var searchSlot = document.querySelector('.search-slot');
var searchForm = els.form;
var themeSwitch = document.querySelector('.theme-menu') || document.querySelector('.theme-switch');
var slotAbove = false;

function setDocked(docked) {
  const isDocked = document.body.classList.contains('search-docked');
  if (docked === isDocked) {
    return;
  }

  // Keep focus and caret when the form moves.
  const input = els.input;
  const hadFocus = document.activeElement === input;
  const start = input.selectionStart;
  const end = input.selectionEnd;

  if (docked) {
    searchSlot.style.height = searchSlot.offsetHeight + 'px';
    pageHeader.insertBefore(searchForm, themeSwitch);
  } else {
    searchSlot.append(searchForm);
    searchSlot.style.height = '';
  }
  document.body.classList.toggle('search-docked', docked);

  if (hadFocus) {
    input.focus({ preventScroll: true });
    if (start !== null) {
      input.setSelectionRange(start, end);
    }
  }
  updateIntroShift();
}

function updateDock() {
  // The first render runs before searchSlot is initialised.
  if (!searchSlot) {
    return;
  }
  setDocked(slotAbove && document.body.classList.contains('has-query'));
}

function measureDock() {
  slotAbove = searchSlot.getBoundingClientRect().bottom <= pageHeader.getBoundingClientRect().bottom;
  updateDock();
}

// Scroll fires many events; measure once per frame.
var dockTick = false;
function scheduleDockMeasure() {
  if (dockTick) {
    return;
  }
  dockTick = true;
  requestAnimationFrame(() => {
    dockTick = false;
    measureDock();
  });
}

if (searchSlot && pageHeader) {
  window.addEventListener('scroll', scheduleDockMeasure, { passive: true });
  window.addEventListener('resize', scheduleDockMeasure);
  if ('ResizeObserver' in window) {
    new ResizeObserver(scheduleDockMeasure).observe(searchSlot);
  }
  measureDock();
  window.addEventListener('load', measureDock);
}

// Theme menu on narrow screens.
var themeMenu = document.querySelector('.theme-menu');
var themeMenuBtn = document.querySelector('#theme-menu-btn');

function setThemeMenu(open, returnFocus) {
  if (!themeMenu || !themeMenuBtn) {
    return;
  }
  themeMenu.classList.toggle('is-open', open);
  themeMenuBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    const active = themeMenu.querySelector('.theme-switch button.is-active') || themeMenu.querySelector('.theme-switch button');
    active.focus({ preventScroll: true });
  } else if (returnFocus) {
    themeMenuBtn.focus({ preventScroll: true });
  }
}

if (themeMenu && themeMenuBtn) {
  themeMenuBtn.addEventListener('click', () => {
    setThemeMenu(!themeMenu.classList.contains('is-open'), true);
  });

  themeMenu.addEventListener('keydown', (event) => {
    const open = themeMenu.classList.contains('is-open');
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setThemeMenu(false, true);
      return;
    }
    if (!open) {
      return;
    }
    const items = Array.from(themeMenu.querySelectorAll('.theme-switch button'));
    const index = items.indexOf(document.activeElement);
    let next = -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % items.length;
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    if (next >= 0) {
      event.preventDefault();
      items[next].focus();
    }
  });

  themeMenuBtn.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setThemeMenu(true, true);
    }
  });

  document.addEventListener('click', (event) => {
    if (themeMenu.classList.contains('is-open') && !themeMenu.contains(event.target)) {
      setThemeMenu(false, false);
    }
  });

  themeMenu.querySelector('.theme-switch').addEventListener('click', (event) => {
    if (event.target.closest('[data-theme-choice]') && themeMenu.classList.contains('is-open')) {
      setThemeMenu(false, true);
    }
  });

  themeMenu.addEventListener('focusout', (event) => {
    if (themeMenu.classList.contains('is-open') && event.relatedTarget && !themeMenu.contains(event.relatedTarget)) {
      setThemeMenu(false, false);
    }
  });
}
