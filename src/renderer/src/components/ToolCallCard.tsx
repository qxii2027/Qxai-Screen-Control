import { memo, useEffect, useRef, useState } from 'react'
import type { ToolCallRecord } from '@shared/types'
import { formatDuration, formatToolArgs, statusLabel } from '@shared/format'
import { ChevronDownIcon } from './icons'
import { EASE, dur, gsap, springSnappy, useGSAP } from '../lib/motion'
import { useI18n } from '../i18n'

export const ToolCallCard = memo(function ToolCallCard({
  record
}: {
  record: ToolCallRecord
}): React.JSX.Element {
  const { t } = useI18n()
  const [open, setOpen] = useState(
    record.status === 'running' || record.status === 'pending' || record.status === 'error'
  )
  const cardRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const dotRef = useRef<HTMLSpanElement>(null)
  const firstRender = useRef(true)

  useEffect(() => {
    if (record.status === 'error' || record.status === 'denied') setOpen(true)
  }, [record.status])

  useGSAP(
    () => {
      gsap.fromTo(
        cardRef.current,
        { opacity: 0, y: 8 },
        {
          opacity: 1,
          y: 0,
          duration: dur(0.42),
          ease: springSnappy,
          force3D: true
        }
      )
    },
    { scope: cardRef }
  )

  useGSAP(
    () => {
      const body = bodyRef.current
      if (!body) return
      if (firstRender.current) {
        firstRender.current = false
        gsap.set(body, {
          height: open ? 'auto' : 0,
          opacity: open ? 1 : 0,
          display: open ? 'block' : 'none',
          overflow: 'hidden'
        })
        return
      }
      gsap.killTweensOf(body)
      if (open) {
        gsap.set(body, { display: 'block', overflow: 'hidden' })
        gsap.fromTo(
          body,
          { height: 0, opacity: 0 },
          { height: 'auto', opacity: 1, duration: dur(0.34), ease: EASE.out }
        )
      } else {
        gsap.to(body, {
          height: 0,
          opacity: 0,
          duration: dur(0.2),
          ease: EASE.in,
          onComplete: () => gsap.set(body, { display: 'none' })
        })
      }
    },
    { dependencies: [open] }
  )

  useGSAP(
    () => {
      gsap.fromTo(
        dotRef.current,
        { scale: 1.9, opacity: 0.35 },
        {
          scale: 1,
          opacity: 1,
          duration: dur(0.5),
          ease: springSnappy,
          force3D: true
        }
      )
    },
    { dependencies: [record.status], scope: dotRef }
  )

  return (
    <div className={`tool-card tool-${record.status}`} ref={cardRef}>
      <button type="button" className="tool-head" onClick={() => setOpen((value) => !value)}>
        <span className="tool-state-dot" ref={dotRef} />
        <span className="tool-name">{record.displayName}</span>
        <span className="tool-meta">
          {t(statusLabel(record.status))}
          {record.durationMs !== undefined ? ` · ${formatDuration(record.durationMs)}` : ''}
        </span>
        <ChevronDownIcon className={`tool-chevron ${open ? 'open' : ''}`} />
      </button>
      <div className="tool-body" ref={bodyRef}>
        <div className="tool-body-inner">
          <div className="tool-label">{t('参数')}</div>
          <pre className="tool-pre">{formatToolArgs(record.args)}</pre>
          {record.result ? (
            <>
              <div className="tool-label">{t('结果')}</div>
              <pre className="tool-pre tool-result">{record.result}</pre>
            </>
          ) : null}
          {record.error ? (
            <>
              <div className="tool-label error">{t('错误')}</div>
              <pre className="tool-pre tool-error">{record.error}</pre>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
})
