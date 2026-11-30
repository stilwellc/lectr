/** Presentation only: shorten a line of copy at a WHOLE word and say so with an
 *  ellipsis — never mid-word, never a dangling comma, dash or "the". A line that
 *  already fits is returned untouched. The full text stays reachable (a row's
 *  title attribute, and the page the row opens). */
export function cutWords(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  let out = cut.slice(0, at > 0 ? at : max);
  // never end on a word that only leads somewhere ("…bolted to the…")
  for (let i = 0; i < 3; i++) {
    out = out.replace(/[\s,;:·(—–-]+$/, '');
    const m = out.match(/\s(a|an|the|to|of|and|or|in|at|on|for|with|by|its|but|vs)$/i);
    if (!m) break;
    out = out.slice(0, out.length - m[0].length);
  }
  // nor an opened bracket that never closes ("Photograph (ca.…")
  const open = out.lastIndexOf('(');
  if (open > 0 && out.indexOf(')', open) < 0) out = out.slice(0, open);
  return out.replace(/[\s,;:·(—–-]+$/, '') + '…';
}
