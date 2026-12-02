/**
 * Pure timing/stage model for the Welcome hero loop, kept free of React so it
 * can be unit-tested in a node environment.
 *
 * Stages:
 *   0 profile card slides in
 *   1 AI scan shimmer sweeps the card
 *   2 "Match 91" badge pops
 *   3 verified email pill appears
 *   4 Gmail-style compose card types the first line
 *   5 "Sent" state
 *   6 fade out before the loop restarts
 */

export const HERO_STAGE_MS = [1500, 1300, 1050, 1150, 2900, 1400, 600] as const

export const HERO_TYPED_LINE =
  "Hi Sarah — I'm a junior at NYU currently recruiting for investment banking…"

export const HERO_TYPE_INTERVAL_MS = 34

export function totalLoopMs(): number {
  return HERO_STAGE_MS.reduce((a, b) => a + b, 0)
}

/** Next stage index; wraps to 0 after the final fade stage. */
export function nextStage(stage: number): number {
  return stage >= HERO_STAGE_MS.length - 1 ? 0 : stage + 1
}

/** Milliseconds needed to finish typing the compose line. */
export function typingDurationMs(): number {
  return HERO_TYPED_LINE.length * HERO_TYPE_INTERVAL_MS
}

/**
 * The three things the agent does, narrated under the hero as the loop plays.
 * Keeps the reserved stage height feeling composed rather than empty.
 */
export const HERO_CAPTIONS = ['Finds the right people', 'Verifies their email', 'Writes the intro']

/** Which caption is active for a given stage. */
export function captionIndex(stage: number): number {
  if (stage >= 4) return 2
  if (stage === 3) return 1
  return 0
}
