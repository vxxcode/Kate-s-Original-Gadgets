// Static QA: finds broken local links/images/scripts and leftover references to removed files.
// Usage: npm run check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'supabase', 'scripts', 'docs'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.html')) pages.push(p);
  }
})(root);

const problems = [];
const attr = /(?:href|src|data-img|poster)\s*=\s*"([^"#?][^"]*?)(?:[?#][^"]*)?"/g;
const jsStr = /['"`]([A-Za-z0-9_\-./]+\.(?:jpg|jpeg|png|webp|avif|jfif|mp4))['"`]/g;
for (const page of pages) {
  const src = fs.readFileSync(page, 'utf8'), dir = path.dirname(page), rel = path.relative(root, page);
  const seen = new Set();
  const check = (ref, kind) => {
    if (/^(https?:|mailto:|tel:|data:|javascript:|\$\{|\{)/i.test(ref) || ref.includes('${') || seen.has(ref)) return;
    seen.add(ref);
    if (!fs.existsSync(path.resolve(dir, ref))) problems.push(`${rel}: missing ${kind} -> ${ref}`);
  };
  for (const m of src.matchAll(attr)) check(m[1], 'file');
  for (const m of src.matchAll(jsStr)) check(m[1], 'file (in script)');
  for (const bad of ['kg.js', 'kg-cloud.js', 'supabase-config.js', 'kgp.js', 'KGCloud', 'kate_orders', 'kate_users', 'kate_catalog'])
    if (src.includes(bad)) problems.push(`${rel}: leftover reference to ${bad}`);
  const ids = [...src.matchAll(/\sid="([^"$]+)"/g)].map(m => m[1]); const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) problems.push(`${rel}: duplicate id(s): ${[...new Set(dup)].join(', ')}`);
}
if (problems.length) { console.log(problems.join('\n')); console.log(`\n${problems.length} problem(s) found in ${pages.length} pages.`); process.exit(1); }
console.log(`OK: ${pages.length} pages checked, no broken local references.`);
