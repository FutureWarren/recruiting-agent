/**
 * Shared framer-motion variants + easing for the onboarding flow.
 * Keeps every screen on the same rhythm: 0.25–0.5s, ease [0.22,1,0.36,1],
 * staggered children ~0.06s.
 */
import type { Variants } from 'framer-motion'

export const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]

/** One timing vocabulary for ordinary screen changes, guidance, and feedback.
 * Animation describes what changed; it never fakes work or progress. */
export const MOTION = {
  tap: 0.12,
  feedback: 0.18,
  screen: 0.24,
  reveal: 0.32
} as const

export function screenMotion(reduced: boolean): {
  initial: { opacity: number; y?: number }
  animate: { opacity: number; y?: number }
  exit: { opacity: number; y?: number }
  transition: { duration: number; ease: typeof EASE }
} {
  return {
    initial: reduced ? {opacity: 0} : {opacity: 0, y: 9},
    animate: reduced ? {opacity: 1} : {opacity: 1, y: 0},
    exit: reduced ? {opacity: 0} : {opacity: 0, y: -5},
    transition: {duration: reduced ? 0 : MOTION.screen, ease: EASE}
  }
}

export function revealTransition(reduced: boolean, delay = 0): {
  duration: number; ease: typeof EASE; delay: number
} {
  return {duration: reduced ? 0 : MOTION.reveal, ease: EASE, delay: reduced ? 0 : delay}
}


/** Container that staggers its children in. */
export const stack: Variants = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.06, delayChildren: 0.04 }
  }
}

/** Standard "rise into place" entrance for blocks of content. */
export const rise: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } }
}

/** Springy pop, used for chips and badges. */
export const pop: Variants = {
  hidden: { opacity: 0, scale: 0.7, y: 6 },
  show: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { type: 'spring', stiffness: 420, damping: 26 }
  }
}
