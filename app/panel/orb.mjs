// Orbit's ring, as on the website (src/workspace-native/components/Orb.tsx): a
// dark ring with a violet satellite. At rest it breathes, at work the satellite
// circles, amber waits for the person, green closes and is ticked.
const SVG = 'http://www.w3.org/2000/svg'
const STATES = ['idle', 'working', 'waiting', 'success']

export function createOrb() {
  const orb = document.createElement('div'), svg = document.createElementNS(SVG, 'svg'), turn = document.createElement('i')
  const draw = (tag, values) => { const node = document.createElementNS(SVG, tag); for (const [name, value] of Object.entries(values)) node.setAttribute(name, value); svg.append(node) }
  orb.className = 'orb'
  orb.dataset.state = 'idle'
  orb.setAttribute('aria-hidden', 'true')
  svg.setAttribute('viewBox', '0 0 100 100')
  draw('circle', { class: 'orb-ring', cx: 50, cy: 50, r: 33.6 })
  draw('circle', { class: 'orb-close', cx: 50, cy: 50, r: 33.6, pathLength: 1, transform: 'rotate(-90 50 50)' })
  draw('path', { class: 'orb-check', d: 'M39 50.5 46.8 58.5 61.5 42.5', pathLength: 1 })
  turn.className = 'orb-turn'
  turn.append(Object.assign(document.createElement('i'), { className: 'orb-trail' }), Object.assign(document.createElement('i'), { className: 'orb-dot' }))
  orb.append(Object.assign(document.createElement('i'), { className: 'orb-field' }), svg, turn)
  return orb
}
/** Only a real change touches the ring, so its motion never jumps. */
export function setOrb(orb, state) {
  const next = STATES.includes(state) ? state : 'idle'
  if (orb.dataset.state !== next) orb.dataset.state = next
}
