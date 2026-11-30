/**
 * title-cut.ts — a title shortened for a published row ends at a whole word, with an ellipsis.
 *
 * (Nov 30 2026) refs.json, players.json, comp-evidence.json and stats.json shipped `title.slice(0, N)`: 4,499 of the
 * 5,320 reference-sale titles in refs.json were exactly 80 characters, cut mid-word with no mark ("…guilloché di").
 * A title at or under `max` is returned untouched; a longer one is cut at the last word boundary that fits, trailing
 * punctuation dropped, and closed with "…" — the result is never longer than `max`. A title with no usable boundary
 * (one long token) is cut hard, still marked.
 */
export function cutTitle(title: string | null | undefined, max: number): string {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const room = t.slice(0, max - 1);
  // the cut falls ON a boundary when the next character is a space: the whole head is words
  const whole = t[max - 1] === ' ';
  const sp = whole ? room.length : room.lastIndexOf(' ');
  const head = sp > max * 0.5 ? room.slice(0, sp) : room;
  return `${head.replace(/[\s,;:.·|(\[/&—–-]+$/, '')}…`;
}
