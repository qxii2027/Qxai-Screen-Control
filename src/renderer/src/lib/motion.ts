import gsap from 'gsap'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(useGSAP)

export const reducedMotion =
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function dur(seconds: number): number {
  return reducedMotion ? 0 : seconds
}

/**
 * Damped-spring easing in the spirit of Apple's
 * `Animation.spring(response:dampingFraction:)`.
 *
 * `response` is roughly the natural oscillation period in seconds and
 * `damping` is the damping fraction (1 = critically damped). The returned
 * function maps normalized tween progress to eased progress, so it can be
 * passed directly to GSAP as `ease`.
 */
export function springEase(
  response = 0.55,
  damping = 0.825,
  settle = 0.66
): (progress: number) => number {
  const omega = (2 * Math.PI) / Math.max(response, 0.08)
  const omegaD = omega * Math.sqrt(Math.max(0, 1 - damping * damping))
  const decay = damping * omega

  return (progress: number): number => {
    if (progress <= 0) return 0
    if (progress >= 1) return 1
    const t = progress * settle
    const value =
      1 -
      Math.exp(-decay * t) *
        (Math.cos(omegaD * t) + (decay / (omegaD || 1)) * Math.sin(omegaD * t))
    return value
  }
}

// Apple's default UI spring is roughly response 0.55 / damping 0.825.
export const spring = springEase(0.55, 0.825, 0.66)
export const springSnappy = springEase(0.38, 0.8, 0.48)
export const springSoft = springEase(0.7, 0.86, 0.8)
export const springPlayful = springEase(0.5, 0.68, 0.62)

export const EASE = {
  out: 'power3.out',
  soft: 'power2.out',
  spring: springSnappy,
  in: 'power2.in',
  breathe: 'sine.inOut'
} as const

export const DURATION = {
  fast: 0.16,
  base: 0.3,
  slow: 0.46
} as const

export { gsap, useGSAP }
