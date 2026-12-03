import { describe, expect, it } from 'vitest'
import { activeBrand, addBrand, brandSite, listBrands, setActiveBrand } from './brands'
import { loreForPrompt } from './lore'
import { startTest } from './testing'

describe('brands', () => {
  it('adds a Brand once per url and keeps one active', async () => {
    await startTest()
    const a = await addBrand({ name: 'Team Brain', url: 'team-brain.com' })
    const again = await addBrand({ name: 'Team Brain', url: 'https://team-brain.com/' })
    const b = await addBrand({ name: 'Oddbird', url: 'https://oddbird.net' })
    expect(again.id).toBe(a.id)
    expect(await listBrands()).toHaveLength(2)
    expect((await activeBrand())?.id).toBe(b.id)
    await setActiveBrand(a.id)
    expect((await activeBrand())?.id).toBe(a.id)
  })

  it('adds a Brand with no website and can leave the active Brand alone', async () => {
    await startTest()
    const site = await addBrand({ name: 'Team Brain', url: 'team-brain.com' })
    const a = await addBrand({ name: 'Corner Bakery', url: null, activate: false })
    const b = await addBrand({ name: 'Corner Bakery', url: null, activate: false })
    expect(a.id).not.toBe(b.id)
    expect(a.active).toBe(false)
    expect(brandSite(a)).toBeNull()
    expect(brandSite(site)).toBe('https://team-brain.com')
    expect((await activeBrand())?.id).toBe(site.id)
    expect(await loreForPrompt(a.id)).toContain('site=""')
  })
})
