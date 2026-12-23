import { cpSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { defineConfig } from 'vite';

const MIME = {
  '.svg': 'image/svg+xml',
};

// Serve /assets during dev and copy it to dist/assets on build.
function projectAssets() {
  const sourceDir = resolve('assets');

  return {
    name: 'project-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let pathname = '';
        try {
          pathname = decodeURIComponent((req.url || '').split('?')[0]);
        } catch {
          next();
          return;
        }

        if (!pathname.startsWith('/assets/')) {
          next();
          return;
        }

        const filePath = resolve(sourceDir, pathname.slice('/assets/'.length));
        const inside = filePath.startsWith(sourceDir + sep);
        if (!inside || !existsSync(filePath) || !statSync(filePath).isFile()) {
          next();
          return;
        }

        res.setHeader('Content-Type', MIME[extname(filePath)] || 'application/octet-stream');
        createReadStream(filePath).pipe(res);
      });
    },
    closeBundle() {
      const target = resolve('dist/assets');
      mkdirSync(target, { recursive: true });
      cpSync(sourceDir, target, { recursive: true });
    },
  };
}

// Inline the extracted CSS into index.html.
function inlineCss() {
  return {
    name: 'inline-css',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) {
          return html;
        }

        let css = '';
        for (const fileName of Object.keys(bundle)) {
          const item = bundle[fileName];
          if (item.type === 'asset' && fileName.endsWith('.css')) {
            css += typeof item.source === 'string' ? item.source : '';
            delete bundle[fileName];
          }
        }

        if (!css) {
          return html;
        }

        const safeCss = css.replace(/<\/style/gi, '<\\/style');
        // Only drop the bundled CSS file link; keep external stylesheets (Google Fonts).
        const withoutLink = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>\s*/gi, (tag) =>
          /href="https?:\/\//i.test(tag) ? tag : '',
        );
        return withoutLink.replace('</head>', `<style>\n${safeCss}\n</style>\n</head>`);
      },
    },
  };
}

export default defineConfig(({ command }) => ({
  // Relative base so the build works in a subfolder (GitHub Pages).
  base: command === 'build' ? './' : '/',
  publicDir: false,
  plugins: [projectAssets(), inlineCss()],
  build: {
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    rolldownOptions: {
      output: {
        entryFileNames: 'app.js',
        chunkFileNames: 'chunks/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
}));
