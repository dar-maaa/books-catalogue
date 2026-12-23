import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = 4187;
const BASE = 'http://127.0.0.1:' + PORT + '/';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 2x3 red PNG and 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGM4YWAARAwoFABMfQbxBn7rcwAAAABJRU5ErkJggg==', 'base64');
const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGM4YWAAAALsASnSYQuNAAAAAElFTkSuQmCC', 'base64');

let server;
let browser;

before(async () => {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT, stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try { await fetch(BASE); break; } catch { await sleep(100); }
  }
  const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
  assert.ok(executablePath, 'Chrome not found; set CHROME_PATH');
  browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
});

after(async () => {
  await browser?.close();
  server?.kill();
});

// Per-page fake of the Open Library HTTP boundary.
let page;
let api;
let pageErrors;

function doc(key, title, authors, year = 2001, cover = 100) {
  return { key, title, author_name: authors, first_publish_year: year, cover_i: cover };
}
const DEFAULT_DOCS = [
  doc('/works/1', 'Dune', ['Frank Herbert'], 1965, 101),
  doc('/works/2', 'Dune Messiah', ['Frank Herbert'], 1969, null),
  doc('/works/3', 'Foundation', ['Isaac Asimov', 'Someone Else'], 1951, 103),
  doc('/works/4', 'Hyperion', ['Dan Simmons'], 1989, 104),
];

beforeEach(async () => {
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  api = { calls: [], handler: null, cover: 'ok' };
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const url = req.url();
    if (url.startsWith('https://openlibrary.org/search.json')) {
      api.calls.push(url);
      const q = new URL(url).searchParams.get('q');
      const reply = api.handler ? await api.handler(q, req) : { status: 200, body: { docs: DEFAULT_DOCS } };
      if (reply === 'pending') return;
      if (reply === 'abort') return req.abort('failed');
      return req.respond({
        status: reply.status ?? 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {}),
      });
    }
    if (url.startsWith('https://covers.openlibrary.org/')) {
      if (api.cover === 'missing') return req.respond({ status: 404, body: '' });
      if (api.cover === 'blank') return req.respond({ status: 200, contentType: 'image/png', body: PNG_1x1 });
      return req.respond({ status: 200, contentType: 'image/png', body: PNG });
    }
    if (url.startsWith(BASE) || url.startsWith('data:')) return req.continue();
    // Fonts and anything else external: keep tests offline.
    return req.abort('blockedbyclient');
  });
});

afterEach(async () => {
  const errors = pageErrors;
  await page.close();
  assert.deepEqual(errors, [], 'page errors');
});

async function open(storage = {}) {
  await page.evaluateOnNewDocument((entries) => {
    if (!sessionStorage.getItem('__seeded')) {
      localStorage.clear();
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
      sessionStorage.setItem('__seeded', '1');
    }
  }, storage);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('html.ready');
}

const type = async (text) => {
  await page.focus('#search-input');
  // Select the whole value (triple click does not select inside <input type=search>).
  await page.$eval('#search-input', (el) => el.select());
  if (text === '') await page.keyboard.press('Backspace');
  else await page.keyboard.type(text);
};
const submitEnter = () => page.keyboard.press('Enter');
const cards = () => page.$$eval('#results-list .card', (els) => els.map((c) => c.querySelector('.card-title').textContent));
const introStatus = () => page.$eval('#intro-status', (el) => el.textContent);
const hasQuery = () => page.$eval('body', (b) => b.classList.contains('has-query'));
async function waitForCards(n) {
  await page.waitForFunction((n) => document.querySelectorAll('#results-list .card').length === n, {}, n);
}
async function waitIntro(text) {
  await page.waitForFunction((t) => document.querySelector('#intro-status').textContent === t, {}, text);
}
async function searchAndWait(q, n = 4) {
  await type(q);
  await submitEnter();
  await waitForCards(n);
}

test('start state: centred, no messages, input focused, no API call', async () => {
  await open();
  assert.equal(await hasQuery(), false);
  assert.equal(await introStatus(), '');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'search-input');
  assert.equal(await page.$eval('.filters', (el) => el.classList.contains('is-hidden')), true);
  assert.equal(api.calls.length, 0);
});

