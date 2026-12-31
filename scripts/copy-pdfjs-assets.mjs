// Copies pdf.js font data next to the site (public/pdfjs/…) so the PDF viewer can draw
// PDFs whose fonts aren't embedded (standard fonts) and Asian / CID text (cMaps).
// Runs before every build and dev start; the copied files are not committed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'node_modules', 'pdfjs-dist');
const dest = path.join(root, 'public', 'pdfjs');

for (const dir of ['standard_fonts', 'cmaps']) {
  const from = path.join(src, dir);
  if (!fs.existsSync(from)) {
    console.warn(`[pdfjs assets] missing ${from}`);
    continue;
  }
  fs.rmSync(path.join(dest, dir), { recursive: true, force: true });
  fs.cpSync(from, path.join(dest, dir), { recursive: true });
}
console.log('[pdfjs assets] copied to public/pdfjs');
