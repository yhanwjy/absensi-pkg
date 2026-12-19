import express from 'express';
import cors from 'cors';
import compression from 'compression';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
import { createApiRouter } from './routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const TERMINAL_PORT = Number(process.env.TERMINAL_PORT || 4001);

initDatabase();

const apiRouter = createApiRouter();
const modelsDir = path.join(__dirname, '..', 'models');

function applyBaseMiddleware(expressApp) {
  expressApp.use(cors());
  expressApp.use(
    compression({
      threshold: 512,
      filter: (req, res) => {
        if (req.path === '/api/events') return false; // never buffer SSE
        return compression.filter(req, res);
      },
    })
  );
  expressApp.use(express.json({ limit: '5mb' }));
  expressApp.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'absensi-pkg-api', time: new Date().toISOString() });
  });
  expressApp.use('/api', apiRouter);
  if (fs.existsSync(modelsDir)) {
    expressApp.use('/models', express.static(modelsDir, { maxAge: '30d', immutable: true }));
  }
}

const app = express();
applyBaseMiddleware(app);

// Serve production builds if available
const portalDist = path.join(__dirname, '..', '..', 'apps', 'admin-portal', 'dist');
const mobileDist = path.join(__dirname, '..', '..', 'apps', 'mobile-karyawan', 'dist');

const staticCacheOpts = {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    const base = path.basename(filePath);
    if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    }
  },
};

const sendNoCacheHtml = (res, htmlPath) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(htmlPath);
};

if (fs.existsSync(mobileDist)) {
  app.use('/mobile', (req, res, next) => {
    if (req.originalUrl === '/mobile' || req.originalUrl.startsWith('/mobile?')) {
      const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      return res.redirect(301, `/mobile/${qs}`);
    }
    return next();
  });
  app.use('/mobile', express.static(mobileDist, staticCacheOpts));
  app.get('/mobile/{*splat}', (_req, res) => sendNoCacheHtml(res, path.join(mobileDist, 'index.html')));
}

if (fs.existsSync(portalDist)) {
  app.use(express.static(portalDist, staticCacheOpts));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/mobile')) return next();
    sendNoCacheHtml(res, path.join(portalDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`⚡ Absensi PKG Portal & Mobile API running at http://localhost:${PORT}`);
});

// Dedicated Terminal Absen server on separate port (TERMINAL_PORT, default 4001)
if (TERMINAL_PORT && TERMINAL_PORT !== PORT) {
  const terminalApp = express();
  applyBaseMiddleware(terminalApp);

  const sendTerminalOnlyHtml = (res, htmlPath) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    try {
      const raw = fs.readFileSync(htmlPath, 'utf8');
      const injected = raw.replace(
        '<head>',
        '<head><script>window.__TERMINAL_ONLY__=true;</script>'
      );
      res.type('text/html').send(injected);
    } catch {
      res.status(500).send('Terminal build tidak ditemukan.');
    }
  };

  if (fs.existsSync(portalDist)) {
    terminalApp.use(express.static(portalDist, { ...staticCacheOpts, index: false }));
    terminalApp.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/models')) return next();
      sendTerminalOnlyHtml(res, path.join(portalDist, 'index.html'));
    });
  } else {
    terminalApp.get('/', (_req, res) => {
      res.json({ ok: true, mode: 'terminal-only', port: TERMINAL_PORT });
    });
  }

  terminalApp.listen(TERMINAL_PORT, () => {
    console.log(`🖥️  Absensi PKG Terminal Kiosk (Terpisah) running at http://localhost:${TERMINAL_PORT}`);
  });
}