test('empty submit with Enter shows "Enter a query", no request, focus stays', async () => {
  await open();
  await page.focus('#search-input');
  await submitEnter();
  await waitIntro('Enter a query');
  await sleep(500);
  assert.equal(api.calls.length, 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'search-input');
  assert.equal(await hasQuery(), false);
});

test('empty submit with Find click shows "Enter a query" and no request', async () => {
  await open();
  await page.click('.find-btn');
  await waitIntro('Enter a query');
  await sleep(500);
  assert.equal(api.calls.length, 0);
});

test('whitespace-only submit is treated as empty', async () => {
  await open();
  await type('     ');
  await submitEnter();
  await waitIntro('Enter a query');
  await sleep(500);
  assert.equal(api.calls.length, 0);
  await page.click('.find-btn');
  await waitIntro('Enter a query');
  assert.equal(api.calls.length, 0);
});

test('short queries (1–2 chars, padded) show the hint and send no request', async () => {
  await open();
  for (const q of ['a', 'ab', '  a ', ' x']) {
    await type(q);
    await submitEnter();
    await waitIntro('Type at least 3 characters to search');
    await sleep(450);
    assert.equal(api.calls.length, 0, q);
    assert.deepEqual(await cards(), []);
  }
});

test('typing searches after the 400 ms debounce', async () => {
  await open();
  await type('dune');
  await sleep(200);
  assert.equal(api.calls.length, 0);
  await waitForCards(4);
  assert.equal(api.calls.length, 1);
  assert.equal(await hasQuery(), true);
});

test('rapid typing sends a single request for the final text', async () => {
  await open();
  await page.focus('#search-input');
  for (const ch of 'foundation') {
    await page.keyboard.type(ch);
    await sleep(60);
  }
  await waitForCards(4);
  await sleep(500);
  assert.equal(api.calls.length, 1);
  assert.equal(new URL(api.calls[0]).searchParams.get('q'), 'foundation');
});

test('Enter cancels the pending debounce: exactly one request', async () => {
  await open();
  await type('dune');
  await submitEnter();
  await waitForCards(4);
  await sleep(700);
  assert.equal(api.calls.length, 1);
});

test('Find click cancels the pending debounce: exactly one request', async () => {
  await open();
  await type('dune');
  await page.click('.find-btn');
  await waitForCards(4);
  await sleep(700);
  assert.equal(api.calls.length, 1);
});

test('clearing the input after results resets to the idle start state', async () => {
  await open();
  await searchAndWait('dune');
  await type('');
  await page.waitForFunction(() => !document.body.classList.contains('has-query'));
  await sleep(500);
  assert.deepEqual(await cards(), []);
  assert.equal(await introStatus(), '');
  assert.equal(await page.$eval('.filters', (el) => el.classList.contains('is-hidden')), true);
  assert.equal(api.calls.length, 1);
});

test('race: a slow earlier response does not overwrite a newer query', async () => {
  await open();
  let releaseSlow;
  api.handler = (q) => {
    if (q === 'slow') return new Promise((r) => { releaseSlow = () => r({ body: { docs: [doc('/works/s', 'Slow result', ['S'])] } }); });
    return { body: { docs: [doc('/works/f1', 'Fast one', ['F']), doc('/works/f2', 'Fast two', ['F'])] } };
  };
  await type('slow');
  await submitEnter();
  while (!releaseSlow) await sleep(20);
  await type('fast');
  await submitEnter();
  await waitForCards(2);
  releaseSlow();
  await sleep(400);
  assert.deepEqual(await cards(), ['Fast one', 'Fast two']);
  assert.equal(api.calls.length, 2);
});

test('race: clearing the input while a request is pending ignores the late response', async () => {
  await open();
  let release;
  api.handler = () => new Promise((r) => { release = () => r({ body: { docs: DEFAULT_DOCS } }); });
  await type('dune');
  await submitEnter();
  while (!release) await sleep(20);
  await type('');
  release();
  await sleep(400);
  assert.deepEqual(await cards(), []);
  assert.equal(await hasQuery(), false);
  assert.equal(await introStatus(), '');
});

test('special characters are URL-encoded in the request', async () => {
  await open();
  const q = 'a&b=c #d?e "f" <g> café 日本語';
  await type(q);
  await submitEnter();
  await waitForCards(4);
  assert.equal(new URL(api.calls[0]).searchParams.get('q'), q);
  assert.ok(!api.calls[0].includes(' #'));
});

