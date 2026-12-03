import { describe, expect, it } from 'vitest'
import { handTo, takeFor } from './handoff'

describe('handoff', () => {
  it('gives a handed value once, then null', () => {
    handTo('studio', 'A video about slow mornings')
    expect(takeFor('studio')).toBe('A video about slow mornings')
    expect(takeFor('studio')).toBeNull()
  })

  it('keeps each screen apart and keeps only the latest value', () => {
    handTo('studio', 'first')
    handTo('studio', 'second')
    handTo('approve', 'for check')
    expect(takeFor('swipes')).toBeNull()
    expect(takeFor('studio')).toBe('second')
    expect(takeFor('approve')).toBe('for check')
  })
})
