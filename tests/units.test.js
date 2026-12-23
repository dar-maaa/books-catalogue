import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser globals the modules expect; the module logic itself is real.
globalThis.window = globalThis;

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}
globalThis.localStorage = memoryStorage();

const { escapeHtml } = await import('../src/utils/escapeHtml.js');
const { debounce } = await import('../src/utils/debounce.js');
const { loadFavorites, saveFavorites, toggleFavorite, isSaved } = await import('../src/storage/favorites.js');
const { loadTheme, saveTheme, applyTheme } = await import('../src/storage/theme.js');
const api = await import('../src/api/openLibrary.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => localStorage.clear());

test('escapeHtml escapes all HTML-significant characters', () => {
  assert.equal(escapeHtml('<script>alert(1)<\/script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(escapeHtml('"&\'<>'), '&quot;&amp;&#39;&lt;&gt;');
  assert.equal(escapeHtml(null), 'null');
  assert.equal(escapeHtml('Ünïcödé 日本語'), 'Ünïcödé 日本語');
});

test('debounce runs once after the delay, with the latest call', async () => {
  const calls = [];
  const d = debounce((v) => calls.push(v), 60);
  d(1); d(2); d(3);
  await sleep(30);
  assert.deepEqual(calls, []);
  await sleep(60);
  assert.deepEqual(calls, [3]);
});

test('debounce.cancel drops a pending call', async () => {
  let n = 0;
  const d = debounce(() => { n += 1; }, 40);
  d();
  d.cancel();
  await sleep(80);
  assert.equal(n, 0);
});

const book = (id, extra = {}) => ({ id, title: 'T ' + id, authors: ['A'], year: 2000, coverId: 5, ...extra });

test('favorites: toggle adds and removes, isSaved reflects state', () => {
  let favs = [];
  favs = toggleFavorite(favs, book('/works/1'));
  assert.equal(favs.length, 1);
  assert.ok(isSaved(favs, '/works/1'));
  favs = toggleFavorite(favs, book('/works/1'));
  assert.equal(favs.length, 0);
  assert.ok(!isSaved(favs, '/works/1'));
});

test('favorites: saved and loaded back from localStorage', () => {
  const favs = toggleFavorite(toggleFavorite([], book('/works/1')), book('/works/2', { extra: 'dropped' }));
  saveFavorites(favs);
  const loaded = loadFavorites();
  assert.deepEqual(loaded.map((b) => b.id), ['/works/1', '/works/2']);
  assert.equal('extra' in loaded[0], false);
});

test('favorites: corrupted or invalid localStorage falls back to []', () => {
  for (const raw of ['{broken', 'null', '"str"', '42', '{"a":1}']) {
    localStorage.setItem('library-favorites', raw);
    assert.deepEqual(loadFavorites(), [], raw);
  }
  localStorage.setItem('library-favorites', JSON.stringify([book('/works/1'), null, 5, { id: 3, title: 'x' }, { id: '/works/2' }, { id: '/works/3', title: 'ok' }]));
  assert.deepEqual(loadFavorites().map((b) => b.id), ['/works/1', '/works/3']);
});

test('favorites: blocked storage does not throw on load', () => {
  const original = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('blocked'); } };
  try {
    assert.deepEqual(loadFavorites(), []);
  } finally {
    globalThis.localStorage = original;
  }
});

test('theme: default light, saved value restored, invalid value falls back to light', () => {
  assert.equal(loadTheme(), 'light');
  for (const t of ['dark', 'forest', 'light']) {
    saveTheme(t);
    assert.equal(loadTheme(), t);
  }
  for (const bad of ['neon', '', 'DARK', '<script>']) {
    localStorage.setItem('library-theme', bad);
    assert.equal(loadTheme(), 'light', bad);
  }
});

test('theme: applyTheme sets data-theme and rejects unknown themes', () => {
  globalThis.document = { documentElement: { dataset: {} } };
  assert.equal(applyTheme('forest'), 'forest');
  assert.equal(document.documentElement.dataset.theme, 'forest');
  assert.equal(applyTheme('neon'), 'light');
  assert.equal(document.documentElement.dataset.theme, 'light');
});

// fetch boundary stub
function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return calls;
}
const jsonResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test('api: builds an encoded URL with limit and fields', async () => {
  const calls = stubFetch(() => jsonResponse({ docs: [] }));
  await api.searchBooks('  Harry & Potter? "x" <y> café  ');
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, 'https://openlibrary.org/search.json');
  assert.equal(url.searchParams.get('q'), 'Harry & Potter? "x" <y> café');
  assert.equal(url.searchParams.get('limit'), '24');
  assert.ok(url.searchParams.get('fields').includes('cover_i'));
  assert.ok(calls[0].url.includes('%26'));
});

test('api: maps docs, drops invalid ones and duplicates', async () => {
  stubFetch(() => jsonResponse({ docs: [
    { key: '/works/1', title: ' One ', author_name: ['A', '', 5], first_publish_year: 1999, cover_i: 10 },
    { key: '/works/1', title: 'One again' },
    { title: 'No key', first_publish_year: 'x', cover_i: -1 },
    { key: '/works/3', title: '   ' },
    { key: '/works/4' },
    null,
  ] }));
  const books = await api.searchBooks('one');
  assert.deepEqual(books, [
    { id: '/works/1', title: 'One', authors: ['A'], year: 1999, coverId: 10 },
    { id: 'No key-na-unknown', title: 'No key', authors: [], year: null, coverId: null },
  ]);
});

test('api: missing or malformed docs gives an empty list', async () => {
  stubFetch(() => jsonResponse({}));
  assert.deepEqual(await api.searchBooks('abc'), []);
  stubFetch(() => jsonResponse({ docs: 'nope' }));
  assert.deepEqual(await api.searchBooks('abc'), []);
});

test('api: 422 is reported as QUERY_TOO_SHORT', async () => {
  stubFetch(() => jsonResponse({}, 422));
  await assert.rejects(api.searchBooks('abc'), (e) => e.code === 'QUERY_TOO_SHORT');
});

test('api: HTTP 500 and invalid JSON become Network error', async () => {
  stubFetch(() => jsonResponse({}, 500));
  await assert.rejects(api.searchBooks('abc'), /Network error/);
  stubFetch(() => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } }));
  await assert.rejects(api.searchBooks('abc'), /Network error/);
});

test('api: network failure becomes Network error', async () => {
  stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
  await assert.rejects(api.searchBooks('abc'), /Network error/);
});

test('api: cover URLs use sizes and default=false', () => {
  assert.equal(api.coverImageUrl(42, 'M'), 'https://covers.openlibrary.org/b/id/42-M.jpg?default=false');
  assert.equal(api.MIN_QUERY_LENGTH, 3);
});