test('XSS payload in the query is shown as text in "No books match"', async () => {
  await open();
  api.handler = () => ({ body: { docs: [] } });
  const q = '<img src=x onerror="window.__xss=1"><script>window.__xss=1<\/script>';
  await type(q);
  await submitEnter();
  await waitIntro('No books match \u201C' + q + '\u201D. Try a different title or author.');
  assert.equal(await page.$eval('#intro-status', (el) => el.children.length), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
});

test('XSS payload in titles and authors is rendered as text', async () => {
  await open();
  const evil = '<img src=x onerror="window.__xss=1">';
  api.handler = () => ({ body: { docs: [doc('/works/"><svg onload=alert(1)>', evil, [evil + ' & "quoted"'], 2000, null)] } });
  await searchAndWait('evil', 1);
  assert.deepEqual(await cards(), [evil]);
  assert.equal(await page.$eval('.card-author', (el) => el.textContent), evil + ' & "quoted"');
  assert.equal(await page.$$eval('#results-list img[src="x"], #results-list script, #results-list svg[onload]', (e) => e.length), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  const options = await page.$$eval('#author-filter option', (els) => els.map((o) => o.textContent));
  assert.deepEqual(options, ['All authors', evil + ' & "quoted"']);
  await page.$eval('#results-list .heart-btn', (b) => b.click());
  assert.equal(await page.$eval('.fav-title', (el) => el.textContent), evil);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
});

test('no results: message with the query, centred layout restored', async () => {
  await open();
  await searchAndWait('dune');
  api.handler = () => ({ body: { docs: [] } });
  await type('zzzzqqq');
  await submitEnter();
  await waitIntro('No books match \u201Czzzzqqq\u201D. Try a different title or author.');
  assert.equal(await hasQuery(), false);
  assert.deepEqual(await cards(), []);
  assert.equal(await page.$eval('.filters', (el) => el.classList.contains('is-hidden')), true);
});

test('loading state is shown while the first request is pending', async () => {
  await open();
  api.handler = () => 'pending';
  await type('dune');
  await submitEnter();
  await waitIntro('Searching...');
});

test('API 422 shows the short-query hint', async () => {
  await open();
  api.handler = () => ({ status: 422, body: {} });
  await type('abc');
  await submitEnter();
  await waitIntro('Type at least 3 characters to search');
});

test('HTTP 500 shows Network error', async () => {
  await open();
  api.handler = () => ({ status: 500, body: {} });
  await type('abc');
  await submitEnter();
  await waitIntro('Network error');
  assert.equal(await page.$eval('#intro-status', (el) => el.classList.contains('is-error')), true);
});

test('network failure shows Network error, and a retry recovers', async () => {
  await open();
  api.handler = () => 'abort';
  await type('abc');
  await submitEnter();
  await waitIntro('Network error');
  api.handler = null;
  await page.click('.find-btn');
  await waitForCards(4);
  assert.equal(await hasQuery(), true);
});

test('HTTP 500 after results returns to the centred error state', async () => {
  await open();
  await searchAndWait('dune');
  api.handler = () => ({ status: 503, body: {} });
  await type('other');
  await submitEnter();
  await waitIntro('Network error');
  assert.equal(await hasQuery(), false);
});

test('request timeout (12 s) shows Network error', { timeout: 25000 }, async () => {
  await open();
  api.handler = () => 'pending';
  await type('abc');
  await submitEnter();
  await waitIntro('Searching...');
  await page.waitForFunction(() => document.querySelector('#intro-status').textContent === 'Network error', { timeout: 16000 });
});

test('author filter: unique sorted authors, filters cards, resets on a new search', async () => {
  await open();
  await searchAndWait('books');
  const options = await page.$$eval('#author-filter option', (els) => els.map((o) => o.value));
  assert.deepEqual(options, ['', 'Dan Simmons', 'Frank Herbert', 'Isaac Asimov', 'Someone Else']);
  assert.equal(await page.$eval('.filters', (el) => el.classList.contains('is-hidden')), false);

  await page.select('#author-filter', 'Frank Herbert');
  assert.deepEqual(await cards(), ['Dune', 'Dune Messiah']);
  await page.select('#author-filter', 'Someone Else');
  assert.deepEqual(await cards(), ['Foundation']);
  await page.select('#author-filter', '');
  assert.equal((await cards()).length, 4);

  await page.select('#author-filter', 'Dan Simmons');
  api.handler = () => ({ body: { docs: [doc('/works/9', 'Neuromancer', ['William Gibson'])] } });
  await type('neuro');
  await submitEnter();
  await waitForCards(1);
  assert.equal(await page.$eval('#author-filter', (el) => el.value), '');
  assert.deepEqual(await page.$$eval('#author-filter option', (els) => els.map((o) => o.value)), ['', 'William Gibson']);
});

test('author filter keeps books without authors out of the filtered view', async () => {
  await open();
  api.handler = () => ({ body: { docs: [doc('/works/1', 'A', ['X']), { key: '/works/2', title: 'No author book' }] } });
  await searchAndWait('abc', 2);
  await page.select('#author-filter', 'X');
  assert.deepEqual(await cards(), ['A']);
});

const favCount = () => page.$eval('#favorites-count', (el) => (el.hidden ? null : el.textContent));
const favTitles = () => page.$$eval('#favorites-list .fav-title', (els) => els.map((e) => e.textContent));
const favEmptyHidden = () => page.$eval('#favorites-empty', (el) => el.hidden);

test('favorites: add/remove from results, counter and empty state', async () => {
  await open();
  assert.equal(await favEmptyHidden(), false);
  assert.equal(await favCount(), null);
  await searchAndWait('dune');
  const hearts = await page.$$('#results-list .heart-btn');
  await hearts[0].evaluate((b) => b.click());
  assert.deepEqual(await favTitles(), ['Dune']);
  assert.equal(await favCount(), '1 book saved');
  assert.equal(await favEmptyHidden(), true);
  assert.equal(await page.$eval('#results-list .heart-btn', (b) => b.getAttribute('aria-pressed')), 'true');

  await (await page.$$('#results-list .heart-btn'))[2].evaluate((b) => b.click());
  assert.deepEqual(await favTitles(), ['Dune', 'Foundation']);
  assert.equal(await favCount(), '2 books saved');

  await (await page.$$('#results-list .heart-btn'))[0].evaluate((b) => b.click());
  assert.deepEqual(await favTitles(), ['Foundation']);
  assert.equal(await favCount(), '1 book saved');
  assert.equal(await page.$eval('#results-list .heart-btn', (b) => b.getAttribute('aria-pressed')), 'false');
});

test('favorites: removing from the favorites panel updates results heart and empty state', async () => {
  await open();
  await searchAndWait('dune');
  await (await page.$$('#results-list .heart-btn'))[0].evaluate((b) => b.click());
  await page.$eval('#favorites-list .heart-btn', (b) => b.click());
  assert.deepEqual(await favTitles(), []);
  assert.equal(await favEmptyHidden(), false);
  assert.equal(await favCount(), null);
  assert.equal(await page.$eval('#results-list .heart-btn', (b) => b.getAttribute('aria-pressed')), 'false');
});

test('favorites: persist across reload', async () => {
  await open();
  await searchAndWait('dune');
  await (await page.$$('#results-list .heart-btn'))[1].evaluate((b) => b.click());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('html.ready');
  assert.deepEqual(await favTitles(), ['Dune Messiah']);
  assert.equal(await favCount(), '1 book saved');
  // Same book saved state is reflected in new results.
  await searchAndWait('dune');
  assert.equal(await page.$$eval('#results-list .heart-btn', (b) => b[1].getAttribute('aria-pressed')), 'true');
});

test('favorites: corrupted localStorage is ignored gracefully', async () => {
  await open({ 'library-favorites': '{not json' });
  assert.equal(await favEmptyHidden(), false);
  await searchAndWait('dune');
  await (await page.$$('#results-list .heart-btn'))[0].evaluate((b) => b.click());
  assert.deepEqual(await favTitles(), ['Dune']);
});

test('favorites: invalid entries in stored array are dropped', async () => {
  await open({ 'library-favorites': JSON.stringify([null, 7, { id: 1 }, { id: '/works/7', title: 'Kept', authors: ['K'], year: null, coverId: null }]) });
  assert.deepEqual(await favTitles(), ['Kept']);
  assert.equal(await favCount(), '1 book saved');
});

const theme = () => page.$eval('html', (h) => h.dataset.theme || 'light');

test('theme: switching Light / Dark / Forest, active state and persistence', async () => {
  await open();
  assert.equal(await theme(), 'light');
  for (const t of ['dark', 'forest', 'light']) {
    await page.click('[data-theme-choice="' + t + '"]');
    assert.equal(await theme(), t);
    assert.equal(await page.$eval('[data-theme-choice="' + t + '"]', (b) => b.getAttribute('aria-pressed')), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('library-theme')), t);
  }
  await page.click('[data-theme-choice="forest"]');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await theme(), 'forest');
  assert.equal(await page.$eval('[data-theme-choice="forest"]', (b) => b.getAttribute('aria-pressed')), 'true');
});

