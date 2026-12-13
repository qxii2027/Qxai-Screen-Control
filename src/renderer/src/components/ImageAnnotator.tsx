import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ToolImage } from '@shared/types'
import { useI18n } from '../i18n'

type AnnotatorTool = 'pen' | 'arrow' | 'rect' | 'text'

interface Point {
  x: number
  y: number
}

type Annotation =
  | { kind: 'pen'; color: string; width: number; points: Point[] }
  | { kind: 'arrow'; color: string; width: number; from: Point; to: Point }
  | { kind: 'rect'; color: string; width: number; from: Point; to: Point }
  | { kind: 'text'; color: string; size: number; at: Point; text: string }

interface TextDraft {
  at: Point
  screenX: number
  screenY: number
  value: string
}

const COLORS = ['#ff5c5c', '#ffb547', '#4da3ff', '#43d17a', '#ffffff']
const MAX_EDGE = 2000

const TOOL_LABELS: Record<AnnotatorTool, string> = {
  pen: '画笔',
  arrow: '箭头',
  rect: '矩形',
  text: '文字'
}

function PenIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4.5 19.5 8 18.7l10.2-10.2a2 2 0 0 0-2.8-2.8L5.3 15.9l-.8 3.6Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="m13.8 7.3 2.9 2.9" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

function ArrowIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4.5 19.5 19.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M13.5 4.5h6v6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function RectIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="4" y="5" width="16" height="14" rx="2.2" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}

function TextIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 5h14M12 5v14M9 19h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function UndoIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M8.5 8H14a5 5 0 0 1 0 10h-4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path d="m11 4.5-3.5 3.5L11 11.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function TrashIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 7h14M9.5 7V5h5v2M7 7l.8 12h8.4L17 7" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  )
}

function drawAnnotation(ctx: CanvasRenderingContext2D, item: Annotation): void {
  ctx.save()
  ctx.strokeStyle = item.color
  ctx.fillStyle = item.color
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (item.kind === 'pen') {
    if (item.points.length < 2) {
      ctx.restore()
      return
    }
    ctx.lineWidth = item.width
    ctx.beginPath()
    ctx.moveTo(item.points[0].x, item.points[0].y)
    for (let index = 1; index < item.points.length; index += 1) {
      ctx.lineTo(item.points[index].x, item.points[index].y)
    }
    ctx.stroke()
  } else if (item.kind === 'arrow') {
    ctx.lineWidth = item.width
    const angle = Math.atan2(item.to.y - item.from.y, item.to.x - item.from.x)
    ctx.beginPath()
    ctx.moveTo(item.from.x, item.from.y)
    ctx.lineTo(item.to.x, item.to.y)
    ctx.stroke()
    const head = Math.max(item.width * 4, 12)
    ctx.beginPath()
    ctx.moveTo(item.to.x, item.to.y)
    ctx.lineTo(
      item.to.x - head * Math.cos(angle - Math.PI / 7),
      item.to.y - head * Math.sin(angle - Math.PI / 7)
    )
    ctx.moveTo(item.to.x, item.to.y)
    ctx.lineTo(
      item.to.x - head * Math.cos(angle + Math.PI / 7),
      item.to.y - head * Math.sin(angle + Math.PI / 7)
    )
    ctx.stroke()
  } else if (item.kind === 'rect') {
    ctx.lineWidth = item.width
    ctx.beginPath()
    ctx.rect(item.from.x, item.from.y, item.to.x - item.from.x, item.to.y - item.from.y)
    ctx.stroke()
  } else {
    const weight = Math.max(2, Math.round(item.size * 0.13))
    ctx.font = `700 ${item.size}px system-ui, "Microsoft YaHei", sans-serif`
    ctx.textBaseline = 'top'
    ctx.lineWidth = weight * 2
    ctx.strokeStyle = 'rgba(12, 14, 18, 0.62)'
    ctx.strokeText(item.text, item.at.x, item.at.y)
    ctx.fillStyle = item.color
    ctx.fillText(item.text, item.at.x, item.at.y)
  }
  ctx.restore()
}

interface ImageAnnotatorProps {
  image: ToolImage
  onCancel: () => void
  onApply: (image: ToolImage) => void
}

