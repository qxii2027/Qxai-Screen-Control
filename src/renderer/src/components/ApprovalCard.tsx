import { memo, useEffect, useRef, useState } from 'react'
import type { ApprovalDecision, ApprovalRequest } from '@shared/types'
import { formatToolArgs } from '@shared/format'
import { AlertIcon } from './icons'
import { EASE, dur, gsap, springPlayful, useGSAP } from '../lib/motion'
import { useI18n } from '../i18n'

interface ApprovalCardProps {
  request: ApprovalRequest
  onRespond: (id: string, decision: ApprovalDecision) => void
}

export const ApprovalCard = memo(function ApprovalCard({
  request,
  onRespond
}: ApprovalCardProps): React.JSX.Element {
  const { t } = useI18n()
  const [responding, setResponding] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      const timeline = gsap.timeline()
      timeline
        .fromTo(
          ref.current,
          { opacity: 0, y: 16, scale: 0.955 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: dur(0.58),
            ease: springPlayful,
            force3D: true,
            clearProps: 'transform'
          }
        )
        .fromTo(
          '.approval-actions .btn',
          { opacity: 0, y: 7 },
          { opacity: 1, y: 0, duration: dur(0.24), stagger: 0.035, ease: EASE.soft },
          '-=0.3'
        )
    },
    { scope: ref }
  )

  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  const respond = (decision: ApprovalDecision): void => {
    if (responding) return
    setResponding(true)
    gsap.to(ref.current, {
      opacity: 0.6,
      scale: 0.99,
      duration: dur(0.2),
      ease: EASE.in
    })
    onRespond(request.id, decision)
  }

  return (
    <div className="approval-card" ref={ref}>
      <div className="approval-head">
        <span className="approval-icon">
          <AlertIcon width={16} height={16} />
        </span>
        <div className="approval-title">
          <strong>{request.displayName}</strong>
          <span>{t('需要你在电脑上授权这次操作')}</span>
        </div>
        <span className="approval-server">{request.serverName}</span>
      </div>
      <pre className="approval-args">{formatToolArgs(request.args, 800)}</pre>
      <div className="approval-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={responding}
          onClick={() => respond('allow')}
        >
          {t('允许')}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={responding}
          onClick={() => respond('always')}
        >
          {t('本会话全部允许')}
        </button>
        <button
          type="button"
          className="btn btn-danger-ghost"
          disabled={responding}
          onClick={() => respond('deny')}
        >
          {t('拒绝')}
        </button>
      </div>
    </div>
  )
})
