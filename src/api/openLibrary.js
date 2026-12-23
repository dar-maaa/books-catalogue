/**
 * @typedef {Object} Book
 * @property {string} id Work key, for example "/works/OL27482W".
 * @property {string} title
 * @property {string[]} authors
 * @property {number|null} year
 * @property {number|null} coverId
 */

const SEARCH_URL = 'https://openlibrary.org/search.json';
const RESULT_LIMIT = 24;
const FIELDS = 'key,title,author_name,first_publish_year,cover_i';
const REQUEST_TIMEOUT_MS = 12000;
// Open Library rejects queries shorter than 3 characters with HTTP 422.
export const MIN_QUERY_LENGTH = 3;

/**
 * Cover image for a book. Open Library uses the numeric cover id.
 * @param {number} coverId
 * @returns {string}
 */
export function coverUrl(coverId) {
  return `https://covers.openlibrary.org/b/id/${coverId}.jpg`;
}

/**
 * Sized cover (-M, or -L for retina). `default=false` returns 404 for a missing cover.
 * @param {number} coverId
 * @param {'S'|'M'|'L'} [size]
 * @returns {string}
 */
export function coverImageUrl(coverId, size = 'M') {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false`;
}

/**
 * Search works by title, author or keyword.
 * `fields` keeps the payload small; the query is encoded.
 * @param {string} query
 * @returns {Promise<Book[]>}
 */
export async function searchBooks(query) {
  const url = buildSearchUrl(query);
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status === 422) {
      const error = new Error('Query too short');
      error.code = 'QUERY_TOO_SHORT';
      throw error;
    }

    if (!response.ok) {
      throw new Error('Network error');
    }

    const data = await response.json();
    const docs = Array.isArray(data.docs) ? data.docs : [];
    return uniqueBooks(docs.map(toBook).filter(Boolean));
  } catch (error) {
    if (error && error.code === 'QUERY_TOO_SHORT') {
      throw error;
    }
    throw new Error('Network error');
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * @param {string} query
 * @returns {string}
 */
function buildSearchUrl(query) {
  const q = encodeURIComponent(query.trim());
  return `${SEARCH_URL}?q=${q}&limit=${RESULT_LIMIT}&fields=${FIELDS}`;
}

/**
 * @param {Record<string, unknown>} doc
 * @returns {Book|null}
 */
function toBook(doc) {
  if (!doc || typeof doc.title !== 'string' || doc.title.trim() === '') {
    return null;
  }

  const authors = Array.isArray(doc.author_name)
    ? doc.author_name.filter((name) => typeof name === 'string' && name.trim() !== '')
    : [];

  const year = Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : null;
  const coverId = Number.isInteger(doc.cover_i) && doc.cover_i > 0 ? doc.cover_i : null;
  const id = typeof doc.key === 'string' && doc.key !== ''
    ? doc.key
    : `${doc.title}-${year ?? 'na'}-${authors[0] ?? 'unknown'}`;

  return {
    id,
    title: doc.title.trim(),
    authors,
    year,
    coverId,
  };
}

/**
 * @param {Book[]} books
 * @returns {Book[]}
 */
function uniqueBooks(books) {
  const seen = new Set();
  const unique = [];

  for (const book of books) {
    if (seen.has(book.id)) {
      continue;
    }
    seen.add(book.id);
    unique.push(book);
  }

  return unique;
}
