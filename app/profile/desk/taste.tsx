'use client';
/**
 * THE TASTE FLOW (Nov 30 2026) — "Tell lectr what you collect" as a flow a
 * reader can finish in under a minute: three steps, the progress always in
 * view, every step skippable, and the end is a desk with picks on it.
 *
 *   1 · Markets   one tap each (the live lot count beside it)
 *   2 · Names     the names with the most lots on the block in those markets,
 *                 and a search for any other; "Pick for me" follows the three
 *                 most active in each market
 *   3 · Price     an optional range; Skip means every price
 *
 * It writes exactly what the quick start writes (components/QuickStart): the
 * follows through follows.applyMany, the markets and range through
 * interests.writeInterests — one taste, two doors. The state machine is the
 * quick start's own (lib/quickstart qsReduce).
 */
import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AuctionLot } from '../../types';
import type { Market } from '../../constants';
import { isBeforeClose, localToday } from '../../utils';
import { useFollows, followsDiff, sameFollow, type Follow } from '../../lib/follows';
import { useInterests, writeInterests } from '../../lib/interests';
import { QS_MARKETS, QS_STEPS, initQs, qsReduce, marketLots, topNames, topCats, searchNames, type QsOption } from '../../lib/quickstart';
import { loadEntities, type LoadedEntities } from '../../hooks/useEntities';
import { VALUE_FLOORS, VALUE_CEILINGS, fmtCeiling } from '../../lib/feed-filters';
import { useDialogFocus } from '../../components/useDialogFocus';
import { useBackClose } from '../../lib/use-lot-modal';
import { track } from '../../lib/analytics';
import { say } from './undo';

/** the event that opens the flow from anywhere on the desk */
export const TASTE_EVENT = 'lectr:taste-flow';
export const openTasteFlow = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(TASTE_EVENT)); };

const fmtFloor = (n: number) => (n >= 1000 ? `$${n / 1000}K+` : `$${n}+`);
const STEP_TITLE = { markets: 'What do you collect?', names: 'Which names?', price: 'A price range?' } as const;
const STEP_LEDE = {
  markets: 'Pick one or more markets.',
  names: 'Tap the names you collect. Each becomes a follow, and your picks are read from them.',
  price: 'Optional. Lots outside the range sink down your picks; they do not vanish.',
} as const;
/** "Pick for me" follows this many of the most active names in each market */
const AUTO_N = 3;

