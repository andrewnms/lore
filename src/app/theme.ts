export type ThemeChoice = 'light' | 'dark' | 'system'

const KEY = 'lore.theme'

export function savedTheme(): ThemeChoice {
  const value = localStorage.getItem(KEY)
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function saveTheme(choice: ThemeChoice): void {
  localStorage.setItem(KEY, choice)
  applyTheme(choice)
}

export function themeFor(choice: ThemeChoice, forceDark = false): 'dark' | 'light' {
  return forceDark || choice === 'dark' || (choice === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'
}

export function applyTheme(choice: ThemeChoice, forceDark = false): void {
  document.documentElement.dataset.theme = themeFor(choice, forceDark)
}

// A screen that flips light to dark cross-fades with the flip (200 ms, set in app.css), so no screen shows in the wrong colours.
export function withThemeFade(next: 'dark' | 'light', update: () => void): void {
  const root = document.documentElement
  if (root.dataset.theme === next || !('startViewTransition' in document) || matchMedia('(prefers-reduced-motion: reduce)').matches) return update()
  document.startViewTransition(() => {
    update()
    root.dataset.theme = next
  })
}
