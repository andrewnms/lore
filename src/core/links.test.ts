import { describe, expect, it } from 'vitest'
import { platform } from '../platform'
import { trackedLink } from './links'
import { startTestWithBrand } from './testing'

describe('trackedLink', () => {
  it('adds UTM tags and stores a row', async () => {
    const { brand } = await startTestWithBrand()
    const url = await trackedLink(brand.id, 7, 'https://team-brain.com/pricing?plan=team', { source: 'x', medium: 'social', campaign: 'launch' })
    const tagged = new URL(url)
    expect(tagged.searchParams.get('plan')).toBe('team')
    expect(tagged.searchParams.get('utm_source')).toBe('x')
    expect(tagged.searchParams.get('utm_medium')).toBe('social')
    expect(tagged.searchParams.get('utm_campaign')).toBe('launch')
    expect(tagged.searchParams.get('utm_content')).toBe('draft-7')
    const rows = await platform().sql.select('SELECT * FROM links')
    expect(rows).toEqual([expect.objectContaining({ brand_id: brand.id, draft_id: 7, utm_content: 'draft-7', url: 'https://team-brain.com/pricing?plan=team' })])
  })
})
