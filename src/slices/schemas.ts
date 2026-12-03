import type { SliceId } from './types'
import { schema as drop } from './drop/schema'
import { schema as briefing } from './briefing/schema'
import { schema as swipes } from './swipes/schema'
import { schema as canvas } from './canvas/schema'
import { schema as studio } from './studio/schema'
import { schema as ledger } from './ledger/schema'
import { schema as approve } from './approve/schema'
import { schema as social } from './social/schema'
import { schema as outbound } from './outbound/schema'
import { schema as playbooks } from './playbooks/schema'

export const SLICE_SCHEMAS: Record<SliceId, string[]> = {
  drop, briefing, swipes, canvas, studio, ledger, approve, social, outbound, playbooks,
}
