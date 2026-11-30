#!/usr/bin/env node
// count-published-files — how many files a Cloudflare Pages deploy of this
// directory would upload, against the platform's 20,000-files-per-deployment
// cap. A deploy over the cap is refused by Pages AFTER the build, so the
// nightly's data would be pushed and the site left on yesterday's export;
// this fails the job before the upload, with the breakdown that says where
// the files are.
//
//   node scripts/ci/count-published-files.mjs [dir=out] [--budget 18000] [--warn 16000] [--top 12] [--depth 1] [--json]
//
// Counts regular files under <dir>, following symlinks (wrangler uploads what
// they point to), skipping what `wrangler pages deploy` itself never uploads
// (node_modules, .git, .DS_Store, _worker.js, functions/ are not in out/, but
// are skipped all the same). Exit 0 under the budget (a ::warning above
// --warn), 1 above the budget, 2 when the directory is missing.
//
// (Nov 29 2026) Each prerendered page costs 7 files in out/ — x.html, x.txt,
// x/__next.{_full,_index,_tree,<route>.__PAGE__}.txt and its CSP flight chunk
// — and most have a share card in og/ as well: 8 files a page.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PAGES_FILE_CAP = 20000;
export const DEFAULT_BUDGET = 18000;
export const DEFAULT_WARN = 16000;
const SKIP = new Set(['node_modules', '.git', '.DS_Store', '_worker.js', '.wrangler']);

/** every regular file under `dir` (symlinks followed, loops ignored), as paths relative to `dir` with '/' separators */
export function listFiles(dir) {
  const out = [];
  const seen = new Set();
  const walk = (abs, rel) => {
    let real;
    try { real = fs.realpathSync(abs); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    for (const name of fs.readdirSync(abs).sort()) {
      if (SKIP.has(name)) continue;
      const p = path.join(abs, name), r = rel ? `${rel}/${name}` : name;
      let st;
      try { st = fs.statSync(p); } catch { continue; } // a dangling link is not uploaded
      if (st.isDirectory()) walk(p, r);
      else if (st.isFile()) out.push(r);
    }
  };
  walk(dir, '');
  return out;
}

/** file counts grouped by the first `depth` path segments; a file above that depth groups under '(root)' or its parent */
export function topDirs(files, depth = 1, top = 12) {
  const by = new Map();
  for (const f of files) {
    const parts = f.split('/');
    const key = parts.length === 1 ? '(root)' : parts.slice(0, Math.min(depth, parts.length - 1)).join('/') + '/';
    by.set(key, (by.get(key) || 0) + 1);
  }
  return Array.from(by.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, top).map(([dir, n]) => ({ dir, n }));
}

/** file counts by extension ('.html', '.txt', …), largest first */
export function byExtension(files, top = 8) {
  const by = new Map();
  for (const f of files) {
    const e = path.posix.extname(f) || '(none)';
    by.set(e, (by.get(e) || 0) + 1);
  }
  return Array.from(by.entries()).sort((a, b) => b[1] - a[1]).slice(0, top).map(([ext, n]) => ({ ext, n }));
}

/** 'ok' | 'warn' | 'over' for a count against the two lines */
export function verdictOf(count, budget = DEFAULT_BUDGET, warn = DEFAULT_WARN) {
  return count > budget ? 'over' : count > warn ? 'warn' : 'ok';
}

export function parseArgs(argv) {
  const o = { dir: 'out', budget: DEFAULT_BUDGET, warn: DEFAULT_WARN, top: 12, depth: 1, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const num = (name) => {
      const v = a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[++i];
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || v === undefined || v === '') throw new Error(`${name} needs a number, got "${v}"`);
      return n;
    };
    if (a === '--json') o.json = true;
    else if (a === '--budget' || a.startsWith('--budget=')) o.budget = num('--budget');
    else if (a === '--warn' || a.startsWith('--warn=')) o.warn = num('--warn');
    else if (a === '--top' || a.startsWith('--top=')) o.top = num('--top');
    else if (a === '--depth' || a.startsWith('--depth=')) o.depth = Math.max(1, num('--depth'));
    else if (a.startsWith('--')) throw new Error(`unknown flag ${a}`);
    else o.dir = a;
  }
  if (o.warn > o.budget) o.warn = o.budget;
  return o;
}

/** run the check; returns the exit code (0 ok / warn, 1 over budget, 2 no directory or bad arguments) */
export function run(argv, log = console.log) {
  let o;
  try { o = parseArgs(argv); } catch (e) { log(`[file-count] ${e.message}`); return 2; }
  if (!fs.existsSync(o.dir) || !fs.statSync(o.dir).isDirectory()) { log(`::error::[file-count] ${o.dir} is not a directory — nothing to count`); return 2; }
  const files = listFiles(o.dir);
  const count = files.length;
  const verdict = verdictOf(count, o.budget, o.warn);
  const dirs = topDirs(files, o.depth, o.top);
  const exts = byExtension(files);
  if (o.json) {
    log(JSON.stringify({ dir: o.dir, count, budget: o.budget, warn: o.warn, cap: PAGES_FILE_CAP, verdict, dirs, exts }));
  } else {
    log(`[file-count] ${count.toLocaleString('en-US')} files in ${o.dir}/ — budget ${o.budget.toLocaleString('en-US')}, Cloudflare Pages cap ${PAGES_FILE_CAP.toLocaleString('en-US')} (${(PAGES_FILE_CAP - count).toLocaleString('en-US')} to the cap)`);
    for (const d of dirs) log(`  ${String(d.n).padStart(6)}  ${d.dir}`);
    log(`  by type: ${exts.map(e => `${e.ext} ${e.n}`).join(' · ')}`);
    if (verdict === 'over') log(`::error title=published files over budget::${count} files in ${o.dir}/ is over the ${o.budget} budget (Pages refuses a deploy above ${PAGES_FILE_CAP}). Largest: ${dirs.slice(0, 3).map(d => `${d.dir} ${d.n}`).join(', ')}`);
    else if (verdict === 'warn') log(`::warning title=published files near the cap::${count} files in ${o.dir}/ — above the ${o.warn} warning line, budget ${o.budget}, cap ${PAGES_FILE_CAP}. Largest: ${dirs.slice(0, 3).map(d => `${d.dir} ${d.n}`).join(', ')}`);
    else log(`[file-count] ✓ under the ${o.warn.toLocaleString('en-US')} warning line`);
  }
  return verdict === 'over' ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(run(process.argv.slice(2)));
