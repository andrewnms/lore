import { describe, expect, it } from 'vitest'
import { listLoreChanges, loreForPrompt, readBrandLock, readLore, writeLoreFile } from './lore'
import { startTestWithBrand } from './testing'
import { platform } from '../platform'

describe('lore', () => {
  it('writeLoreFile writes the file and records a lore_changes row', async () => {
    const { brand } = await startTestWithBrand()
    expect(await writeLoreFile(brand.id, 'LORE.md', '# Story\n\nA workspace.', 'first read', 'drop')).toBeTypeOf('number')
    expect(await writeLoreFile(brand.id, 'LORE.md', '# Story\n\nA workspace.', 'same again', 'drop')).toBeNull()
    await writeLoreFile(brand.id, 'LORE.md', '# Story\n\nAn AI workspace.', 'sharper', 'person')
    expect((await readLore(brand.id))['LORE.md']).toBe('# Story\n\nAn AI workspace.')
    const changes = await listLoreChanges(brand.id)
    expect(changes).toHaveLength(2)
    expect(changes[0]).toMatchObject({ file: 'LORE.md', before: '# Story\n\nA workspace.', after: '# Story\n\nAn AI workspace.', reason: 'sharper', source: 'person' })
    expect(await loreForPrompt(brand.id)).toContain('An AI workspace.')
  })

  it('lists one part changes newest first, capped, since a time, with the reason', async () => {
    const { brand } = await startTestWithBrand()
    for (let i = 1; i <= 7; i++) await writeLoreFile(brand.id, 'VOICE.md', `voice ${i}`, `edit ${i}`, 'person')
    await writeLoreFile(brand.id, 'LORE.md', 'story', 'story edit', 'person')
    const last = await listLoreChanges(brand.id, 'VOICE.md', { limit: 5 })
    expect(last.map((c) => [c.after, c.reason])).toEqual([
      ['voice 7', 'edit 7'],
      ['voice 6', 'edit 6'],
      ['voice 5', 'edit 5'],
      ['voice 4', 'edit 4'],
      ['voice 3', 'edit 3'],
    ])
    await platform().sql.execute("UPDATE lore_changes SET at = '2026-01-01T00:00:00.000Z' WHERE after IN ('voice 1', 'voice 2')")
    expect((await listLoreChanges(brand.id, 'VOICE.md', { since: '2026-06-01T00:00:00.000Z' })).length).toBe(5)
    expect((await listLoreChanges(brand.id)).length).toBe(8)
  })

  it('reads a Brand lock and drops bad entries', () => {
    const lock = readBrandLock(JSON.stringify({ logo: 'https://x/logo.svg', colors: [{ name: 'Ink', hex: '#111' }, { name: 'Bad', hex: 'red' }], fonts: [{ role: 'body', family: 'Inter' }, {}] }))
    expect(lock).toEqual({ logo: 'https://x/logo.svg', colors: [{ name: 'Ink', hex: '#111' }], fonts: [{ role: 'body', family: 'Inter' }] })
    expect(readBrandLock('not json')).toBeNull()
  })
})
