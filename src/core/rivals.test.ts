import { describe, expect, it } from 'vitest'
import { addRival, listRivals } from './rivals'
import { startTestWithBrand } from './testing'

describe('rivals', () => {
  it('adds a Rival once per Brand and url', async () => {
    const { brand } = await startTestWithBrand()
    const first = await addRival({ brandId: brand.id, name: 'Notion', url: 'notion.so/', why: 'All-in-one workspace' })
    const again = await addRival({ brandId: brand.id, name: 'Notion', url: 'https://notion.so', adLibraryUrl: 'https://www.facebook.com/ads/library/?q=notion' })
    expect(again.id).toBe(first.id)
    expect(again).toMatchObject({ url: 'https://notion.so', why: 'All-in-one workspace', adLibraryUrl: 'https://www.facebook.com/ads/library/?q=notion' })
    await addRival({ brandId: brand.id, name: 'Coda', url: 'https://coda.io' })
    expect((await listRivals(brand.id)).map((r) => r.name)).toEqual(['Notion', 'Coda'])
  })
})
