import { useCallback, useEffect, useRef, useState } from 'react'
import type { CaptureInitPayload, CaptureRect } from '@shared/types'
import { useI18n } from './i18n'

function normalizeRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
  bounds: { width: number; height: number }
): CaptureRect {
  const x = Math.max(0, Math.min(start.x, end.x))
  const y = Math.max(0, Math.min(start.y, end.y))
  const right = Math.min(bounds.width, Math.max(start.x, end.x))
  const bottom = Math.min(bounds.height, Math.max(start.y, end.y))
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) }
}

/** Alt+W frozen-screenshot overlay with multi-region selection. */
export function CaptureApp(): React.JSX.Element {
  const { t } = useI18n()
  const [init, setInit] = useState<CaptureInitPayload | null>(null)
  const [selections, setSelections] = useState<CaptureRect[]>([])
  const [start, setStart] = useState<{ x: number; y: number } | null>(null)
  const [current, setCurrent] = useState<{ x: number; y: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unsubscribe = window.qxai.capture.onInit(setInit)
    void window.qxai.capture.initData().then((payload) => {
      if (payload) setInit((current) => current ?? payload)
    })
    return unsubscribe
  }, [])

  const bounds = init ? { width: init.width, height: init.height } : { width: 0, height: 0 }

  const finishSelection = useCallback(
    (rect: CaptureRect) => {
      if (rect.width < 6 || rect.height < 6) return
      setSelections((previous) => (previous.length >= 8 ? previous : [...previous, rect]))
    },
    []
  )

  const confirm = useCallback(
    (annotate = false) => {
      if (selections.length === 0) return
      void window.qxai.capture.confirm(selections, annotate)
    },
    [selections]
  )

  const cancel = useCallback(() => {
    void window.qxai.capture.cancel()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        confirm()
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        setSelections((previous) => previous.slice(0, -1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cancel, confirm])

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('.capture-toolbar')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = { x: event.clientX, y: event.clientY }
    setStart(point)
    setCurrent(point)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!start) return
    setCurrent({ x: event.clientX, y: event.clientY })
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!start) return
    const end = { x: event.clientX, y: event.clientY }
    finishSelection(normalizeRect(start, end, bounds))
    setStart(null)
    setCurrent(null)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Pointer capture is best-effort.
    }
  }

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const x = event.clientX
    const y = event.clientY
    setSelections((previous) => {
      for (let index = previous.length - 1; index >= 0; index -= 1) {
        const rect = previous[index]
        if (
          x >= rect.x &&
          x <= rect.x + rect.width &&
          y >= rect.y &&
          y <= rect.y + rect.height
        ) {
          return previous.filter((_, itemIndex) => itemIndex !== index)
        }
      }
      return previous
    })
  }

  const draftRect =
    start && current ? normalizeRect(start, current, bounds) : null
  const holes = draftRect ? [...selections, draftRect] : selections

  return (
    <div
      ref={rootRef}
      className="capture-root"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={handleContextMenu}
    >
      {init ? (
        <img className="capture-image" src={init.image} alt="" draggable={false} />
      ) : null}
      <svg className="capture-mask" width="100%" height="100%" aria-hidden>
        <defs>
          <mask id="capture-holes">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {holes.map((rect, index) => (
              <rect
                key={`hole-${index}`}
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.height}
                fill="black"
                rx={2}
              />
            ))}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(10, 12, 16, 0.46)"
          mask="url(#capture-holes)"
        />
      </svg>
      {selections.map((rect, index) => (
        <div
          key={`selection-${index}`}
          className="capture-selection"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height
          }}
        >
          <span className="capture-selection-index">{index + 1}</span>
        </div>
      ))}
      {draftRect && draftRect.width > 0 && draftRect.height > 0 ? (
        <div
          className="capture-selection drafting"
          style={{
            left: draftRect.x,
            top: draftRect.y,
            width: draftRect.width,
            height: draftRect.height
          }}
        />
      ) : null}
      <div className="capture-toolbar" onPointerDown={(event) => event.stopPropagation()}>
        <span className="capture-toolbar-text">
          {selections.length > 0
            ? t('已选 {n} 处', { n: selections.length })
            : t('拖动框选屏幕区域，可连续选择多处')}
        </span>
        <span className="capture-toolbar-tip">
          {t('右键删除 · Enter 完成 · Esc 取消')}
        </span>
        <button
          type="button"
          className="capture-button ghost"
          disabled={selections.length === 0}
          title={t('添加截图并打开批注')}
          onClick={() => confirm(true)}
        >
          {t('批注')}
        </button>
        <button
          type="button"
          className="capture-button ghost"
          onClick={cancel}
        >
          {t('取消')}
        </button>
        <button
          type="button"
          className="capture-button primary"
          disabled={selections.length === 0}
          onClick={() => confirm(false)}
        >
          {t('完成')}
        </button>
      </div>
    </div>
  )
}
