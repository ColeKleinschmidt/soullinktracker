// Searching that forgives a typing slip: "pikchu", "rosarade" or "tackel" still find what was meant.

/** The fewest edits (a letter added, left out or changed, or two letters swapped) that turn a into b; gives up above `limit`. */
function edits(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const older = before;
    before = row;
    row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let cost = Math.min(before[j] + 1, row[j - 1] + 1, before[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, older[j - 2] + 1);
      row.push(cost);
      best = Math.min(best, cost);
    }
    if (best > limit) return limit + 1;
  }
  return row[b.length];
}

/** Whether a typed word is a slip away from the start of a word of the text. How many slips are allowed grows with the length: none for a short word. */
export function near(word: string, token: string): boolean {
  const allowed = word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0;
  if (!allowed || token.length < word.length - allowed) return false;
  // Most slips leave the first letters alone; skipping the rest keeps a long list quick.
  if (token[0] !== word[0] && token[1] !== word[1] && token[0] !== word[1] && token[1] !== word[0]) return false;
  for (let length = word.length - allowed; length <= word.length + allowed && length <= token.length; length++) {
    if (edits(word, token.slice(0, length), allowed) <= allowed) return true;
  }
  return false;
}

/** Whether lower-case text has what was typed, exactly or with a slip in each word. Every typed word has to be found. */
export function fuzzyIncludes(text: string, query: string): boolean {
  if (text.includes(query)) return true;
  const words = query.split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const tokens = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.every((word) => text.includes(word) || tokens.some((token) => near(word, token)));
}
