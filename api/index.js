// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json)
// and handled by the same Express app the standalone server uses.
import { getStore } from '../server/store.js';
import { createApp } from '../server/app.js';

let appPromise = null;

function getApp() {
  if (!appPromise) {
    appPromise = getStore()
      .then(createApp)
      .catch((err) => {
        appPromise = null; // retry on the next request instead of caching the failure
        throw err;
      });
  }
  return appPromise;
}

export default async function handler(req, res) {
  let app;
  try {
    app = await getApp();
  } catch (err) {
    console.error('[Vercel] Failed to start the API:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: `تعذر تشغيل الخادم: ${err.message}` }));
    return;
  }
  restoreOriginalUrl(req);
  return app(req, res);
}

// vercel.json rewrites /api/<path> → /api?__path=<path>. Depending on the runtime, req.url is either
// still the original URL or the rewritten one; in the latter case rebuild "/api/<path>?<query>"
// so Express routing sees exactly what the browser requested.
function restoreOriginalUrl(req) {
  const url = new URL(req.url, 'http://localhost');
  const original = url.searchParams.get('__path');
  url.searchParams.delete('__path');
  if (original !== null && (url.pathname === '/api' || url.pathname === '/api/')) {
    const query = url.searchParams.toString();
    req.url = `/api/${original.replace(/^\/+/, '')}${query ? `?${query}` : ''}`;
  } else if (original !== null) {
    const query = url.searchParams.toString();
    req.url = `${url.pathname}${query ? `?${query}` : ''}`;
  }
}
