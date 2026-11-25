import express from 'express';
import compression from 'compression';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const buildPath = resolve(here, '../web-build');
const port = Number(process.env.WEB_PORT || 8084);
const app = express();
app.disable('x-powered-by');
app.use(compression());
app.get('/healthz', (_req, res) => res.json({ ok: true, service: 'cm-library-web' }));
app.use(express.static(buildPath, {
  index: false,
  setHeaders(res, filePath) {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
    else if (filePath.includes('_expo\\static\\')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
app.get(['/libraries','/libraries/'], (_req, res) => res.sendFile(resolve(buildPath, 'libraries/index.html')));
app.get(['/about','/about/'], (_req, res) => res.sendFile(resolve(buildPath, 'about/index.html')));
app.get(['/contact','/contact/'], (_req, res) => res.sendFile(resolve(buildPath, 'contact/index.html')));
app.get(['/privacy','/privacy/'], (_req, res) => res.sendFile(resolve(buildPath, 'privacy/index.html')));
app.get('/', (_req, res) => res.sendFile(resolve(buildPath, 'site/index.html')));
app.get('/app', (_req, res) => res.sendFile(resolve(buildPath, 'index.html')));
app.get('/app/{*splat}', (_req, res) => res.sendFile(resolve(buildPath, 'index.html')));
app.get('/login', (_req, res) => res.sendFile(resolve(buildPath, 'index.html')));
app.get('/signup', (_req, res) => res.sendFile(resolve(buildPath, 'index.html')));
app.get('/reset-password', (_req, res) => res.sendFile(resolve(buildPath, 'index.html')));
app.get('/{*splat}', (_req, res) => res.sendFile(resolve(buildPath, 'index.html')));
app.listen(port, '0.0.0.0', () => console.log(`CM Library app: http://localhost:${port}`));
