/**
 * Light/dark preference — a per-device rendering choice, not account data, so
 * it lives in localStorage rather than the profile database.
 */
export type ThemePreference = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'orbit-theme'

export function getStoredTheme(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    // First launch defaults to Light. Preserve every explicit past choice,
    // including System, on this device.
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'light'
  } catch {
    return 'light'
  }
}

/**
 * The theme actually in effect right now, resolving `system` against the OS
 * the same way theme.css's media query does. For code that must pick literal
 * color values instead of CSS custom properties (e.g. framer-motion's
 * backgroundColor interpolation, which cannot read `var(...)`).
 */
export function resolvedTheme(): 'light' | 'dark' {
  const explicit = document.documentElement.getAttribute('data-theme')
  if (explicit === 'light' || explicit === 'dark') return explicit
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * `system` removes the override so `prefers-color-scheme` decides in
 * theme.css; `light`/`dark` set `data-theme`, which theme.css honors even
 * when it disagrees with the OS.
 */
export function applyTheme(preference: ThemePreference): void {
  const root = document.documentElement
  if (preference === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', preference)
  try {
    window.localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // A private window or blocked storage just means the choice does not
    // survive a restart; the theme itself still applies for this session.
  }
}
