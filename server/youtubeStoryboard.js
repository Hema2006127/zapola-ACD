// Seek-bar previews for YouTube lessons. YouTube publishes small preview frames ("storyboards")
// for every video as sprite sheets; the spec that describes them is read from the video's page.
// Best effort: if YouTube changes the page or blocks the request, the player just shows the time.

const cache = new Map(); // youtubeId → { at, value }
const TTL_MS = 6 * 60 * 60 * 1000; // the sprite links are signed and stay valid for hours
const FAIL_TTL_MS = 10 * 60 * 1000;

// spec: "<base url with $L and $N>|<level0>|<level1>|..."; each level: "w#h#count#cols#rows#intervalMs#name#sigh"
export function parseStoryboardSpec(spec) {
  const [base, ...levels] = String(spec || '').split('|');
  if (!base || !levels.length) return null;
  const parsed = levels
    .map((lvl, index) => {
      const [w, h, count, cols, rows, interval, name, sigh] = lvl.split('#');
      return {
        index,
        width: Number(w),
        height: Number(h),
        count: Number(count),
        cols: Number(cols),
        rows: Number(rows),
        interval: Number(interval),
        name,
        sigh,
      };
    })
    .filter((l) => l.width > 0 && l.count > 0 && l.cols > 0 && l.rows > 0 && l.name && l.sigh);
  if (!parsed.length) return null;
  // ~160px wide frames look right in a small preview box; fall back to the biggest available
  const level = parsed.find((l) => l.width >= 150) || parsed[parsed.length - 1];
  const perSheet = level.cols * level.rows;
  const sheets = Math.ceil(level.count / perSheet);
  const urls = [];
  for (let n = 0; n < sheets; n++) {
    const file = level.name.replace('$M', String(n));
    urls.push(`${base.replace('$L', String(level.index)).replace('$N', file)}&sigh=${level.sigh}`);
  }
  return {
    width: level.width,
    height: level.height,
    count: level.count,
    cols: level.cols,
    rows: level.rows,
    interval: level.interval, // ms between frames; 0 = spread evenly over the video
    urls,
  };
}

export async function getYouTubeStoryboard(youtubeId) {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(youtubeId || '')) return null;
  const hit = cache.get(youtubeId);
  if (hit && Date.now() - hit.at < (hit.value ? TTL_MS : FAIL_TTL_MS)) return hit.value;

  let value = null;
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${youtubeId}`, {
      headers: {
        'accept-language': 'en-US,en;q=0.8',
        // skip the EU cookie-consent page
        cookie: 'CONSENT=YES+1; SOCS=CAI',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(8000),
    });
    const html = await res.text();
    const m = html.match(/"playerStoryboardSpecRenderer":\{"spec":"([^"]+)"/);
    if (m) value = parseStoryboardSpec(m[1].replace(/\\u0026/g, '&'));
  } catch {
    value = null;
  }
  cache.set(youtubeId, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}
