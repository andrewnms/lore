import type { Draft } from '../../core/drafts'
import { getReceipt, type Receipt } from '../../core/receipts'
import { platform } from '../../platform'
import { receiptIdOf } from './words'

export async function receiptChain(draft: Draft, max = 12): Promise<Receipt[]> {
  let id = receiptIdOf(draft)
  if (id === null) {
    const [row] = await platform().sql.select<{ id: number }>(
      'SELECT id FROM receipts WHERE brand_id = ? AND slice = ? AND at <= ? ORDER BY id DESC LIMIT 1',
      [draft.brandId, draft.slice, draft.createdAt],
    )
    id = row ? Number(row.id) : null
  }
  const chain: Receipt[] = []
  while (id !== null && chain.length < max) {
    const receipt = await getReceipt(id)
    if (!receipt || chain.some((r) => r.id === receipt.id)) break
    chain.push(receipt)
    id = receipt.parentId
  }
  return chain
}
