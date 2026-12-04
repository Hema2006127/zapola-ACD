// What's behind a Google Drive lesson link: a video, a PDF, another file, or a folder (and how many
// videos / PDFs are inside it, sub-folders included). Read from Drive's public pages, so it only
// works for links shared as "Anyone with the link" — anything else is reported as not public.
// Results are saved in the settings table (key "drive_info": { [embedUrl]: info }).

const UA = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'accept-language': 'en-US,en;q=0.8',
};
export const DRIVE_INFO_KEY = 'drive_info';
const RECHECK_MS = 3 * 24 * 60 * 60 * 1000; // folders change: look again every few days
const RETRY_FAILED_MS = 6 * 60 * 60 * 1000;
const MAX_FOLDERS = 40;

const VIDEO_EXT = /\.(mp4|m4v|mkv|mov|avi|webm|wmv|flv|3gp|mpe?g)$/i;

function classify(name = '', mime = '') {
  if (/^video\//i.test(mime) || VIDEO_EXT.test(name)) return 'video';
  if (/pdf/i.test(mime) || /\.pdf$/i.test(name)) return 'pdf';
  return 'file';
}

const decode = (s) =>
  String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();

async function get(url, ms = 8000) {
  return fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(ms) });
}

// One folder page → its files and sub-folders (cached for a few minutes: students click around a lot)
const folderCache = new Map(); // id → { at, items }
const FOLDER_CACHE_MS = 5 * 60 * 1000;
export async function readFolderCached(id) {
  const hit = folderCache.get(id);
  if (hit && Date.now() - hit.at < FOLDER_CACHE_MS) return hit.items;
  const items = await readFolder(id);
  folderCache.set(id, { at: Date.now(), items });
  if (folderCache.size > 300) folderCache.delete(folderCache.keys().next().value);
  return items;
}

// Is `targetId` the folder `rootId` itself or somewhere inside it?
export async function folderIsInside(rootId, targetId) {
  if (rootId === targetId) return true;
  const queue = [rootId];
  const seen = new Set();
  while (queue.length && seen.size < MAX_FOLDERS) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const items = (await readFolderCached(id)) || [];
    for (const it of items) {
      if (!it.isFolder) continue;
      if (it.id === targetId) return true;
      queue.push(it.id);
    }
  }
  return false;
}

export { classify as classifyDriveItem };

