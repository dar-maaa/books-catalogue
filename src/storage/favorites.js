const STORAGE_KEY = 'library-favorites';

/**
 * @typedef {Object} StoredBook
 * @property {string} id
 * @property {string} title
 * @property {string[]} authors
 * @property {number|null} year
 * @property {number|null} coverId
 */

/**
 * @returns {StoredBook[]}
 */
export function loadFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(isStoredBook);
  } catch {
    return [];
  }
}

/**
 * @param {StoredBook[]} favorites
 */
export function saveFavorites(favorites) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
}

/**
 * Add the book, or remove it when it is already saved.
 * @param {StoredBook[]} favorites
 * @param {StoredBook} book
 * @returns {StoredBook[]}
 */
export function toggleFavorite(favorites, book) {
  if (favorites.some((item) => item.id === book.id)) {
    return favorites.filter((item) => item.id !== book.id);
  }

  return favorites.concat([toStoredBook(book)]);
}

/**
 * @param {StoredBook[]} favorites
 * @param {string} id
 * @returns {boolean}
 */
export function isSaved(favorites, id) {
  return favorites.some((item) => item.id === id);
}

/**
 * @param {unknown} value
 * @returns {value is StoredBook}
 */
function isStoredBook(value) {
  return Boolean(value)
    && typeof value === 'object'
    && typeof value.id === 'string'
    && typeof value.title === 'string';
}

/**
 * @param {StoredBook} book
 * @returns {StoredBook}
 */
function toStoredBook(book) {
  return {
    id: book.id,
    title: book.title,
    authors: Array.isArray(book.authors) ? book.authors : [],
    year: book.year ?? null,
    coverId: book.coverId ?? null,
  };
}
