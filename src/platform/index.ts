import type { Platform } from './types'

export type * from './types'

let current: Platform | null = null

export function setPlatform(next: Platform): void {
  current = next
}

export function platform(): Platform {
  if (!current) throw new Error('The platform was not set up before use')
  return current
}
