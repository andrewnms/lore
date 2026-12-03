import type { ScreenId } from '../slices/types'

const waiting = new Map<ScreenId, string>()

export function handTo(screen: ScreenId, value: string): void {
  waiting.set(screen, value)
}

export function takeFor(screen: ScreenId): string | null {
  const value = waiting.get(screen) ?? null
  waiting.delete(screen)
  return value
}
