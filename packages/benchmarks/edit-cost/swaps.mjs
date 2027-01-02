// The smallest set of text replacements that turns one source into another, as an agent writes
// them: each old text whole lines, and found once in the source it is applied to.

/** The runs of lines that differ, as [start, end) in `a` and in `b`. */
function hunks(a, b) {
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const found = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    const hunk = { a: [i, i], b: [j, j] };
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) break;
      if (j === b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) i++;
      else j++;
    }
    hunk.a[1] = i;
    hunk.b[1] = j;
    found.push(hunk);
  }
  return found;
}

const occurrences = (text, part) => text.split(part).length - 1;

/** `[old, new]` pairs that turn `before` into `after` when each is applied in order. */
export function swaps(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  const merged = [];
  for (const hunk of hunks(a, b)) {
    let [from, to] = hunk.a;
    const nothingNew = hunk.b[0] === hunk.b[1];
    // An insertion has no old line, a removal leaves an empty one unless it takes a neighbour,
    // and a line that repeats needs its neighbours to be found.
    while (
      from === to ||
      (nothingNew && to - from === hunk.a[1] - hunk.a[0]) ||
      occurrences(before, a.slice(from, to).join("\n")) !== 1
    ) {
      if (from > 0) from--;
      else if (to < a.length) to++;
      else break;
    }
    const wide = {
      a: [from, to],
      b: [hunk.b[0] - (hunk.a[0] - from), hunk.b[1] + (to - hunk.a[1])],
    };
    const last = merged.at(-1);
    if (last && wide.a[0] < last.a[1]) {
      last.a[1] = wide.a[1];
      last.b[1] = wide.b[1];
    } else merged.push(wide);
  }
  return merged.map((h) => [a.slice(...h.a).join("\n"), b.slice(...h.b).join("\n")]);
}
