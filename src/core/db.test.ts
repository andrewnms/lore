import { describe, expect, it } from 'vitest'
import { platform } from '../platform'
import { migrate } from './db'
import { startTest } from './testing'

describe('migrate', () => {
  it('runs twice without harm and keeps rows', async () => {
    await startTest()
    await platform().sql.execute("INSERT INTO brands (name, url) VALUES ('A', 'https://a.example')")
    await migrate()
    await migrate()
    const tables = await platform().sql.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['brands', 'drafts', 'events', 'links', 'lore_changes', 'receipts', 'rivals']))
    expect(await platform().sql.select('SELECT * FROM brands')).toHaveLength(1)
  })
})
