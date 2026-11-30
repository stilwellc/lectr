'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import SubPage from './SubPage';
import SubIndex from './SubIndex';
import { useRayData } from '../hooks/useRayData';

/**
 * /sub — the INDEX of every tracked sub-market (SubIndex), and the LEGACY
 * query shell: /sub?id=<group>:<part> now lives at /sub/<group>/<part>
 * (static, per-dossier metadata; audit-urls §3–4). Cloudflare `_redirects`
 * cannot match query strings, so this client redirector IS the migration
 * path: a well-formed ?id= is router.replace()'d to the path form. A
 * malformed or unknown id keeps the page's own designed dead end (SubPage's
 * empty state) — kinder than bouncing a junk id onto the site 404.
 *
 * (Nov 30) The address is read AFTER mount, not with useSearchParams. That
 * hook put the whole page behind a Suspense boundary whose static HTML was
 * an empty box: until the page's scripts ran — or for good when they could
 * not load — /sub was a blank white screen. Now the static page IS the
 * index (its nav, its heading, its loading tiles), which is what nearly
 * every visit wants; the rare legacy ?id= link swaps to its redirect one
 * frame after mount.
 */
function LegacyId({ id }: { id: string }) {
  const router = useRouter();
  // every real drill slug is [a-z0-9-]+:[a-z0-9-]+ — only that shape maps to
  // an emitted static page, so only that shape redirects
  const m = /^([a-z0-9-]+):([a-z0-9-]+)$/.exec(id);
  // only a slug the book tracks has a static page: an unknown one would land
  // on the site 404, so it stays here on the page's own designed dead end
  // (the sentence, a search for what was meant, every sub-market)
  const { market } = useRayData();
  const known = useMemo(() => {
    if (!id.includes(':') || !market?.drills) return null; // not known yet
    return Object.values(market.drills).some(rows => rows.some(r => r.slug === id));
  }, [market, id]);
  const target = m && known ? `/sub/${m[1]}/${m[2]}` : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  if (target || (m && known === null && market === null)) {
    // redirect in flight — hold the rail-padded placeholder, never a flash
    // of the dossier that is about to be replaced
    return <div className="rail" aria-busy="true" style={{ paddingTop: 28, paddingBottom: 40, minHeight: '60vh' }} />;
  }
  return <SubPage key={id} slug={id} />;
}

const readId = () => {
  try { return (new URLSearchParams(window.location.search).get('id') || '').trim().toLowerCase(); } catch { return ''; }
};

export default function SubQueryPage() {
  // '' on the server and on the first client render: the index
  const [id, setId] = useState('');
  useEffect(() => {
    setId(readId());
    const onPop = () => setId(readId());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return id ? <LegacyId id={id} /> : <SubIndex />;
}
