import { describe, expect, it } from 'vitest'
import { askJson } from './ai'
import { writeLoreFile } from './lore'
import { isRecord, readString } from './read'
import { getReceipt } from './receipts'
import { startTestWithBrand } from './testing'

const readHook = (value: unknown) => (isRecord(value) && readString(value.hook) ? { hook: readString(value.hook)! } : null)
const schema = { type: 'object', properties: { hook: { type: 'string' } }, required: ['hook'] }

describe('askJson', () => {
  it('adds the Lore, reads the answer and writes a Receipt', async () => {
    const { fake, brand } = await startTestWithBrand({ ai: { hook: { hook: 'Your team, one workspace.' } } })
    await writeLoreFile(brand.id, 'VOICE.md', 'Plain words only.', 'test', 'test')
    const result = await askJson({ brandId: brand.id, slice: 'studio', task: 'hook', prompt: 'Write a hook', schema, read: readHook })
    expect(result.value).toEqual({ hook: 'Your team, one workspace.' })
    expect(result.error).toBeNull()
    expect(fake.calls.ai[0].system).toContain('Plain words only.')
    expect(await getReceipt(result.receiptId)).toMatchObject({ ok: true, slice: 'studio', task: 'hook', brandId: brand.id })
  })

  it('returns a null value and a failed Receipt on malformed JSON', async () => {
    const { brand } = await startTestWithBrand({ ai: { hook: 'Sure! {"hook": oops' } })
    const result = await askJson({ brandId: brand.id, slice: 'studio', task: 'hook', prompt: 'Write a hook', schema, read: readHook })
    expect(result.value).toBeNull()
    expect(result.error).toMatch(/expected shape/)
    expect(await getReceipt(result.receiptId)).toMatchObject({ ok: false })
  })

  it('returns a null value when the JSON has the wrong shape', async () => {
    const { brand } = await startTestWithBrand({ ai: { hook: { title: 'no hook here' } } })
    const result = await askJson({ brandId: brand.id, slice: 'studio', task: 'hook', prompt: 'Write a hook', schema, read: readHook })
    expect(result.value).toBeNull()
  })

  it('asks once more when the first answer is garbled', async () => {
    let asked = 0
    const { fake, brand } = await startTestWithBrand({ ai: { hook: () => ({ ok: true, text: '', json: asked++ === 0 ? { title: 'garbled' } : { hook: 'Second try.' }, ms: 1, costUsd: 0 }) } })
    const result = await askJson({ brandId: brand.id, slice: 'studio', task: 'hook', prompt: 'Write a hook', schema, read: readHook })
    expect(result.value).toEqual({ hook: 'Second try.' })
    expect(fake.calls.ai).toHaveLength(2)
    expect(await getReceipt(result.receiptId)).toMatchObject({ ok: true })
  })

  it('stops a running call and still writes a Receipt', async () => {
    const { brand } = await startTestWithBrand({ ai: { hook: () => new Promise(() => undefined) } })
    const stop = new AbortController()
    const pending = askJson({ brandId: brand.id, slice: 'studio', task: 'hook', prompt: 'Write a hook', schema, read: readHook, signal: stop.signal })
    stop.abort()
    const result = await pending
    expect(result.value).toBeNull()
    expect(result.error).toBe('stopped')
    expect(await getReceipt(result.receiptId)).toMatchObject({ ok: false, outputSummary: 'Stopped' })
  })
})