/** Modal canvas editor for screenshots and pasted images. */
export function ImageAnnotator({
  image,
  onCancel,
  onApply
}: ImageAnnotatorProps): React.JSX.Element {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textInputRef = useRef<HTMLInputElement | null>(null)
  const draftRef = useRef<Annotation | null>(null)
  const textDraftRef = useRef<TextDraft | null>(null)
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const [tool, setTool] = useState<AnnotatorTool>('pen')
  const [color, setColor] = useState(COLORS[0])
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [draft, setDraft] = useState<Annotation | null>(null)
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null)
  const [pointerActive, setPointerActive] = useState(false)

  useEffect(() => {
    let cancelled = false
    const next = new Image()
    next.onload = () => {
      if (cancelled) return
      setSource(next)
    }
    next.src = `data:${image.mimeType};base64,${image.data}`
    return () => {
      cancelled = true
    }
  }, [image])

  const setDraftItem = useCallback((next: Annotation | null) => {
    draftRef.current = next
    setDraft(next)
  }, [])

  const updateTextDraft = useCallback((next: TextDraft | null) => {
    textDraftRef.current = next
    setTextDraft(next)
  }, [])

  // Size the canvas after the source image is decoded.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !source) return
    const naturalWidth = source.naturalWidth || 1
    const naturalHeight = source.naturalHeight || 1
    const scale = Math.min(1, MAX_EDGE / Math.max(naturalWidth, naturalHeight))
    canvas.width = Math.max(1, Math.round(naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(naturalHeight * scale))
  }, [source])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !source) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    for (const item of annotations) drawAnnotation(ctx, item)
    if (draft) drawAnnotation(ctx, draft)
  }, [annotations, draft, source])

  useEffect(() => {
    redraw()
  }, [redraw])

  useEffect(() => {
    if (!textDraft) return
    const input = textInputRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [textDraft])

  const strokeWidth = useCallback((): number => {
    const canvas = canvasRef.current
    if (!canvas) return 4
    return Math.max(3, Math.round(Math.min(canvas.width, canvas.height) / 200))
  }, [])

  const pointFromEvent = (
    event: React.PointerEvent<HTMLCanvasElement>
  ): Point => {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height
    }
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return
    const point = pointFromEvent(event)
    if (tool === 'text') {
      event.preventDefault()
      if (textDraftRef.current) commitText()
      updateTextDraft({
        at: point,
        screenX: Math.min(event.clientX, window.innerWidth - 240),
        screenY: Math.min(event.clientY, window.innerHeight - 60),
        value: ''
      })
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setPointerActive(true)
    if (tool === 'pen') {
      setDraftItem({ kind: 'pen', color, width: strokeWidth(), points: [point] })
    } else {
      setDraftItem({ kind: tool, color, width: strokeWidth(), from: point, to: point })
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    const current = draftRef.current
    if (!current) return
    const point = pointFromEvent(event)
    if (current.kind === 'pen') {
      const last = current.points[current.points.length - 1]
      if (Math.abs(last.x - point.x) + Math.abs(last.y - point.y) < 1.5) return
      setDraftItem({ ...current, points: [...current.points, point] })
    } else if (current.kind === 'arrow' || current.kind === 'rect') {
      setDraftItem({ ...current, to: point })
    }
  }

  const finishDraft = (): void => {
    const current = draftRef.current
    setDraftItem(null)
    setPointerActive(false)
    if (!current) return
    if (current.kind === 'pen') {
      if (current.points.length >= 2) setAnnotations((previous) => [...previous, current])
      return
    }
    if (current.kind === 'arrow') {
      if (Math.hypot(current.to.x - current.from.x, current.to.y - current.from.y) > 6) {
        setAnnotations((previous) => [...previous, current])
      }
      return
    }
    if (current.kind === 'rect') {
      if (
        Math.abs(current.to.x - current.from.x) > 6 &&
        Math.abs(current.to.y - current.from.y) > 6
      ) {
        setAnnotations((previous) => [...previous, current])
      }
    }
  }

  const commitText = useCallback((): void => {
    const pending = textDraftRef.current
    if (!pending) return
    updateTextDraft(null)
    const value = pending.value.trim()
    if (!value) return
    const canvas = canvasRef.current
    const size = canvas
      ? Math.max(18, Math.round(Math.min(canvas.width, canvas.height) * 0.03))
      : 24
    setAnnotations((previous) => [
      ...previous,
      { kind: 'text', color, size, at: pending.at, text: value }
    ])
  }, [color, updateTextDraft])

  const undo = useCallback((): void => {
    setAnnotations((previous) => previous.slice(0, -1))
  }, [])

  const apply = useCallback((): void => {
    const canvas = canvasRef.current
    if (!canvas) {
      onCancel()
      return
    }
    if (annotations.length === 0) {
      onCancel()
      return
    }
    let dataUrl = canvas.toDataURL('image/png')
    let mimeType = 'image/png'
    if (dataUrl.length > 8_000_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.92)
      mimeType = 'image/jpeg'
    }
    onApply({ mimeType, data: dataUrl.slice(dataUrl.indexOf(',') + 1) })
  }, [annotations.length, onApply, onCancel])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target && target.tagName === 'INPUT') return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onCancel, undo])

  const tools: { id: AnnotatorTool; icon: React.JSX.Element }[] = [
    { id: 'pen', icon: <PenIcon /> },
    { id: 'arrow', icon: <ArrowIcon /> },
    { id: 'rect', icon: <RectIcon /> },
    { id: 'text', icon: <TextIcon /> }
  ]

  return createPortal(
    <div className="annotator-backdrop">
      <div
        className="annotator-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('批注图片')}
      >
        <div className="annotator-head">
          <span className="annotator-title">{t('批注图片')}</span>
          <div className="annotator-tools" role="group" aria-label={t('批注工具')}>
            {tools.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`annotator-tool ${tool === item.id ? 'active' : ''}`}
                title={t(TOOL_LABELS[item.id])}
                aria-label={t(TOOL_LABELS[item.id])}
                aria-pressed={tool === item.id}
                onClick={() => {
                  if (textDraftRef.current) commitText()
                  setTool(item.id)
                }}
              >
                {item.icon}
              </button>
            ))}
          </div>
          <div className="annotator-colors" role="group" aria-label={t('颜色')}>
            {COLORS.map((value) => (
              <button
                key={value}
                type="button"
                className={`annotator-color ${color === value ? 'active' : ''}`}
                style={{ background: value }}
                title={t('颜色 {value}', { value })}
                aria-label={t('颜色 {value}', { value })}
                aria-pressed={color === value}
                onClick={() => setColor(value)}
              />
            ))}
          </div>
          <div className="annotator-actions">
            <button
              type="button"
              className="annotator-tool"
              title={t('撤销 (Ctrl+Z)')}
              aria-label={t('撤销')}
              disabled={annotations.length === 0}
              onClick={undo}
            >
              <UndoIcon />
            </button>
            <button
              type="button"
              className="annotator-tool"
              title={t('清空批注')}
              aria-label={t('清空批注')}
              disabled={annotations.length === 0}
              onClick={() => setAnnotations([])}
            >
              <TrashIcon />
            </button>
          </div>
        </div>

        <div className="annotator-stage">
          <canvas
            ref={canvasRef}
            className={`annotator-canvas ${pointerActive ? 'is-drawing' : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDraft}
            onPointerCancel={finishDraft}
            onMouseDown={(event) => {
              // Keep focus in the floating text input while placing text.
              if (tool === 'text') event.preventDefault()
            }}
          />
        </div>

        <div className="annotator-foot">
          <span className="annotator-hint">
            {tool === 'text'
              ? t('点击图片放置文字，Enter 确认')
              : t('在图片上拖动绘制 · Ctrl+Z 撤销 · Esc 取消')}
          </span>
          <button type="button" className="btn btn-ghost tiny" onClick={onCancel}>
            {t('取消')}
          </button>
          <button
            type="button"
            className="btn btn-primary tiny"
            disabled={annotations.length === 0}
            onClick={apply}
          >
            {t('应用批注')}
          </button>
        </div>
      </div>
      {textDraft ? (
        <input
          ref={textInputRef}
          className="annotator-text-input"
          style={{ left: textDraft.screenX, top: textDraft.screenY }}
          value={textDraft.value}
          placeholder={t('输入文字，Enter 确认')}
          onChange={(event) => {
            const current = textDraftRef.current
            if (!current) return
            updateTextDraft({ ...current, value: event.target.value })
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitText()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              updateTextDraft(null)
            }
          }}
        />
      ) : null}
    </div>,
    document.body
  )
}
