import type { Brand } from '../../core/brands'
import { decide, getDraft, listDrafts, type Draft } from '../../core/drafts'
import { platform } from '../../platform'
import { channelName, kindWord, payloadText } from './words'

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const jsonForScript = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')

export const replyCode = (id: number, answer: 'YES' | 'CHANGE') => `LORE-${id}-${answer}`

export interface ReviewOptions {
  brand: Pick<Brand, 'name' | 'url'>
  drafts: Draft[]
  replyTo: string
  client?: string
  madeAt?: Date
}

export function buildReviewHtml({ brand, drafts, replyTo, client, madeAt = new Date() }: ReviewOptions): string {
  const day = madeAt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const items = drafts
    .map((draft) => {
      const headline = draft.title ?? payloadText(draft.payload, 'headline')
      const where = [kindWord(draft.kind), draft.channel ? `on ${channelName(draft.channel)}` : '', draft.speaker ? `as ${draft.speaker}` : '']
        .filter(Boolean)
        .join(' ')
      return `<article class="item" data-id="${draft.id}">
  ${headline ? `<h2>${escapeHtml(headline)}</h2>` : ''}
  <div class="body">${escapeHtml(draft.body)}</div>
  <p class="where">${escapeHtml(where)}</p>
  <div class="buttons">
    <button type="button" class="yes">Approve</button>
    <button type="button" class="change">Change</button>
  </div>
  <textarea hidden placeholder="What should change?"></textarea>
  <p class="code">To answer by hand, reply with ${replyCode(draft.id, 'YES')} or ${replyCode(draft.id, 'CHANGE')}: what to change</p>
</article>`
    })
    .join('\n')
  const data = { to: replyTo, subject: `Answers for ${brand.name}`, total: drafts.length }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(brand.name)}: work to check</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f1f2f3;color:#111;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Helvetica Neue',sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 16px 140px}
