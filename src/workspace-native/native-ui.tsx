import { createRoot, type Root } from 'react-dom/client'
import Orb, { type OrbState } from './components/Orb'
import HeroLoop from './components/onboarding/HeroLoop'
import './shared.css'
import './native-elements.css'

const orbStates = new Set<OrbState>(['idle', 'thinking', 'working', 'waiting', 'success', 'error'])

class OrbitNativeOrb extends HTMLElement {
  static observedAttributes = ['size', 'state', 'aria-hidden']
  private root?: Root

  connectedCallback() {
    this.root ??= createRoot(this)
    this.renderOrb()
  }

  attributeChangedCallback() {
    this.renderOrb()
  }

  disconnectedCallback() {
    this.root?.unmount()
    this.root = undefined
  }

  private renderOrb() {
    const state = this.getAttribute('state') as OrbState
    const size = Number(this.getAttribute('size'))
    this.root?.render(
      <Orb
        state={orbStates.has(state) ? state : 'idle'}
        size={Number.isFinite(size) && size > 0 ? size : 132}
        decorative={this.getAttribute('aria-hidden') === 'true'}
      />
    )
  }
}

class OrbitNativeDemo extends HTMLElement {
  private root?: Root

  connectedCallback() {
    this.root ??= createRoot(this)
    this.root.render(<HeroLoop />)
  }

  disconnectedCallback() {
    this.root?.unmount()
    this.root = undefined
  }
}

customElements.define('orbit-native-orb', OrbitNativeOrb)
customElements.define('orbit-native-demo', OrbitNativeDemo)
