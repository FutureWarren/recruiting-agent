/**
 * Orbit's welcome motion system.
 *
 * The original demo stacked UI cards downward. Brand v2 turns the same product
 * story into one spatial scene: Orbit stays fixed at the centre while research,
 * verification, and outreach resolve around it. The user reads one continuous
 * system rather than six unrelated animations.
 */
import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import Orb from '../Orb'
import { EASE } from './motion'
import {
  HERO_CAPTIONS,
  HERO_STAGE_MS,
  HERO_TYPED_LINE,
  HERO_TYPE_INTERVAL_MS,
  captionIndex,
  nextStage
} from './heroStages'
import { CheckIcon } from './icons'
import './onboarding.css'

export default function HeroLoop(): React.JSX.Element {
  const [stage, setStage] = useState(0)
  const [cycle, setCycle] = useState(0)
  const [typed, setTyped] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = nextStage(stage)
      if (next === 0) {
        setTyped('')
        setCycle((value) => value + 1)
      }
      setStage(next)
    }, HERO_STAGE_MS[stage])
    return () => window.clearTimeout(timer)
  }, [stage, cycle])

  useEffect(() => {
    if (stage !== 4) return
    setTyped('')
    let index = 0
    const timer = window.setInterval(() => {
      index += 1
      setTyped(HERO_TYPED_LINE.slice(0, index))
      if (index >= HERO_TYPED_LINE.length) window.clearInterval(timer)
    }, HERO_TYPE_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [stage, cycle])

  const caption = captionIndex(stage)
  const orbState = stage >= 5 ? 'success' : stage === 0 ? 'thinking' : 'working'

  return (
    <div className="hero-loop orbit-system-loop" aria-hidden>
      <motion.div
        className="hero-frame orbit-system-frame"
        animate={{ opacity: stage === 6 ? 0.32 : 1 }}
        transition={{ duration: 0.5, ease: EASE }}
      >
        <div className="orbit-system-grid" key={cycle}>
          <div className="orbit-system-axis orbit-axis-a" />
          <div className="orbit-system-axis orbit-axis-b" />
          <div className="orbit-system-axis orbit-axis-c" />

          <motion.div
            className="orbit-system-core"
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: EASE }}
          >
            <Orb state={orbState} size={82} decorative />
          </motion.div>

          <motion.div
            className="orbit-system-card orbit-research"
            initial={{ opacity: 0, x: -18, y: 7 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.48, ease: EASE }}
          >
            <small>Research</small>
            <strong>Sarah Chen</strong>
            <p>Analyst · Greenhill · New York</p>
            <AnimatePresence>
              {stage >= 2 && (
                <motion.b
                  className="orbit-system-tag"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                >
                  91% fit
                </motion.b>
              )}
            </AnimatePresence>
          </motion.div>

          <AnimatePresence>
            {stage >= 3 && (
              <motion.div
                className="orbit-system-card orbit-verify"
                initial={{ opacity: 0, x: 16, y: 8 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.42, ease: EASE }}
              >
                <small>Verify</small>
                <strong>s.chen@example.com</strong>
                <p>Professional address found</p>
                <span className="orbit-system-verified">
                  <CheckIcon size={10} /> verified
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {stage >= 4 && (
              <motion.div
                className="orbit-system-card orbit-compose"
                initial={{ opacity: 0, y: 18, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.44, ease: EASE }}
              >
                <div className="orbit-compose-top">
                  <small>Compose</small>
                  {stage >= 5 && (
                    <motion.span
                      className="orbit-system-sent"
                      initial={{ opacity: 0, scale: 0.75 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 22 }}
                    >
                      <CheckIcon size={10} /> Draft ready
                    </motion.span>
                  )}
                </div>
                <strong>NYU student — quick coffee chat?</strong>
                <p className="orbit-typed">
                  {typed || 'Grounding the note in your background…'}
                  {stage === 4 && <i className="hero-caret" />}
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="orbit-system-live"><i /> Runs in your own browser</div>
        </div>
      </motion.div>

      <div className="hero-steps">
        {HERO_CAPTIONS.map((label, index) => (
          <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            {index > 0 && <span className="hero-step-sep" />}
            <span className={`hero-step${index === caption ? ' active' : ''}`}>
              <i />
              {label}
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}
