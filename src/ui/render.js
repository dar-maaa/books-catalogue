import { coverImageUrl } from '../api/openLibrary.js';
import { isSaved } from '../storage/favorites.js';
import { escapeHtml } from '../utils/escapeHtml.js';

const HEART_PATH = 'M12.6667 9.33333C13.66 8.36 14.6667 7.19333 14.6667 5.66667C14.6667 4.69421 14.2804 3.76158 13.5928 3.07394C12.9051 2.38631 11.9725 2 11 2C9.82671 2 9.00004 2.33333 8.00004 3.33333C7.00004 2.33333 6.17337 2 5.00004 2C4.02758 2 3.09495 2.38631 2.40732 3.07394C1.71968 3.76158 1.33337 4.69421 1.33337 5.66667C1.33337 7.2 2.33337 8.36667 3.33337 9.33333L8.00004 14L12.6667 9.33333Z';

const MESSAGES = {
  idle: '',
  emptyQuery: 'Enter a query',
  short: 'Type at least 3 characters to search',
  loading: 'Loading...',
  empty: 'Nothing found',
  error: 'Network error',
};

/**
 * @param {HTMLSelectElement} select
 * @param {import('../api/openLibrary.js').Book[]} books
 * @param {string} selected
 * @param {boolean} enabled
 * @returns {string} The author value actually kept on the control.
 */
export function renderAuthorFilter(select, books, selected, enabled) {
  const authors = uniqueAuthors(books);
  const options = ['<option value="">All authors</option>'];

  for (const name of authors) {
    options.push(`<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`);
  }

  select.innerHTML = options.join('');
  select.value = authors.includes(selected) ? selected : '';
  // Show the filter only when there are results with authors.
  const showFilter = enabled && authors.length > 0;
  const filterBlock = select.closest('.filters');
  filterBlock.classList.toggle('is-hidden', !showFilter);
  filterBlock.setAttribute('aria-hidden', String(!showFilter));
  select.disabled = false;
  return select.value;
}

/**
 * @param {HTMLElement} list
 * @param {HTMLElement} messageEl
 * @param {import('../api/openLibrary.js').Book[]} visibleBooks
 * @param {{ status: string, favorites: { id: string }[] }} state
 */
export function renderResults(list, messageEl, visibleBooks, state) {
  const showGrid = (state.status === 'results' || state.status === 'loading') && visibleBooks.length > 0;

  if (state.status === 'idle' || state.status === 'emptyQuery') {
    list.innerHTML = '';
    messageEl.hidden = true;
    messageEl.textContent = '';
    return;
  }

  if (!showGrid) {
    list.innerHTML = '';
    messageEl.hidden = false;
    messageEl.classList.toggle('is-error', state.status === 'error');
    messageEl.textContent = messageFor(state.status, visibleBooks.length);
    return;
  }

  messageEl.hidden = true;
  messageEl.classList.remove('is-error');
  list.innerHTML = visibleBooks
    .map((book) => cardHtml(book, isSaved(state.favorites, book.id)))
    .join('');
  bindCovers(list);
}

/**
 * @param {HTMLElement} list
 * @param {HTMLElement} countEl
 * @param {import('../storage/favorites.js').StoredBook[]} favorites
 */
export function renderFavorites(list, countEl, favorites) {
  // Empty favorites show the empty state instead of the counter and the list.
  const isEmpty = favorites.length === 0;
  const emptyEl = list.parentElement.querySelector('.favorites-empty');

  countEl.hidden = isEmpty;
  countEl.textContent = favoritesLabel(favorites.length);
  emptyEl.hidden = !isEmpty;
  list.hidden = isEmpty;

  if (isEmpty) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = favorites.map((book) => favoriteHtml(book)).join('');
  bindCovers(list);
}

// "No cover" placeholder: the tone is hashed from the book, so it stays the same everywhere.
const TONE_COUNT = 6;

function coverTone(book) {
  const text = `${book.id ?? ''}|${book.title ?? ''}`;
  let hash = 5381;
  for (const ch of text) {
    hash = ((hash * 33) ^ ch.codePointAt(0)) >>> 0;
  }
  return hash % TONE_COUNT;
}

function placeholderHtml(book) {
  return `
        <span class="cover-placeholder">
          <span class="cover-placeholder-icon" aria-hidden="true"></span>
          <span class="cover-placeholder-title" aria-hidden="true">${escapeHtml(book.title)}</span>
          <span class="placeholder-label">No cover</span>
        </span>`;
}

/**
 * Covers: fade in after load; on error, or a blank 1x1 image, show "No cover".
 * @param {ParentNode} root
 */