test('theme: invalid stored value falls back to light', async () => {
  await open({ 'library-theme': 'neon' });
  assert.equal(await theme(), 'light');
  assert.equal(await page.$eval('[data-theme-choice="light"]', (b) => b.getAttribute('aria-pressed')), 'true');
});

test('theme: stored dark theme is applied before the app renders', async () => {
  await open({ 'library-theme': 'dark' });
  assert.equal(await theme(), 'dark');
});

test('theme menu on mobile: opens, chooses a theme, closes with Escape', async () => {
  await page.setViewport({ width: 390, height: 800 });
  await open();
  await page.click('#theme-menu-btn');
  assert.equal(await page.$eval('#theme-menu-btn', (b) => b.getAttribute('aria-expanded')), 'true');
  await page.click('.theme-menu [data-theme-choice="dark"]');
  assert.equal(await theme(), 'dark');
  assert.equal(await page.$eval('#theme-menu-btn', (b) => b.getAttribute('aria-expanded')), 'false');
  await page.click('#theme-menu-btn');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#theme-menu-btn', (b) => b.getAttribute('aria-expanded')), 'false');
});

test('covers: missing cover_i shows the "No cover" placeholder', async () => {
  await open();
  await searchAndWait('dune');
  const second = await page.$$eval('#results-list .card', (els) => {
    const c = els[1].querySelector('.cover');
    return { placeholder: c.classList.contains('is-placeholder'), text: c.textContent.replace(/\s+/g, ' ').trim(), imgs: c.querySelectorAll('img').length };
  });
  assert.equal(second.placeholder, true);
  assert.equal(second.imgs, 0);
  assert.ok(second.text.includes('No cover'));
});

