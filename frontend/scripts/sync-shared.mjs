// Copies the backend's pure analysis code into src/shared so numbers on screen match the API exactly.
// Run with `npm run sync-shared` after changing backend/src/analysis/*.
// DECISION: copy instead of a cross-folder Vite alias so the frontend deploys on its own (Vercel/Netlify only see /frontend).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, '..', '..', 'backend', 'src');
const out = path.resolve(here, '..', 'src', 'shared');
const files = [
  'types.ts',
  'analysis/time.ts',
  'analysis/assets.ts',
  'analysis/format.ts',
  'analysis/indicators.ts',
  'analysis/explain.ts',
  'analysis/levels.ts',
  'analysis/drawings.ts',
];
mkdirSync(path.join(out, 'analysis'), { recursive: true });
for (const f of files) {
  const src = readFileSync(path.join(backend, f), 'utf8');
  const header = `// COPIED from backend/src/${f} by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run \`npm run sync-shared\`.\n`;
  writeFileSync(path.join(out, f), header + src);
  console.log('copied', f);
}
