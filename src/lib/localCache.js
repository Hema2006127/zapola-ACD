// Tiny "show the last copy instantly, then refresh" cache for public data
// (course catalog, platform settings). Never used for anything secret — the server
// still checks access on every protected request.
const PREFIX = 'zabola_cache_v1:';

export function readCache(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeCache(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // storage full / private mode — caching is optional
  }
}
