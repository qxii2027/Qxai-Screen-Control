import { useCallback, useEffect, useRef, useState } from 'react'
import type { ThinkingLevel } from '@shared/types'
import { useI18n } from '../i18n'

const LEVELS: ThinkingLevel[] = ['low', 'medium', 'high']
const LABELS: Record<ThinkingLevel, string> = { low: '低', medium: '中', high: '高' }
const HINTS: Record<ThinkingLevel, string> = {
  low: '更快，适合简单问题',
  medium: '平衡速度与推理',
  high: '更充分，适合复杂任务'
}

interface ThinkingSliderProps {
  value: ThinkingLevel
  /** Fires continuously while dragging. */
  onChange: (level: ThinkingLevel) => void
  /** Fires once the interaction ends, so the config is written only once. */
  onCommit: (level: ThinkingLevel) => void
}

/**
 * Compact three-stop reasoning control. The whole pill is a slider: drag the
 * thumb across the stops, click a stop, or use the arrow keys. The thumb glides
 * between segments when not dragging and follows the pointer while dragging.
 */
export function ThinkingSlider({
  value,
  onChange,
  onCommit
}: ThinkingSliderProps): React.JSX.Element {
  const { t } = useI18n()
  const trackRef = useRef<HTMLDivElement | null>(null)
  const pendingRef = useRef<ThinkingLevel>(value)
  const draggingRef = useRef(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    pendingRef.current = value
  }, [value])

  const index = Math.max(0, LEVELS.indexOf(value))

  const levelFromClientX = useCallback((clientX: number): ThinkingLevel => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return pendingRef.current
    const position = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return LEVELS[Math.round(position * (LEVELS.length - 1))]
  }, [])

  const updateFromClientX = useCallback(
    (clientX: number): void => {
      const next = levelFromClientX(clientX)
      if (next === pendingRef.current) return
      pendingRef.current = next
      onChange(next)
    },
    [levelFromClientX, onChange]
  )

  const finish = useCallback((): void => {
    if (!draggingRef.current) return
    draggingRef.current = false
    setDragging(false)
    onCommit(pendingRef.current)
  }, [onCommit])

  const select = useCallback(
    (level: ThinkingLevel): void => {
      pendingRef.current = level
      onChange(level)
      onCommit(level)
    },
    [onChange, onCommit]
  )

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    draggingRef.current = true
    setDragging(true)
    updateFromClientX(event.clientX)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return
    updateFromClientX(event.clientX)
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return
    updateFromClientX(event.clientX)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // The pointer may already have been released.
    }
    finish()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    let next: ThinkingLevel | null = null
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      next = LEVELS[Math.max(0, index - 1)]
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      next = LEVELS[Math.min(LEVELS.length - 1, index + 1)]
    } else if (event.key === 'Home') {
      next = LEVELS[0]
    } else if (event.key === 'End') {
      next = LEVELS[LEVELS.length - 1]
    }
    if (!next) return
    event.preventDefault()
    select(next)
  }

  return (
    <span className="composer-thinking" title={t('思考等级：{level}（{hint}）', { level: t(LABELS[value]), hint: t(HINTS[value]) })}>
      <span className="thinking-name">{t('思考')}</span>
      <span
        ref={trackRef}
        className={`thinking-slider thinking-${value} ${dragging ? 'is-dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={t('思考等级')}
        aria-valuemin={0}
        aria-valuemax={LEVELS.length - 1}
        aria-valuenow={index}
        aria-valuetext={t(LABELS[value])}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={finish}
        onKeyDown={handleKeyDown}
      >
        <span className="thinking-thumb" aria-hidden />
        {LEVELS.map((level) => (
          <span
            key={level}
            className={`thinking-option ${level === value ? 'active' : ''}`}
            aria-hidden
          >
            {t(LABELS[level])}
          </span>
        ))}
      </span>
    </span>
  )
}
