/**
 * flag-min-est-read.ts — reads flag-min-est-population.ts's NDJSON: the flags flagMinEst would remove, on the WHOLE
 * holdout population under the cap and on each stride phase (each phase = one validate-engine sample).
 * Run: npx tsx scripts/oneoff/qa/flag-min-est-read.ts /tmp/x.ndjson
 */
import * as fs from 'fs';
type Row = { id: string; m: string; house: string; sd: string; mid: number; kind: 'b' | 'p'; i: number; step: number; phase: number; conf: string | null; fr: number | null; sig: string | null; beat: 0 | 1 };
const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(r => r.id) as Row[];
const pc = (a: Row[]) => (a.length ? `${(100 * a.filter(r => r.beat).length / a.length).toFixed(1)}%` : '—');
const se = (a: Row[]) => { const p = a.filter(r => r.beat).length / Math.max(1, a.length); return (100 * Math.sqrt(p * (1 - p) / Math.max(1, a.length))).toFixed(1); };
const line = (label: string, a: Row[]) => console.log(`${label.padEnd(34)} n ${String(a.length).padStart(5)}  beat ${pc(a).padStart(6)}  ±${se(a)}`);
const thinGap = (r: Row) => r.conf === 'low' && r.fr != null && r.fr < 2;
const flagsW33 = rows.filter(r => r.sig === 'b');
const flagsW34 = flagsW33.filter(r => !thinGap(r));
console.log(`${rows.length} holdout lots priced (estimate under the cap) · valued ${rows.filter(r => r.conf).length}`);
for (const [name, fl] of [['W33 (thin-gap rule off)', flagsW33], ['W34 (served: thin-gap rule on)', flagsW34]] as const) {
  console.log(`\n== ${name} ==`);
  line('all flags under the cap', fl);
  for (const t of [100, 150, 200, 250, 300, 400, 500]) { line(`  removed at $${t} (mid < ${t})`, fl.filter(r => r.mid < t)); line(`    kept, ${t} ≤ mid < cap`, fl.filter(r => r.mid >= t)); }
  for (const [lo, hi] of [[0, 100], [100, 150], [150, 200], [200, 250], [250, 300], [300, 400], [400, 500], [500, 1e9]]) line(`  band ${lo}–${hi === 1e9 ? 'cap' : hi}`, fl.filter(r => r.mid >= lo && r.mid < hi));
  const u = fl.filter(r => r.mid < 200);
  console.log('  under $200, by house / kind / year / market / confidence:');
  const by = (k: (r: Row) => string) => { const g = new Map<string, Row[]>(); for (const r of u) (g.get(k(r)) || g.set(k(r), []).get(k(r))!).push(r); Array.from(g.entries()).sort((a, b) => b[1].length - a[1].length).slice(0, 12).forEach(([key, a]) => line(`    ${key}`, a)); };
  by(r => r.house); by(r => (r.kind === 'p' ? 'open-ended / single figure' : 'range')); by(r => r.sd.slice(0, 4)); by(r => r.m); by(r => `conf ${r.conf}`);
  // each stride phase is one validate-engine sample of this corpus (phase 0 = the one it takes)
  const culture = rows.find(r => r.m === 'culture');
  const phases = Array.from(new Set(u.map(r => r.phase))).sort((a, b) => a - b);
  const reads = phases.map(p => { const a = u.filter(r => r.phase === p); return { p, n: a.length, beat: a.length ? 100 * a.filter(r => r.beat).length / a.length : NaN }; });
  const big = reads.filter(r => r.n >= 30).map(r => r.beat).sort((a, b) => a - b);
  console.log(`  under $200, per stride phase (culture step ${culture?.step}): ${reads.map(r => `${r.p}:${r.n}@${r.beat.toFixed(0)}`).join(' ')}`);
  if (big.length) console.log(`  → ${big.length} samples with n ≥ 30: min ${big[0].toFixed(1)}% · median ${big[big.length >> 1].toFixed(1)}% · max ${big[big.length - 1].toFixed(1)}%`);
}
