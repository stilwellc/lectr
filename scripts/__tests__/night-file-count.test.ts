/**
 * scripts/ci/count-published-files.mjs — the published-files budget against
 * Cloudflare Pages' 20,000-files-per-deployment cap — and the search index's
 * shard split (scripts/emit-search-index.ts), the emitter that decides ~2,000
 * of those files.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — a plain .mjs CI script (no types)
import { listFiles, topDirs, byExtension, verdictOf, parseArgs, run, PAGES_FILE_CAP, DEFAULT_BUDGET, DEFAULT_WARN } from '../ci/count-published-files.mjs';
import { postingBytes, splitPrefixes, SPLIT_BYTES } from '../emit-search-index';
import { shardOf } from '../../app/lib/search-tokens';

const SCRIPT = path.join(__dirname, '..', 'ci', 'count-published-files.mjs');

function tree(spec: Record<string, number>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-count-'));
  for (const [rel, n] of Object.entries(spec)) {
    fs.mkdirSync(path.join(dir, rel), { recursive: true });
    for (let i = 0; i < n; i++) fs.writeFileSync(path.join(dir, rel, `f${i}.json`), '1');
  }
  return dir;
}

test('listFiles counts regular files, follows a symlinked directory (public/data is one), skips what Pages never uploads', () => {
  const dir = tree({ '.': 2, 'data/ray/search': 5, 'p/aaron-judge': 4, 'node_modules/x': 3, '.git': 2 });
  const target = tree({ 'ray2': 7 });
  fs.symlinkSync(target, path.join(dir, 'linked'));
  fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'dangling'));
  fs.writeFileSync(path.join(dir, '.DS_Store'), '');
  fs.writeFileSync(path.join(dir, '_headers'), '');
  const files = listFiles(dir) as string[];
  assert.equal(files.length, 2 + 5 + 4 + 7 + 1);
  assert.ok(files.includes('linked/ray2/f0.json'));
  assert.ok(files.includes('_headers'));
  assert.ok(!files.some(f => f.startsWith('node_modules') || f.startsWith('.git') || f.includes('dangling')));
  // a link back up the tree is not walked twice
  fs.symlinkSync(dir, path.join(dir, 'p', 'loop'));
  assert.equal((listFiles(dir) as string[]).length, files.length);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(target, { recursive: true, force: true });
});

test('topDirs / byExtension: the largest directories first, to the asked depth', () => {
  const files = ['index.html', 'p/a.html', 'p/a.txt', 'p/a/__next._full.txt', 'p/a/__next._tree.txt', 'data/ray/search/t-ab.json', 'data/ray/search/t-ac.json', 'data/ray/pages/x.json', 'data/ray/meta.json', '_headers'];
  assert.deepEqual(topDirs(files, 1), [{ dir: 'data/', n: 4 }, { dir: 'p/', n: 4 }, { dir: '(root)', n: 2 }]);
  assert.deepEqual(topDirs(files, 3, 4), [{ dir: '(root)', n: 2 }, { dir: 'data/ray/search/', n: 2 }, { dir: 'p/', n: 2 }, { dir: 'p/a/', n: 2 }], 'ties in name order');
  assert.deepEqual(byExtension(files).slice(0, 3), [{ ext: '.json', n: 4 }, { ext: '.txt', n: 3 }, { ext: '.html', n: 2 }]);
});

test('verdictOf / parseArgs: 18,000 budget and 16,000 warning line by default, both settable', () => {
  assert.equal(PAGES_FILE_CAP, 20000);
  assert.equal(DEFAULT_BUDGET, 18000);
  assert.equal(DEFAULT_WARN, 16000);
  assert.equal(verdictOf(16000), 'ok');
  assert.equal(verdictOf(16001), 'warn');
  assert.equal(verdictOf(18000), 'warn', 'the budget itself is still inside');
  assert.equal(verdictOf(18001), 'over');
  assert.equal(verdictOf(18201), 'over', 'the Oct 22 export');
  assert.equal(verdictOf(900, 500, 100), 'over');
  assert.deepEqual(parseArgs([]), { dir: 'out', budget: 18000, warn: 16000, top: 12, depth: 1, json: false });
  assert.deepEqual(parseArgs(['dist', '--budget', '19000', '--warn=17000', '--top', '3', '--depth=2', '--json']), { dir: 'dist', budget: 19000, warn: 17000, top: 3, depth: 2, json: true });
  assert.equal(parseArgs(['--budget', '10']).warn, 10, 'the warning line never sits above the budget');
  assert.throws(() => parseArgs(['--budget', 'lots']), /needs a number/);
  assert.throws(() => parseArgs(['--budget']), /needs a number/);
  assert.throws(() => parseArgs(['--bugdet', '5']), /unknown flag/);
});

test('run: exit 0 under the lines, 0 with a ::warning above the warning line, 1 above the budget, 2 with no directory', () => {
  const dir = tree({ 'data/ray/search': 12, 'p': 6, '.': 2 });
  const lines = (argv: string[]) => { const out: string[] = []; const code = run(argv, (m: string) => out.push(m)); return { code, text: out.join('\n') }; };

  const ok = lines([dir]);
  assert.equal(ok.code, 0);
  assert.match(ok.text, /20 files in /);
  assert.match(ok.text, /\b12 {2}data\//);
  assert.match(ok.text, /under the 16,000 warning line/);

  const warn = lines([dir, '--budget', '25', '--warn', '15']);
  assert.equal(warn.code, 0);
  assert.match(warn.text, /::warning title=published files near the cap::20 files/);

  const over = lines([dir, '--budget', '19']);
  assert.equal(over.code, 1);
  assert.match(over.text, /::error title=published files over budget::20 files .* over the 19 budget/);
  assert.match(over.text, /Largest: data\/ 12, p\/ 6/);

  const json = JSON.parse(lines([dir, '--json', '--depth', '3']).text);
  assert.equal(json.count, 20);
  assert.equal(json.verdict, 'ok');
  assert.deepEqual(json.dirs[0], { dir: 'data/ray/search/', n: 12 });

  assert.equal(lines([path.join(dir, 'missing')]).code, 2);
  assert.equal(lines([dir, '--budget', 'x']).code, 2);

  // the real process exit code, as the workflow step sees it
  assert.equal(spawnSync(process.execPath, [SCRIPT, dir, '--budget', '19'], { encoding: 'utf8' }).status, 1);
  const cli = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /20 files in /);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('search index: a shard is sized by its exact bytes and splits only above 256 KB; every token still lands in a listed shard', () => {
  // postingBytes is the token's exact share of JSON.stringify(shard)
  const shard: Record<string, number[]> = { rolex: [3, 1, 40, 2000, 7], ro: [120000], rod: [0, 9, 99, 999] };
  const abs = (d: number[]) => d.map((_, i) => d.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const total = Object.entries(shard).reduce((n, [t, d]) => n + postingBytes(t, abs(d)), 0);
  assert.equal(total, JSON.stringify(shard).length - 1, 'entries + commas = the file minus its two braces plus the one comma it does not have');
  assert.equal(SPLIT_BYTES, 256_000);

  // 'ro' is heavy, 'pa' is not, 'card' is a common token that ships no postings
  const ords = (n: number, step: number) => Array.from({ length: n }, (_, i) => i * step);
  const post = new Map<string, number[]>([
    ['rolex', ords(900, 7)], ['rod', ords(900, 11)], ['ro', ords(50, 3)],
    ['patek', ords(100, 5)], ['pa', ords(10, 2)],
    ['card', ords(5000, 1)],
  ]);
  const size = (toks: string[]) => toks.reduce((n, t) => n + postingBytes(t, post.get(t)!), 0);
  const limit = size(['rolex', 'rod', 'ro']) - 1;
  assert.ok(size(['patek', 'pa']) < limit);
  assert.deepEqual(Array.from(splitPrefixes(post, 4000, limit)), ['ro']);
  assert.deepEqual(Array.from(splitPrefixes(post, 4000, limit + 1)), [], 'at the limit it stays whole');
  assert.deepEqual(Array.from(splitPrefixes(post, 10_000, 10)).sort(), ['ca', 'pa', 'ro'], 'a token under the common line counts');
  assert.deepEqual(Array.from(splitPrefixes(post, 4000)), [], 'nothing here is near 256 KB');

  // the reader's contract (app/lib/search-tokens shardOf + search-meta `split`) is unchanged
  const split = splitPrefixes(post, 4000, limit);
  assert.equal(shardOf('rolex', split), 'rol');
  assert.equal(shardOf('ro', split), 'ro', 'a two-char token stays in the two-char file');
  assert.equal(shardOf('patek', split), 'pa');
});

test('both deploy steps print the count in WARN-ONLY mode: the line cannot fail the step, and it runs before wrangler', () => {
  for (const wf of ['deploy.yml', 'nightly.yml']) {
    const y = fs.readFileSync(path.join(process.cwd(), '.github', 'workflows', wf), 'utf8');
    const lines = y.split('\n').filter(l => l.includes('count-published-files.mjs') && !l.trim().startsWith('#'));
    assert.equal(lines.length, 1, `${wf}: one count line`);
    const l = lines[0];
    assert.match(l, /count-published-files\.mjs out --budget 19000 --warn 17000/, wf);
    assert.match(l, /\|\| echo "::warning /, `${wf}: a non-zero exit becomes a warning`);
    assert.match(l, /\|\| true\s*$/, `${wf}: never fails the step`);
    assert.match(l, /sed 's\/\^::error\/::warning\/'/, `${wf}: the script's own ::error is downgraded`);
    assert.ok(y.indexOf(l) < y.indexOf('pages deploy out', y.indexOf(l)) && y.indexOf('pages deploy out', y.indexOf(l)) - y.indexOf(l) < 1200, `${wf}: in the deploy step, before the upload`);
  }
});
