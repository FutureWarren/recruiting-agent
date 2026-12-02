import { applyOrbitDesign } from './state/design'
import { applyTheme, getStoredTheme } from './state/theme'

declare global {
  interface Window {
    orbitAppearance: { get: typeof getStoredTheme; set: typeof applyTheme }
  }
}

applyTheme(getStoredTheme())
applyOrbitDesign()
window.orbitAppearance = { get: getStoredTheme, set: applyTheme }
