/**
 * Orbit — the product's visual identity and live agent state.
 *
 * At rest it is exactly the mark on the website and the app icon: a dark ring
 * with a violet satellite at twelve o'clock. Every state is motion layered on
 * that mark, never a different symbol:
 *   idle      — the field around the ring breathes, barely
 *   thinking  — the satellite orbits slowly with a short light trail
 *   working   — a quicker orbit, a longer trail, a slow counter-rotating rail
 *   waiting   — the satellite parks at twelve and amber ripples leave the ring
 *   success   — a green ring draws itself closed, then the check
 *   error     — red, still, desaturated
 *
 * The trail is a conic gradient masked down to the ring's own band, rotating
 * with the satellite — so the light travels along the ring rather than
 * floating near it. Small sizes (the top-bar mark) drop every effect and keep
 * only the ring and the satellite, which is what stays crisp at 24px.
 *
 * The API is unchanged, so every surface that already uses <Orb> inherits it.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

export type OrbState = 'idle' | 'thinking' | 'working' | 'success' | 'waiting' | 'error'

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]

const LABELS: Record<OrbState, string> = {
  idle: 'Agent idle',
  thinking: 'Agent thinking',
  working: 'Agent working',
  success: 'Agent finished',
  waiting: 'Agent waiting for you',
  error: 'Agent stopped'
}

const RGB = {
  accent: '92, 92, 242',
  success: '25, 121, 83',
  warn: '155, 104, 24',
  danger: '184, 70, 59'
}

const TRAIL = '150, 150, 255'

// Geometry in a 100-unit box, matching the original mark's proportions.
const R = 33.6
const STROKE = 6.8

export interface OrbProps {
  state: OrbState
  size?: number
  decorative?: boolean
  className?: string
  style?: React.CSSProperties
}

export default function Orb({
  state,
  size = 132,
  decorative = false,
  className,
  style
}: OrbProps): React.JSX.Element {
  const reduceMotion = useReducedMotion() ?? false

  const moving = (state === 'thinking' || state === 'working') && !reduceMotion
  const rich = size >= 46
  const success = state === 'success'
  const waiting = state === 'waiting'
  const error = state === 'error'

  const tone = success ? RGB.success : waiting ? RGB.warn : error ? RGB.danger : RGB.accent
  // Success starts from a faint green track so the closing ring has something
  // to draw over; the full colour arrives with the draw, not before it.
  const ringColor = success ? `rgba(${RGB.success}, 0.16)` : waiting ? 'var(--warn)' : error ? 'var(--danger)' : 'var(--ink)'
  const satellite = success ? 'var(--success)' : error ? 'var(--danger)' : waiting ? 'var(--warn)' : 'var(--accent)'

  const lap = state === 'working' ? 2.6 : 4.4
  const trail = state === 'working' ? 118 : 64

  // The band the trail is allowed to paint: exactly the ring's stroke, in
  // percent of the box's closest side (50 units).
  const inner = ((R - STROKE / 2) / 50) * 100
  const outer = ((R + STROKE / 2) / 50) * 100
  const bandMask = `radial-gradient(closest-side, transparent ${inner - 0.6}%, #000 ${inner}%, #000 ${outer}%, transparent ${outer + 0.6}%)`

  const dot = Math.max(5, size * 0.145)
  const dotTop = size * ((50 - R) / 100) - dot / 2

  return (
    <div
      className={className}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : LABELS[state]}
      aria-hidden={decorative || undefined}
      style={{ position: 'relative', width: size, height: size, flex: 'none', ...style }}
    >
      {/* Field. Present enough to give the large states some air, faint
          enough never to smudge the mark. */}
      {rich && (
        <motion.div
          aria-hidden
          animate={
            reduceMotion
              ? { opacity: 0.5, scale: 1 }
              : moving
                ? { opacity: [0.55, 0.95, 0.55], scale: [0.97, 1.05, 0.97] }
                : state === 'idle'
                  ? { opacity: [0.35, 0.55, 0.35], scale: [0.99, 1.02, 0.99] }
                  : { opacity: success ? 0.8 : 0.45, scale: 1 }
          }
          transition={
            reduceMotion || (!moving && state !== 'idle')
              ? { duration: 0.5, ease: EASE }
              : { duration: moving ? 3.8 : 7.2, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{
            position: 'absolute',
            inset: '-22%',
            borderRadius: '50%',
            // A halo around the ring, clear in the middle — a filled disc reads
            // as a button, not as light.
            background: `radial-gradient(circle, transparent 30%, rgba(${tone}, 0.13) 46%, rgba(${tone}, 0.04) 58%, transparent 70%)`,
            pointerEvents: 'none'
          }}
        />
      )}

      {/* The slow rail: a dashed hairline turning against the satellite, so a
          working agent reads as a system in motion, not a spinner. */}
      <AnimatePresence>
        {state === 'working' && size >= 80 && (
          <motion.svg
            key="rail"
            viewBox="0 0 100 100"
            aria-hidden
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1, rotate: reduceMotion ? 0 : -360 }}
            exit={{ opacity: 0, scale: 1.04 }}
            transition={{
              opacity: { duration: 0.5, ease: EASE },
              scale: { duration: 0.5, ease: EASE },
              rotate: { duration: 38, repeat: Infinity, ease: 'linear' }
            }}
            style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
          >
            <circle cx="50" cy="50" r="47" fill="none" stroke={`rgba(${RGB.accent}, 0.22)`} strokeWidth="0.5" strokeDasharray="0.6 3.4" strokeLinecap="round" />
          </motion.svg>
        )}
      </AnimatePresence>

      {/* Waiting: the ring asks for attention by sending light outward, not by
          flashing itself. */}
      {waiting && rich && !reduceMotion && [0, 1].map((i) => (
        <motion.div
          key={`ripple-${i}`}
          aria-hidden
          initial={{ opacity: 0, scale: 0.72 }}
          animate={{ opacity: [0, 0.55, 0], scale: [0.72, 1.18, 1.32] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeOut', delay: i * 1.2 }}
          style={{
            position: 'absolute',
            inset: `${50 - R - STROKE / 2}%`,
            borderRadius: '50%',
            border: `1.5px solid rgba(${RGB.warn}, 0.55)`,
            pointerEvents: 'none'
          }}
        />
      ))}

      {/* The mark itself. */}
      <motion.svg
        viewBox="0 0 100 100"
        aria-hidden
        animate={{ opacity: error ? 0.72 : 1 }}
        transition={{ duration: 0.4, ease: EASE }}
        style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
      >
        {rich && (
          <circle cx="50" cy="53.2" r={R} fill="none" stroke="rgba(21,21,26,0.08)" strokeWidth={STROKE + 2} style={{ filter: 'blur(2.6px)' }} />
        )}
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke={ringColor}
          strokeWidth={STROKE}
          style={{ transition: 'stroke 420ms cubic-bezier(0.22,1,0.36,1)' }}
        />
        {/* Success draws its ring closed from twelve o'clock. */}
        <AnimatePresence>
          {success && (
            <motion.circle
              key="close"
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke="var(--success)"
              strokeWidth={STROKE}
              strokeLinecap="round"
              transform="rotate(-90 50 50)"
              initial={{ pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.9, ease: EASE }}
            />
          )}
        </AnimatePresence>
      </motion.svg>

      {/* Satellite and its light trail turn together, so every lap returns to
          the canonical mark at twelve. */}
      <motion.div
        aria-hidden
        animate={moving ? { rotate: 360 } : { rotate: 0 }}
        transition={moving ? { duration: lap, repeat: Infinity, ease: 'linear' } : { duration: 0.7, ease: EASE }}
        style={{ position: 'absolute', inset: 0 }}
      >
        <AnimatePresence>
          {moving && rich && (
            <motion.div
              key={`trail-${state}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: EASE }}
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                // Lighter than the satellite: this is light running along a dark
                // ring, and the same violet over black reads as a bruise.
                background: `conic-gradient(from 0deg, rgba(${TRAIL}, 0) 0deg, rgba(${TRAIL}, 0) ${360 - trail}deg, rgba(${TRAIL}, 0.4) ${360 - trail * 0.45}deg, rgba(${TRAIL}, 1) 358deg, rgba(${TRAIL}, 0) 360deg)`,
                WebkitMaskImage: bandMask,
                maskImage: bandMask
              }}
            />
          )}
        </AnimatePresence>
        <motion.span
          animate={
            state === 'working' && !reduceMotion
              ? { scale: [1, 1.14, 1] }
              : { scale: success ? 0.92 : 1 }
          }
          transition={
            state === 'working' && !reduceMotion
              ? { duration: 1.3, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.35, ease: EASE }
          }
          style={{
            position: 'absolute',
            top: dotTop,
            left: '50%',
            width: dot,
            height: dot,
            marginLeft: -dot / 2,
            borderRadius: '50%',
            background: satellite,
            transition: 'background 420ms cubic-bezier(0.22,1,0.36,1)',
            boxShadow: size >= 40
              ? `0 0 0 ${Math.max(2, size * 0.024)}px var(--surface), 0 0 ${size * 0.16}px rgba(${tone}, ${moving ? 0.55 : 0.28})`
              : undefined
          }}
        />
      </motion.div>

      {/* Success is the only state that earns a glyph. */}
      <AnimatePresence>
        {success && size >= 42 && (
          <motion.svg
            key="check"
            viewBox="0 0 40 40"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4, ease: EASE, delay: reduceMotion ? 0 : 0.55 }}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: size * 0.28,
              height: size * 0.28,
              marginLeft: -size * 0.14,
              marginTop: -size * 0.14
            }}
            aria-hidden
          >
            <motion.path
              d="M8 20.5 16.5 29 32 12.5"
              fill="none"
              stroke="var(--success)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reduceMotion ? 0 : 0.5, ease: EASE, delay: reduceMotion ? 0 : 0.7 }}
            />
          </motion.svg>
        )}
      </AnimatePresence>
    </div>
  )
}