async function readFolder(id) {
  const res = await get(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  const html = await res.text();
  if (!html.includes('flip-entries')) return null; // sign-in page / not shared
  const entries = html.split('class="flip-entry"').slice(1);
  return entries.map((chunk) => {
    const entryId = chunk.match(/id="entry-([^"]+)"/)?.[1] || '';
    const name = decode(chunk.match(/class="flip-entry-title">([^<]*)</)?.[1]);
    const isFolder = /aria-label="Folder"|\/drive\/folders\//.test(chunk);
    const mime = chunk.match(/\/type\/([a-z]+\/[^"'\s]+)/i)?.[1] || '';
    return { id: entryId, name, isFolder, mime };
  });
}

async function inspectFolder(rootId) {
  const counts = { videos: 0, pdfs: 0, files: 0, folders: 0 };
  const queue = [rootId];
  const seen = new Set();
  let first = true;
  while (queue.length && seen.size < MAX_FOLDERS) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const items = await readFolder(id);
    if (!items) {
      if (first) return { kind: 'folder', public: false };
      continue;
    }
    first = false;
    for (const it of items) {
      if (it.isFolder) {
        counts.folders += 1;
        if (it.id) queue.push(it.id);
      } else {
        const k = classify(it.name, it.mime);
        if (k === 'video') counts.videos += 1;
        else if (k === 'pdf') counts.pdfs += 1;
        else counts.files += 1;
      }
    }
  }
  return { kind: 'folder', public: true, ...counts };
}

async function inspectFile(id) {
  const res = await get(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download`);
  if (!res.ok) {
    // 404 = deleted / wrong link, 403 = not shared — either way students can't open it
    res.body?.cancel().catch(() => {});
    return { kind: 'file', public: false };
  }
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) {
    // a small public file: the name is in the download header
    const cd = res.headers.get('content-disposition') || '';
    const name = decodeURIComponent(cd.match(/filename\*=UTF-8''([^;]+)/i)?.[1] || '') || cd.match(/filename="([^"]+)"/i)?.[1] || '';
    res.body?.cancel().catch(() => {});
    return { kind: classify(name, type), public: true, name };
  }
  const html = await res.text();
  if (/accounts\.google\.com|ServiceLogin|signin/i.test(html.slice(0, 3000))) return { kind: 'file', public: false };
  // big public file: Drive's "can't scan for viruses" page shows "<a …>name.mp4</a> (1.2G)"
  const name = decode(html.match(/<a[^>]*>([^<]+\.[A-Za-z0-9]{2,5})<\/a>\s*\(/)?.[1] || html.match(/<title>([^<]+?)(?: - Google Drive)?<\/title>/)?.[1]);
  return { kind: name ? classify(name) : 'file', public: true, name };
}

export async function inspectDriveUrl(embedUrl) {
  const url = String(embedUrl || '');
  try {
    const folderId = url.match(/embeddedfolderview\?id=([^&#]+)/)?.[1];
    if (folderId) return { ...(await inspectFolder(folderId)), checked_at: Date.now() };
    const fileId = url.match(/\/file\/d\/([^/?#]+)/)?.[1];
    if (fileId) return { ...(await inspectFile(fileId)), checked_at: Date.now() };
    if (url.includes('docs.google.com')) return { kind: 'doc', public: true, checked_at: Date.now() };
  } catch {
    // network error / timeout → try again later
  }
  return { kind: 'unknown', failed: true, checked_at: Date.now() };
}

export async function readDriveInfoMap(store) {
  try {
    const map = JSON.parse((await store.getSetting(DRIVE_INFO_KEY, '{}')) || '{}');
    return map && typeof map === 'object' ? map : {};
  } catch {
    return {};
  }
}

export function needsCheck(info) {
  if (!info) return true;
  const age = Date.now() - Number(info.checked_at || 0);
  return age > (info.failed || info.public === false ? RETRY_FAILED_MS : RECHECK_MS);
}

// Inspects the given links (4 at a time) and saves the results. Returns the updated map.
export async function refreshDriveInfo(store, urls) {
  const list = [...new Set(urls.filter(Boolean))];
  const results = {};
  for (let i = 0; i < list.length; i += 4) {
    const batch = list.slice(i, i + 4);
    const infos = await Promise.all(batch.map((u) => inspectDriveUrl(u)));
    batch.forEach((u, j) => (results[u] = infos[j]));
  }
  if (!list.length) return readDriveInfoMap(store);
  // re-read right before writing so parallel refreshes don't drop each other's results
  let map = {};
  try {
    map = JSON.parse((await store.getSettingFresh(DRIVE_INFO_KEY, '{}')) || '{}') || {};
  } catch {
    map = {};
  }
  Object.assign(map, results);
  await store.setSetting(DRIVE_INFO_KEY, JSON.stringify(map));
  return map;
}

// Adds what each Drive link contains to the course-card counts:
//   video_count / pdf_count include videos and PDFs found on Drive; file_count = other files;
//   drive_count = Drive links whose content couldn't be read (not shared publicly).
export function applyDriveCounts(course, driveLessons, map) {
  const out = { ...course, file_count: 0, drive_count: 0 };
  for (const l of driveLessons) {
    const info = map[l.drive_url];
    if (!info || info.failed || info.public === false || info.kind === 'unknown') out.drive_count += 1;
    else if (info.kind === 'folder') {
      out.video_count += info.videos || 0;
      out.pdf_count += info.pdfs || 0;
      out.file_count += info.files || 0;
    } else if (info.kind === 'video') out.video_count += 1;
    else if (info.kind === 'pdf') out.pdf_count += 1;
    else out.file_count += 1;
  }
  return out;
}

// What the browser gets per Drive lesson (no links, just what's inside)
export function publicDriveInfo(info) {
  if (!info || info.failed) return null;
  const { kind, videos, pdfs, files, folders, name } = info;
  return { kind, public: info.public !== false, videos, pdfs, files, folders, name: kind === 'folder' ? undefined : name };
}
