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

initDatabase();

const app = express();
app.use(cors());
app.use(
  compression({
    threshold: 512,
    filter: (req, res) => {
      if (req.path === '/api/events') return false; // never buffer SSE
      return compression.filter(req, res);
    },
  })
);
app.use(express.json({ limit: '5mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'absensi-pkg-api', time: new Date().toISOString() });
});

app.use('/api', createApiRouter());

// Serve self-hosted AI face models locally (zero CDN dependency)
const modelsDir = path.join(__dirname, '..', 'models');
if (fs.existsSync(modelsDir)) {
  app.use('/models', express.static(modelsDir, { maxAge: '30d', immutable: true }));
}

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
  console.log(`⚡ Absensi PKG API & Hot-Cache running at http://localhost:${PORT}`);
});
