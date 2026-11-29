import React from 'react';
import type { Metadata } from 'next';
import { seoMeta } from '../lib/seo';

export const metadata: Metadata = seoMeta({
  title: 'Player dossier',
  description: 'One athlete, the whole market — cards, game-worn and memorabilia read together. lectr auction intelligence.',
  path: '/player',
  // a query shell: no canonical (see seoMeta)
  canonical: false,
  // and not indexed (Nov 29): /player?id=… answers 200 with this one generic head for every id, so each id was an
  // indexable duplicate. The dossiers' own addresses (/p/…, /e/…) are the indexed ones. (No child routes inherit this.)
  noindex: true,
});

export default function PlayerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