h1{margin:0 0 6px;font-size:44px;line-height:1;letter-spacing:-.04em}
.lead{margin:0 0 40px;color:#494d4d}
.item{margin:0 0 20px;padding:24px;border:1px solid #d9dadd;border-radius:3px;background:#fff}
.item[data-answer=yes]{border-color:#111}
.item[data-answer=change]{border-color:#e8380d}
.where,.code,.foot,.count{font-size:13px;line-height:1.5;color:#8b8f90}
.where{margin:12px 0 0}
h2{margin:0 0 10px;font-size:22px;letter-spacing:-.03em}
.body{white-space:pre-wrap;overflow-wrap:anywhere}
.buttons{display:flex;gap:8px;margin-top:18px}
button,.send{font:inherit;font-weight:700;padding:10px 18px;border-radius:6px;border:1px solid #111;background:transparent;color:#111;cursor:pointer;text-decoration:none}
.item[data-answer=yes] .yes,.send{background:#111;color:#ececec}
.item[data-answer=change] .change{background:#e8380d;border-color:#e8380d;color:#fff}
textarea{width:100%;min-height:72px;margin-top:12px;padding:10px;font:inherit;border:1px solid #d9dadd;border-radius:6px}
.code{margin:14px 0 0}
.bar{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:center;align-items:center;gap:18px;padding:16px;background:#f1f2f3;border-top:1px solid #d9dadd}
.send[aria-disabled=true]{opacity:.35;pointer-events:none}
.foot{text-align:center;margin-top:40px}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(brand.name)}</h1>
<p class="lead">${client ? `${escapeHtml(client)}, here ` : 'Here '}${drafts.length === 1 ? 'is 1 thing' : `are ${drafts.length} things`} to check, made ${escapeHtml(day)}. Press Approve or Change on each one, then email your answers.</p>
${items}
<p class="foot">Made with Lore</p>
</main>
<div class="bar"><span class="count">0 of ${drafts.length} answered</span><a class="send" aria-disabled="true" href="#">Email my answers</a></div>
<script type="application/json" id="lore-data">${jsonForScript(data)}</script>
<script>
(function () {
  var data = JSON.parse(document.getElementById('lore-data').textContent)
  var answers = {}
  var send = document.querySelector('.send')
  var count = document.querySelector('.count')
  function update() {
    var lines = Object.keys(answers).map(function (id) {
      var a = answers[id]
      var note = a.answer === 'CHANGE' ? (a.note || '').replace(/\\s+/g, ' ').trim() : ''
      return 'LORE-' + id + '-' + a.answer + (note ? ': ' + note : '')
    })
    count.textContent = lines.length + ' of ' + data.total + ' answered'
    send.setAttribute('aria-disabled', lines.length ? 'false' : 'true')
    var body = 'My answers:\\n\\n' + lines.join('\\n') + '\\n\\nPlease keep the lines that start with LORE.'
    send.href = 'mailto:' + data.to + '?subject=' + encodeURIComponent(data.subject) + '&body=' + encodeURIComponent(body)
  }
  document.querySelectorAll('.item').forEach(function (item) {
    var id = item.getAttribute('data-id')
    var note = item.querySelector('textarea')
    item.querySelector('.yes').addEventListener('click', function () {
      answers[id] = { answer: 'YES' }
      item.setAttribute('data-answer', 'yes')
      note.hidden = true
      update()
    })
    item.querySelector('.change').addEventListener('click', function () {
      answers[id] = { answer: 'CHANGE', note: note.value }
      item.setAttribute('data-answer', 'change')
      note.hidden = false
      note.focus()
      update()
    })
    note.addEventListener('input', function () {
      if (answers[id]) answers[id].note = note.value
      update()
    })
  })
})()
</script>
</body>
</html>
`
}

export interface ClientAnswer {
  id: number
  answer: 'yes' | 'change'
  note: string | null
}

export function parseReviewReply(text: string): ClientAnswer[] {
  const found = new Map<number, ClientAnswer>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^[\s>]+/, '')
    const matches = [...line.matchAll(/LORE-(\d{1,9})-(YES|CHANGE)\b:?/gi)]
    matches.forEach((match, i) => {
      const id = Number(match[1])
      if (found.has(id)) return
      const answer = match[2].toUpperCase() === 'YES' ? 'yes' : 'change'
      const end = (match.index ?? 0) + match[0].length
      const note = line.slice(end, matches[i + 1]?.index ?? line.length).trim().slice(0, 500)
      found.set(id, { id, answer, note: answer === 'change' && note ? note : null })
    })
  }
  return [...found.values()]
}

export interface Applied {
  approved: number[]
  changed: number[]
  skipped: number[]
}

export async function applyReviewReply(brandId: number, text: string): Promise<Applied> {
  const result: Applied = { approved: [], changed: [], skipped: [] }
  for (const { id, answer, note } of parseReviewReply(text)) {
    const draft = await getDraft(id)
    if (!draft || draft.brandId !== brandId || draft.status !== 'waiting') {
      result.skipped.push(id)
      continue
    }
    if (answer === 'yes') {
      await decide(id, 'approved', 'The client said yes')
      result.approved.push(id)
    } else {
      await decide(id, 'rejected', note ? `The client asked for a change: ${note}` : 'The client asked for a change')
      result.changed.push(id)
    }
  }
  return result
}

const WEEK = 7 * 24 * 60 * 60 * 1000

export async function weekForReview(brandId: number, now = new Date()): Promise<Draft[]> {
  const since = now.getTime() - WEEK
  const drafts = await listDrafts({ brandId, status: 'waiting' })
  return drafts.filter((draft) => new Date(draft.createdAt).getTime() >= since).reverse()
}

export async function exportReview(brand: Brand, replyTo: string, client?: string): Promise<{ path: string; count: number }> {
  const drafts = await weekForReview(brand.id)
  if (!drafts.length) throw new Error('Nothing made this week is waiting')
  const now = new Date()
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('') + '-' + [now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, '0')).join('')
  const relative = `brands/${brand.id}/reviews/review-${stamp}.html`
  await platform().files.writeText(relative, buildReviewHtml({ brand, drafts, replyTo, client, madeAt: now }))
  const dir = await platform().files.dataDir()
  return { path: `${dir.replace(/\/$/, '')}/${relative}`, count: drafts.length }
}