test('covers: a valid cover loads and is marked loaded', async () => {
  await open();
  await searchAndWait('dune');
  await page.waitForSelector('#results-list .card img.is-loaded');
  const src = await page.$eval('#results-list .card img', (i) => i.getAttribute('src'));
  assert.equal(src, 'https://covers.openlibrary.org/b/id/101-M.jpg?default=false');
});

test('covers: broken cover (404) falls back to "No cover"', async () => {
  api.cover = 'missing';
  await open();
  await searchAndWait('dune');
  await page.waitForFunction(() => document.querySelectorAll('#results-list .cover.is-placeholder').length === 4);
  assert.equal(await page.$$eval('#results-list img[data-cover]', (i) => i.length), 0);
});

test('covers: blank 1x1 cover falls back to "No cover"', async () => {
  api.cover = 'blank';
  await open();
  await searchAndWait('dune');
  await page.waitForFunction(() => document.querySelectorAll('#results-list .cover.is-placeholder').length === 4);
});

test('covers: broken cover in favorites also falls back', async () => {
  await open();
  await searchAndWait('dune');
  await (await page.$$('#results-list .heart-btn'))[0].evaluate((b) => b.click());
  api.cover = 'missing';
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('#favorites-list .fav-cover')?.classList.contains('is-placeholder'));
});

test('search form docks into the header when results are scrolled past', async () => {
  await open();
  api.handler = () => ({ body: { docs: Array.from({ length: 24 }, (_, i) => doc('/works/d' + i, 'Book ' + i, ['Author ' + i])) } });
  await searchAndWait('books', 24);
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.waitForFunction(() => document.body.classList.contains('search-docked'));
  assert.equal(await page.$eval('#search-form', (f) => f.parentElement.classList.contains('header')), true);
  await type('');
  await page.waitForFunction(() => !document.body.classList.contains('search-docked'));
  assert.equal(await page.$eval('#search-form', (f) => f.parentElement.classList.contains('search-slot')), true);
});
