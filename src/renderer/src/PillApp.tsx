import { useEffect, useRef, useState } from 'react'
import type { PillState } from '@shared/types'
import { CloseIcon, StopIcon } from './components/icons'
import { EASE, dur, gsap, springPlayful, springSnappy, springSoft, useGSAP } from './lib/motion'
import secretaryAvatar from './assets/secretary-avatar.png'

export function PillApp(): React.JSX.Element {
  const [state, setState] = useState<PillState | null>(null)
  const [confirming, setConfirming] = useState(false)
  const pillRef = useRef<HTMLDivElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    return window.qxai.pill.onState((next) => setState(next))
  }, [])

  useGSAP(() => {
    gsap.fromTo(
      pillRef.current,
      { opacity: 0, scale: 0.9, y: 14 },
      { opacity: 1, scale: 1, y: 0, duration: dur(0.55), ease: springSnappy, force3D: true }
    )
  }, [])

  useGSAP(
    () => {
      if (confirming) {
        gsap.to(statusRef.current, {
          opacity: 0,
          scale: 0.94,
          duration: dur(0.14),
          ease: EASE.in
        })
        gsap.fromTo(
          confirmRef.current,
          { opacity: 0, scale: 0.96, y: 8 },
          {
            opacity: 1,
            scale: 1,
            y: 0,
            duration: dur(0.5),
            delay: dur(0.06),
            ease: springPlayful,
            force3D: true,
            pointerEvents: 'auto'
          }
        )
      } else {
        gsap.to(confirmRef.current, {
          opacity: 0,
          scale: 0.96,
          duration: dur(0.14),
          ease: EASE.in,
          pointerEvents: 'none'
        })
        gsap.fromTo(
          statusRef.current,
          { opacity: 0, scale: 0.96 },
          {
            opacity: 1,
            scale: 1,
            duration: dur(0.36),
            delay: dur(0.03),
            ease: springSoft,
            force3D: true
          }
        )
      }
    },
    { dependencies: [confirming] }
  )

  useGSAP(
    () => {
      if (!state?.text) return
      gsap.fromTo(
        textRef.current,
        { opacity: 0, y: 5 },
        { opacity: 1, y: 0, duration: dur(0.28), ease: EASE.out }
      )
    },
    { dependencies: [state?.text] }
  )

  if (!state) {
    return <div className="pill-root" />
  }

  const openMain = (): void => {
    if (confirming) return
    void window.qxai.pill.showMain()
  }

  const collapse = (): void => {
    setConfirming(false)
    gsap.to(pillRef.current, { scale: 0.98, duration: dur(0.12), yoyo: true, repeat: 1 })
    void window.qxai.pill.collapse()
  }

  return (
    <div className="pill-root">
      <div
        className={`pill ${state.awaitingApproval ? 'attention' : ''} ${
          state.running ? 'running' : ''
        } ${confirming ? 'confirming' : ''}`}
        ref={pillRef}
      >
        <div
          className="pill-status"
          ref={statusRef}
          role="button"
          tabIndex={-1}
          title="展开对话"
          onClick={openMain}
        >
          <span className={`pill-orb ${state.running ? 'alive' : ''}`} aria-hidden>
            <img className="pill-portrait" src={secretaryAvatar} alt="" />
            <span />
          </span>
          <span className="pill-text" ref={textRef}>
            {state.text || (state.running ? '正在处理…' : '任务已结束')}
          </span>
          {state.running ? (
            <span className="pill-bars" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          ) : null}
          {state.maxSteps > 0 && state.running ? (
            <span className="pill-step">
              {Math.max(state.step, 1)}/{state.maxSteps}
            </span>
          ) : null}
          <button
            type="button"
            className="pill-close"
            title="结束任务"
            onClick={(event) => {
              event.stopPropagation()
              setConfirming(true)
              void window.qxai.pill.expandConfirm()
            }}
          >
            <CloseIcon width={13} height={13} />
          </button>
        </div>

        <div className="pill-confirm-content" ref={confirmRef}>
          <div className="pill-confirm-copy">
            <span className="pill-confirm-title">结束当前任务？</span>
            <span className="pill-confirm-sub">已产生的内容会保留</span>
          </div>
          <div className="pill-confirm-actions">
            <button
              type="button"
              className="pill-btn danger"
              onClick={() => void window.qxai.pill.endTask()}
            >
              <StopIcon width={13} height={13} />
              结束
            </button>
            <button type="button" className="pill-btn" onClick={collapse}>
              继续
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
