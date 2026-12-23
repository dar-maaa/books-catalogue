# Simple books catalogue

Live demo: https://dariia-books-catalogue.netlify.app

A small catalogue that searches [Open Library](https://openlibrary.org/), shows the results as cards, and keeps a favorites list in the browser.

## How to run the app

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the address Vite prints, usually http://localhost:5173.

Search from the field (the request waits until you pause typing) or press Find. Use the Author menu to narrow the current results. Hearts add and remove favorites. Light, Dark and Forest are saved in the browser and come back after a reload.

Tests (needs Chrome or Chromium; set `CHROME_PATH` if it is installed elsewhere):

```bash
npm test
```

Production build:

```bash
npm run build
npm run preview
```

`npm run build` writes a `dist` folder with three things: `index.html` (CSS is inside it), one JavaScript file (`app.js`), and an `assets` folder with the icons.

### GitHub Pages

The site is static. `vite.config.js` sets `base` to `./` for the build, so the script, the icons and the page work in a subfolder.

1. Run `npm run build`.
2. In the repository settings, set Pages to deploy from a branch, or upload the contents of `dist` with the GitHub Pages action.
3. Publish the `dist` folder itself, not the project root. The home page is `index.html` inside `dist`.

If the site lives at `https://username.github.io/repo-name/` and relative paths are ever a problem, set `base` in `vite.config.js` to `'/repo-name/'` and build again.

### Netlify

1. New site from the repository (or a manual deploy of the `dist` folder).
2. Base directory: the folder that contains this `package.json`.
3. Build command: `npm run build`.
4. Publish directory: `dist`.

`base: './'` does not need to change for Netlify.

## Folder structure

- `index.html` — page markup: header, search, results, favorites, footer.
- `src/main.js` — events and page state. Connects the other modules.
- `src/style.css` — layout and themes. Colours and fonts come from `src/tokens.css`.
- `src/tokens.css` — the provided colour variables and the Google Fonts import.
- `src/api/` — the Open Library request and the mapping from JSON to a book.
- `src/ui/` — functions that draw cards, the author filter and the favorites list.
- `src/storage/` — reading and writing favorites and the theme in `localStorage`.
- `src/utils/` — debounce, and escaping text that is inserted as HTML.
- `assets/` — `book.svg`, `heart.svg`, `search.svg`. The Vite config copies this folder to `dist/assets`.
- `vite.config.js` — dev server, relative `base`, one JS file, CSS inlined into the HTML.
- `tests/` — unit tests (`node:test`) and browser tests (headless Chrome via `puppeteer-core`).