function bindCovers(root) {
  root.querySelectorAll('img[data-cover]').forEach((img) => {
    const onLoad = () => {
      if (img.naturalWidth <= 1 || img.naturalHeight <= 1) {
        showNoCover(img);
        return;
      }
      img.classList.add('is-loaded');
      img.closest('.cover, .fav-cover')?.classList.remove('is-loading');
    };

      if (img.complete && img.naturalWidth > 0) {
      onLoad();
      return;
    }

    img.addEventListener('load', onLoad);
    img.addEventListener('error', () => showNoCover(img));
  });
}

/**
 * @param {HTMLImageElement} img
 */
function showNoCover(img) {
  const frame = img.closest('.cover, .fav-cover');
  img.remove();
  if (!frame || frame.querySelector('.cover-placeholder')) {
    return;
  }
  frame.classList.remove('is-loading');
  frame.classList.add('is-placeholder');
  frame.insertAdjacentHTML('afterbegin', placeholderHtml({ id: frame.dataset.bookId, title: frame.dataset.title }));
}

/**
 * @param {import('../api/openLibrary.js').Book} book
 * @returns {string}
 */
function coverImgHtml(book) {
  return `<img
          data-cover
          src="${coverImageUrl(book.coverId, 'M')}"
          srcset="${coverImageUrl(book.coverId, 'M')} 1x, ${coverImageUrl(book.coverId, 'L')} 2x"
          alt="Cover of ${escapeHtml(book.title)}"
          width="180"
          height="270"
          loading="lazy"
          decoding="async"
        >`;
}

/**
 * @param {string} status
 * @param {number} visibleCount
 * @returns {string}
 */
function messageFor(status, visibleCount) {
  if (status === 'results' && visibleCount === 0) {
    return MESSAGES.empty;
  }
  return MESSAGES[status] ?? '';
}

/**
 * @param {import('../api/openLibrary.js').Book} book
 * @param {boolean} saved
 * @returns {string}
 */
function cardHtml(book, saved) {
  const placeholder = book.coverId ? ' is-loading' : ' is-placeholder';
  const cover = book.coverId ? coverImgHtml(book) : placeholderHtml(book);

  return `
    <article class="card">
      <div class="cover${placeholder}" data-tone="${coverTone(book)}" data-book-id="${escapeHtml(book.id)}" data-title="${escapeHtml(book.title)}">
        ${cover}
        ${heartButton(book.id, saved)}
      </div>
      <div class="card-body">
        <h3 class="card-title">${escapeHtml(book.title)}</h3>
        <p class="card-author">${escapeHtml(formatAuthors(book.authors))}</p>
        <p class="card-year">${book.year ?? '—'}</p>
      </div>
    </article>`;
}

/**
 * @param {import('../storage/favorites.js').StoredBook} book
 * @returns {string}
 */
function favoriteHtml(book) {
  const cover = book.coverId ? coverImgHtml(book) : placeholderHtml(book);

  return `
    <li class="fav-item">
      <div class="fav-cover${book.coverId ? ' is-loading' : ' is-placeholder'}" data-tone="${coverTone(book)}" data-book-id="${escapeHtml(book.id)}" data-title="${escapeHtml(book.title)}">${cover}</div>
      <div class="fav-text">
        <p class="fav-title">${escapeHtml(book.title)}</p>
        <p class="fav-author">${escapeHtml(formatAuthors(book.authors))}</p>
        <p class="fav-year">${book.year ?? '—'}</p>
      </div>
      ${heartButton(book.id, true)}
    </li>`;
}

/**
 * @param {string} id
 * @param {boolean} saved
 * @returns {string}
 */
function heartButton(id, saved) {
  const label = saved ? 'Remove from favorites' : 'Add to favorites';
  return `
    <button
      type="button"
      class="heart-btn${saved ? ' is-active' : ''}"
      data-action="toggle-favorite"
      data-id="${escapeHtml(id)}"
      aria-pressed="${saved ? 'true' : 'false'}"
      aria-label="${label}"
    >
      <svg class="heart-svg" viewBox="0 0 16 16" aria-hidden="true">
        <path d="${HEART_PATH}"></path>
      </svg>
    </button>`;
}

/**
 * @param {string[]|undefined} authors
 * @returns {string}
 */
function formatAuthors(authors) {
  if (!authors || authors.length === 0) {
    return 'Unknown author';
  }
  if (authors.length <= 2) {
    return authors.join(', ');
  }
  return `${authors.slice(0, 2).join(', ')}…`;
}

/**
 * @param {import('../api/openLibrary.js').Book[]} books
 * @returns {string[]}
 */
function uniqueAuthors(books) {
  const names = new Set();
  for (const book of books) {
    for (const name of book.authors || []) {
      names.add(name);
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/**
 * @param {number} count
 * @returns {string}
 */
function favoritesLabel(count) {
  if (count === 1) {
    return '1 book saved';
  }
  return `${count} books saved`;
}
