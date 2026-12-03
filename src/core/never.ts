export function neverSayPhrases(markdown: string): string[] {
  const phrases = new Set<string>()
  for (const line of markdown.split('\n')) {
    if (!/^\s*[-*]\s/.test(line)) continue
    for (const match of line.matchAll(/["“]([^"”]{2,80})["”]/g)) {
      if (/\b(beyond|other than|except|instead of)\s*$/i.test(line.slice(0, match.index))) continue
      const phrase = match[1].trim().replace(/[.!?,;:]+$/, '')
      if (phrase) phrases.add(phrase.toLowerCase())
    }
  }
  return [...phrases]
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function findNeverSay(text: string, phrases: string[]): string[] {
  const plain = text.toLowerCase().replace(/[’‘]/g, "'")
  return phrases.filter((phrase) => new RegExp(`(^|[^a-z0-9])${escape(phrase)}($|[^a-z0-9])`).test(plain))
}
