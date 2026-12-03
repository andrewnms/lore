import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { addBrand } from '../src/core/brands'
import { migrate } from '../src/core/db'
import { addDraft, listDrafts, type DraftKind } from '../src/core/drafts'
import { LORE_FILES, writeLoreFile } from '../src/core/lore'
import { addRival, listRivals } from '../src/core/rivals'
import { setPlatform } from '../src/platform'
import { nodePlatform } from './node-platform.ts'

const portIndex = process.argv.indexOf('--port')
const port = portIndex > 0 ? process.argv[portIndex + 1] : '1430'
const dataDir = resolve(import.meta.dirname, '..', '.dev-data', port)
const seedDir = join(import.meta.dirname, 'seed', 'team-brain')
const metaAdLibrary = (name: string) =>
  `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&q=${encodeURIComponent(name)}&search_type=keyword_unordered`

setPlatform(nodePlatform(dataDir))
await migrate()

const brand = await addBrand({ name: 'Team Brain', url: 'https://team-brain.com' })
for (const file of LORE_FILES) {
  await writeLoreFile(brand.id, file, await readFile(join(seedDir, file), 'utf8'), 'Seed Lore read from team-brain.com', 'seed')
}

const rivals: { name: string; url: string; why: string }[] = JSON.parse(await readFile(join(seedDir, 'rivals.json'), 'utf8'))
for (const rival of rivals) await addRival({ brandId: brand.id, ...rival, adLibraryUrl: metaAdLibrary(rival.name.replace(/\s*\(.*\)$/, '')) })

const drafts: { kind: DraftKind; channel: string; title: string; body: string }[] = JSON.parse(await readFile(join(seedDir, 'drafts.json'), 'utf8'))
const existing = await listDrafts({ brandId: brand.id, slice: 'drop' })
for (const draft of drafts) {
  if (existing.some((d) => d.title === draft.title && d.channel === draft.channel)) continue
  await addDraft({ brandId: brand.id, slice: 'drop', speaker: draft.channel === 'linkedin' ? 'Founder' : null, ...draft })
}

const waiting = await listDrafts({ brandId: brand.id, status: 'waiting' })
console.log(`Seeded Brand ${brand.id} "${brand.name}" in ${dataDir}: Lore files ${LORE_FILES.length}, Rivals ${(await listRivals(brand.id)).length}, waiting Drafts ${waiting.length}`)
