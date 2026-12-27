interface Change {
  /** The lines of the first text that it takes away: from `start`, up to and without `end`. */
  start: number;
  end: number;
  lines: string[];
}

/** From the first line that differs to the last one. */
function change(from: string[], to: string[]): Change {
  const most = Math.min(from.length, to.length);
  let start = 0;
  while (start < most && from[start] === to[start]) start += 1;
  let same = 0;
  while (same < most - start && from.at(-1 - same) === to.at(-1 - same)) same += 1;
  return { start, end: from.length - same, lines: to.slice(start, to.length - same) };
}

/**
 * Two changes of one text in one, when at least one line that neither touched lies between them.
 * Else nothing: only the person can say then. Two changes that are woven into each other count as
 * touching, so it asks more often than it has to and never guesses.
 */
export function merge(from: string, mine: string, theirs: string): string | undefined {
  if (mine === theirs || theirs === from) return mine;
  if (mine === from) return theirs;
  const lines = from.split('\n');
  const [one, two] = [mine, theirs]
    .map((text) => change(lines, text.split('\n')))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (!one || !two || one.end >= two.start) return undefined;
  return [
    ...lines.slice(0, one.start),
    ...one.lines,
    ...lines.slice(one.end, two.start),
    ...two.lines,
    ...lines.slice(two.end),
  ].join('\n');
}
