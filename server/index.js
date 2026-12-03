// Standalone server: local development (`npm run dev`), `npm start`, or any host that runs a
// long-lived Node process (VPS, Render, Railway). Serves the API and the built frontend.
// On Vercel the API runs as a serverless function instead (see api/index.js).
import 'dotenv/config';
if (process.argv.includes('--prod')) {
  process.env.NODE_ENV = 'production';
}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import bcrypt from 'bcryptjs';
import { getStore } from './store.js';
import { createApp } from './app.js';
import { DEFAULT_ADMIN_PASSWORD, isProduction } from './config.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

async function startServer() {
  const store = await getStore();
  const app = createApp(store);

  // Serve the built frontend if dist/ exists (npm run build)
  if (fs.existsSync(DIST_DIR)) {
    // Hashed build files never change → cache for a year; index.html is always revalidated
    app.use('/assets', express.static(path.join(DIST_DIR, 'assets'), { maxAge: '365d', immutable: true }));
    app.use(express.static(DIST_DIR, { maxAge: '7d', setHeaders: (res, file) => file.endsWith('.html') && res.setHeader('Cache-Control', 'no-cache') }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => {
    console.log(`[Zabola Server] Listening on http://localhost:${port} (DB: ${store.provider})`);
  });

  const admin = await store.findUserByUsername('admin');
  if (admin && (await bcrypt.compare(DEFAULT_ADMIN_PASSWORD, admin.password_hash))) {
    console.warn(
      `[SECURITY] The admin account still uses the default password "${DEFAULT_ADMIN_PASSWORD}". ` +
        `Change it from the admin dashboard${isProduction() ? ' NOW — the site is running in production' : ''}.`
    );
  }
}

startServer().catch((err) => {
  console.error('Failed to start Zabola server:', err);
  process.exit(1);
});
