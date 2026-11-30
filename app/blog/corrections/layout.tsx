import type { Metadata } from 'next';
import { seoMeta } from '../../lib/seo';

export const metadata: Metadata = seoMeta({
  title: 'Corrections register',
  description:
    'A public, dated log of every published lectr figure that was reconciled to the live engine: what was printed, what it reads now, and when it changed.',
  path: '/blog/corrections',
  image: '/og/page/blog.png',
  imageAlt: 'lectr — notes from the desk',
});

export default function CorrectionsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
