export function normalizeUrl(input: string): string {
  const text = input.trim()
  const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  url.hash = ''
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.protocol}//${url.host.toLowerCase()}${path}${url.search}`
}
