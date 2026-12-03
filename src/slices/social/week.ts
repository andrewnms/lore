export const SLOT_HOURS = [9, 11]
export const PER_DAY = SLOT_HOURS.length

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function startOfWeek(date: Date): Date {
  const day = startOfDay(date)
  return addDays(day, -((day.getDay() + 6) % 7))
}

export function weekDays(start: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function atHour(day: Date, hour: number, minute = 0): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute)
}

export function spread(count: number, taken: Map<string, number>, now: Date): Date[] {
  const times: Date[] = []
  const used = new Map(taken)
  const today = startOfDay(now)
  for (let week = 0; times.length < count && week < 52; week++) {
    for (const day of weekDays(addDays(startOfWeek(now), week * 7))) {
      if (day < today) continue
      const key = dayKey(day)
      for (let slot = used.get(key) ?? 0; slot < PER_DAY && times.length < count; slot++) {
        const time = atHour(day, SLOT_HOURS[slot])
        if (time <= now) continue
        times.push(time)
        used.set(key, (used.get(key) ?? 0) + 1)
      }
      if (times.length >= count) break
    }
  }
  return times.sort((a, b) => a.getTime() - b.getTime())
}

export function moveToDay(time: Date, day: Date, now: Date): Date {
  const moved = atHour(day, time.getHours(), time.getMinutes())
  return moved > now ? moved : new Date(now.getTime() + 15 * 60_000)
}
