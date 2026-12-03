export interface LinePair {
  before: string | null
  after: string | null
}

export function lineDiff(before: string, after: string): LinePair[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const keep: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1])
  const pairs: LinePair[] = []
  let removed: string[] = []
  let added: string[] = []
  const flush = () => {
    for (let k = 0; k < Math.max(removed.length, added.length); k++) pairs.push({ before: removed[k] ?? null, after: added[k] ?? null })
    removed = []
    added = []
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      i++
      j++
    } else if (j < b.length && (i === a.length || keep[i][j + 1] >= keep[i + 1][j])) added.push(b[j++])
    else removed.push(a[i++])
  }
  flush()
  return pairs.filter((pair) => (pair.before ?? '').trim() || (pair.after ?? '').trim())
}
