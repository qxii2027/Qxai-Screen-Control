import { useEffect, useState } from 'react'
import type { FlowControlState } from '@shared/types'
import { useI18n } from './i18n'

/**
 * The small bottom-right run bar. It lives in its own non-activating window so
 * it never takes focus from the app the flow is operating.
 */
export function FlowControlApp(): React.JSX.Element {
  const { t } = useI18n()
  const [state, setState] = useState<FlowControlState | null>(null)
  const [stopped, setStopped] = useState(false)

  useEffect(() => {
    setStopped(false)
    return window.qxai.flowControl.onState((next) => {
      setState(next)
      if (!next.running) setStopped(false)
    })
  }, [])

  const running = state?.running === true
  const isolated = state?.isolated === true
  const paused = state?.paused === true
  const progress =
    state && state.totalRounds > 0
      ? t('第 {round}/{rounds} 轮 · 步骤 {step}/{steps}', {
          round: state.round,
          rounds: state.totalRounds,
          step: state.step,
          steps: state.totalSteps
        })
      : ''
  const detail = paused
    ? t('切回工作桌面后继续')
    : progress
      ? progress
      : state?.label && state.label !== '执行中'
        ? t(state.label)
        : t('执行中')

  const interrupt = (): void => {
    if (stopped) return
    setStopped(true)
    void window.qxai.flowControl.interrupt()
  }

  return (
    <div className={`flow-control-root ${isolated ? 'is-isolated' : ''}`}>
      {running ? (
        <div className="flow-control-panel">
          <div className="flow-control-drag">
            <span className={`flow-control-dot ${paused ? 'is-paused' : ''}`} />
            <div className="flow-control-copy">
              <strong>
                {paused
                  ? t('自动化已暂停')
                  : isolated
                    ? t('QxAI 后台执行中')
                    : t('QxAI 正在执行')}
              </strong>
              <span>{stopped ? t('正在中断…') : detail}</span>
            </div>
          </div>
          <div className="flow-control-actions">
            {isolated ? (
              <button
                type="button"
                className="flow-control-btn"
                title={t('在我的新桌面和运行任务的原桌面之间切换')}
                onClick={() => void window.qxai.flowControl.toggleDesktop()}
              >
                {state?.onAutomation ? t('回工作桌面') : t('去任务桌面')}
              </button>
            ) : null}
            <button
              type="button"
              className="flow-control-btn is-danger"
              disabled={stopped}
              onClick={interrupt}
            >
              {t('中断')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