function useEntityFiles(markets: Market[]): Map<Market, LoadedEntities> {
  const [files, setFiles] = useState<Map<Market, LoadedEntities>>(() => new Map());
  const key = markets.join(',');
  useEffect(() => {
    let live = true;
    for (const m of markets) {
      if (files.has(m)) continue;
      void loadEntities(m).then(f => { if (live && f) setFiles(prev => (prev.has(m) ? prev : new Map(prev).set(m, f))); });
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return files;
}

function Flow({ book, onClose }: { book: readonly AuctionLot[]; onClose: () => void }) {
  const { follows, applyMany, ready } = useFollows();
  const stored = useInterests();
  const [s, dispatch] = useReducer(qsReduce, undefined, () => initQs([], { markets: [], minUsd: null, maxUsd: null }));
  // open on what the reader already has, once both stores have answered — always from step 1
  const seeded = useRef(false);
  const initial = useRef<Follow[]>([]);
  useEffect(() => {
    if (seeded.current || !ready) return;
    seeded.current = true;
    const st = initQs(follows, stored);
    initial.current = st.picked;
    dispatch({ t: 'reset', s: { ...st, step: 'markets' } });
  }, [ready, follows, stored]);

  const pool = useMemo(() => { const today = localToday(), now = Date.now(); return book.filter(l => l.status === 'upcoming' && isBeforeClose(l, today, now)); }, [book]);
  const liveByMarket = useMemo(() => { const m = new Map<Market, AuctionLot[]>(); for (const q of QS_MARKETS) m.set(q.key, marketLots(pool, q.key)); return m; }, [pool]);
  const files = useEntityFiles(s.markets);
  const summaries = useMemo(() => {
    const m = new Map<string, { label: string; face: string | null }>();
    files.forEach(f => { for (const e of f.entities) m.set(e.id, { label: e.label, face: e.face }); });
    return m;
  }, [files]);
  const options = useMemo(() => {
    if (s.step === 'markets') return [];
    return s.markets.map(m => { const lots = liveByMarket.get(m) ?? []; return { m, names: topNames(lots, m, id => summaries.get(id), 12), cats: topCats(lots, 4) }; });
  }, [s.step, s.markets, liveByMarket, summaries]);
  const liveOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of options) for (const x of [...o.names, ...o.cats]) m.set(x.id, x.live);
    return (id: string) => m.get(id) ?? 0;
  }, [options]);
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    if (q.trim().length < 2) return [];
    const entries: { id: string; label: string; face: string | null }[] = [];
    files.forEach((f, m) => { if (s.markets.includes(m)) for (const e of f.entities) entries.push({ id: e.id, label: e.label, face: e.face }); });
    return searchNames(q, entries, liveOf, 8);
  }, [q, files, s.markets, liveOf]);
  // every option shown this pass (a follow only drops when it was on screen and un-tapped)
  const seen = useRef<Follow[]>([]);
  useEffect(() => {
    const add = (f: Follow) => { if (!seen.current.some(x => sameFollow(x, f))) seen.current.push(f); };
    for (const o of options) for (const x of [...o.names, ...o.cats]) add(x.follow);
    for (const r of results) add(r.follow);
  }, [options, results]);

  const isPicked = (f: Follow) => s.picked.some(p => sameFollow(p, f));
  const shown = new Set<string>();
  for (const o of options) for (const x of [...o.names, ...o.cats]) shown.add(`${x.follow.kind}:${x.follow.key}`);
  for (const r of results) shown.add(`${r.follow.kind}:${r.follow.key}`);
  const extra = s.picked.filter(p => !shown.has(`${p.kind}:${p.key}`));

  const [busy, setBusy] = useState(false);
  const finish = async (picked: Follow[], price: { minUsd: number | null; maxUsd: number | null }) => {
    if (!picked.length || busy) return;
    setBusy(true);
    try {
      await applyMany(followsDiff(follows.filter(f => f.kind !== 'house'), picked, [...seen.current, ...initial.current]));
      writeInterests({ markets: s.markets, minUsd: price.minUsd, maxUsd: price.maxUsd, at: new Date().toISOString() });
      track('qs_done');
    } finally { setBusy(false); }
    say(`Following ${picked.length} ${picked.length === 1 ? 'name' : 'names'} · your picks are in`);
    onClose();
  };
  /** step 2's skip: the most active names in each chosen market, picked for the reader */
  const autoPick = () => {
    for (const o of options) for (const x of o.names.slice(0, AUTO_N)) if (!isPicked(x.follow)) dispatch({ t: 'pick', f: x.follow });
    dispatch({ t: 'go', step: 'price' });
  };
  const at = QS_STEPS.indexOf(s.step);
  const n = s.picked.length;
  const ref = useRef<HTMLDivElement | null>(null);
  useDialogFocus(true, ref, { initial: 'container' });
  useBackClose(() => onClose());
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [onClose]);
  // each step opens at its top
  const bodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [s.step]);

  const chip = (o: QsOption) => (
    <button key={o.id} type="button" className="tf-chip" aria-pressed={isPicked(o.follow)} onClick={() => dispatch({ t: 'pick', f: o.follow })}
      aria-label={`${o.label}${o.live ? `, ${o.live} live ${o.live === 1 ? 'lot' : 'lots'}` : ''}`}>
      {o.label}{o.live > 0 && <i aria-hidden>{o.live}</i>}
    </button>
  );

  return (
    <div className="tf-scrim" role="presentation" onClick={() => onClose()}>
      <div ref={ref} className="tf" role="dialog" aria-modal="true" aria-labelledby="tf-title" tabIndex={-1} onClick={e => e.stopPropagation()}>
        <div className="tf-top">
          {at > 0
            ? <button type="button" className="tf-nav" onClick={() => dispatch({ t: 'back' })}>Back</button>
            : <span className="tf-nav" aria-hidden />}
          <span className="tf-step" aria-live="polite">Step {at + 1} of {QS_STEPS.length}</span>
          <button type="button" className="tf-nav tf-nav-close" onClick={() => onClose()}>Close</button>
        </div>
        <div className="tf-bar" role="progressbar" aria-valuemin={1} aria-valuemax={QS_STEPS.length} aria-valuenow={at + 1} aria-label="Progress">
          {QS_STEPS.map((st, k) => <i key={st} data-on={k <= at || undefined} />)}
        </div>
        <div className="tf-body" ref={bodyRef}>
          <h2 id="tf-title" className="tf-h">{STEP_TITLE[s.step]}</h2>
          <p className="tf-lede">{STEP_LEDE[s.step]}</p>

          {s.step === 'markets' && (
            <div className="tf-markets" role="group" aria-label="Markets you collect">
              {QS_MARKETS.map(m => {
                const on = s.markets.includes(m.key);
                const live = liveByMarket.get(m.key)?.length ?? 0;
                return (
                  <button key={m.key} type="button" className="tf-market" aria-pressed={on} onClick={() => dispatch({ t: 'market', m: m.key })}>
                    <span>{m.label}</span><i>{live.toLocaleString()} live</i>
                  </button>
                );
              })}
            </div>
          )}

          {s.step === 'names' && (
            <>
              <input className="tf-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search any name" aria-label="Search for a name to follow" autoComplete="off" spellCheck={false} />
              {q.trim().length >= 2 && (
                <div className="tf-chips" role="group" aria-label="Search results" aria-live="polite">
                  {results.length ? results.map(chip) : <span className="tf-none">No name in {s.markets.length === 1 ? 'this market' : 'these markets'} matches “{q.trim()}”.</span>}
                </div>
              )}
              {extra.length > 0 && (
                <div role="group" aria-label="Already picked">
                  <h3 className="tf-k">Picked</h3>
                  <div className="tf-chips">
                    {extra.map(f => <button key={`${f.kind}:${f.key}`} type="button" className="tf-chip" aria-pressed onClick={() => dispatch({ t: 'pick', f })}>{f.label}</button>)}
                  </div>
                </div>
              )}
              {options.map(({ m, names, cats }) => {
                const label = QS_MARKETS.find(x => x.key === m)?.label ?? m;
                return (
                  <div key={m} role="group" aria-label={`${label} names`}>
                    <h3 className="tf-k">{label}</h3>
                    {names.length === 0 && cats.length === 0
                      ? <p className="tf-none">Nothing from {label} is on the block right now. Search a name above.</p>
                      : <div className="tf-chips">{names.map(chip)}{cats.map(chip)}</div>}
                  </div>
                );
              })}
            </>
          )}

          {s.step === 'price' && (
            <>
              <h3 className="tf-k">At least</h3>
              <div className="tf-chips" role="group" aria-label="Lowest price">
                <button type="button" className="tf-chip" aria-pressed={s.minUsd == null} onClick={() => dispatch({ t: 'min', usd: null })}>Any</button>
                {VALUE_FLOORS.map(v => <button key={v} type="button" className="tf-chip" aria-pressed={s.minUsd === v} onClick={() => dispatch({ t: 'min', usd: s.minUsd === v ? null : v })}>{fmtFloor(v)}</button>)}
              </div>
              <h3 className="tf-k">Up to</h3>
              <div className="tf-chips" role="group" aria-label="Highest price">
                <button type="button" className="tf-chip" aria-pressed={s.maxUsd == null} onClick={() => dispatch({ t: 'max', usd: null })}>Any</button>
                {VALUE_CEILINGS.map(v => <button key={v} type="button" className="tf-chip" aria-pressed={s.maxUsd === v} disabled={s.minUsd != null && v <= s.minUsd} onClick={() => dispatch({ t: 'max', usd: s.maxUsd === v ? null : v })}>{fmtCeiling(v)}</button>)}
              </div>
            </>
          )}
        </div>
        <div className="tf-foot">
          {s.step === 'markets' && (
            <button type="button" className="lx-pill lx-pill--ink tf-go" disabled={!s.markets.length} onClick={() => { track('qs_start', 'qs'); dispatch({ t: 'next' }); }}>
              {s.markets.length ? 'Next' : 'Pick a market'}
            </button>
          )}
          {s.step === 'names' && (
            <>
              <button type="button" className="lx-pill tf-skip" disabled={!options.some(o => o.names.length > 0)} onClick={autoPick}>Pick for me</button>
              <button type="button" className="lx-pill lx-pill--ink tf-go" disabled={!n} onClick={() => dispatch({ t: 'next' })}>{n ? `Next · ${n} picked` : 'Pick a name'}</button>
            </>
          )}
          {s.step === 'price' && (
            <>
              <button type="button" className="lx-pill tf-skip" disabled={busy} onClick={() => finish(s.picked, { minUsd: null, maxUsd: null })}>Skip</button>
              <button type="button" className="lx-pill lx-pill--ink tf-go" disabled={!n || busy} onClick={() => finish(s.picked, { minUsd: s.minUsd, maxUsd: s.maxUsd })}>{busy ? 'Saving…' : 'Show my desk'}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** mounted once on the desk: opens on TASTE_EVENT */
export default function TasteFlow({ book }: { book: readonly AuctionLot[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(TASTE_EVENT, on);
    return () => window.removeEventListener(TASTE_EVENT, on);
  }, []);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    // the picks room lands the reader on the picks the moment they deal (rooms/picks)
    <Flow book={book} onClose={() => setOpen(false)} />,
    document.body,
  );
}
