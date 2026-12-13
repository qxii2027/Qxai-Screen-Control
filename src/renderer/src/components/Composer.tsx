import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ChatMode,
  FileAttachment,
  ThinkingLevel,
  ToolImage
} from '@shared/types'
import { SendIcon, StopIcon } from './icons'
import { ThinkingSlider } from './ThinkingSlider'
import { ImageAnnotator } from './ImageAnnotator'
import { ContextMenu } from './ContextMenu'
import { useI18n } from '../i18n'
import { dur, gsap } from '../lib/motion'
import { filesToToolImages, toolImageDataUrl } from '../lib/images'

interface ComposerProps {
  running: boolean
  focusNonce: number
  chatMode: ChatMode
  thinkingLevel: ThinkingLevel
  quote?: { role: 'user' | 'assistant'; text: string; id: number } | null
  onSend: (text: string, images?: ToolImage[], files?: FileAttachment[]) => void
  onStop: () => void
}

const MAX_IMAGES = 8
const MAX_FILES = 20

function AttachIcon(): React.JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="4" width="18" height="16" rx="3.5" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="8.6" cy="9.4" r="1.7" fill="currentColor" />
      <path
        d="M4.6 17.2 9 12.8a2 2 0 0 1 2.7-.1l1.3 1.1a2 2 0 0 0 2.6 0l3.8-2.9"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  )
}

function PencilIcon(): React.JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4.5 19.5 8 18.7l10.2-10.2a2 2 0 0 0-2.8-2.8L5.3 15.9l-.8 3.6Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="m13.8 7.3 2.9 2.9" stroke="currentColor" strokeWidth="1.9" />
    </svg>
  )
}

function FileGlyph({ directory }: { directory: boolean }): React.JSX.Element {
  return directory ? (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M6 3.5h8l4 4v13H6v-17Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M14 3.5v4h4" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

export function Composer({
  running,
  focusNonce,
  chatMode,
  thinkingLevel,
  quote,
  onSend,
  onStop
}: ComposerProps): React.JSX.Element {
  const { t } = useI18n()
  const [value, setValue] = useState('')
  const [images, setImages] = useState<ToolImage[]>([])
  const [files, setFiles] = useState<FileAttachment[]>([])
  const [mode, setMode] = useState<ChatMode>(chatMode)
  const [thinking, setThinking] = useState<ThinkingLevel>(thinkingLevel)
  const [notice, setNotice] = useState('')
  const [editingImage, setEditingImage] = useState<{
    index: number
    image: ToolImage
  } | null>(null)
  const [imageMenu, setImageMenu] = useState<{
    x: number
    y: number
    index: number
  } | null>(null)
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const sendButtonRef = useRef<HTMLButtonElement | null>(null)
  const draftLoaded = useRef(false)
  const noticeTimer = useRef<number | null>(null)
  const lastQuoteId = useRef<number | null>(null)
  const pendingAnnotateImage = useRef<ToolImage | null>(null)
  const valueRef = useRef('')
  const imagesRef = useRef<ToolImage[]>([])
  const filesRef = useRef<FileAttachment[]>([])

  useEffect(() => setMode(chatMode), [chatMode])
  useEffect(() => setThinking(thinkingLevel), [thinkingLevel])

  const showNotice = useCallback((text: string) => {
    setNotice(text)
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 3200)
  }, [])

  const addImages = useCallback(
    (incoming: ToolImage[]) => {
      if (incoming.length === 0) return
      setImages((previous) => {
        const room = Math.max(0, MAX_IMAGES - previous.length)
        if (incoming.length > room) showNotice(t('最多添加 {n} 张图片', { n: MAX_IMAGES }))
        return [...previous, ...incoming.slice(0, room)]
      })
    },
    [showNotice]
  )

  const addImagesFromFiles = useCallback(
    async (list: FileList | File[]) => {
      const converted = await filesToToolImages(list)
      if (converted.length === 0) showNotice(t('没有读取到可用的图片'))
      else addImages(converted)
    },
    [addImages, showNotice]
  )

  const addPathAttachments = useCallback(
    (incoming: FileAttachment[]) => {
      if (incoming.length === 0) return
      setFiles((previous) => {
        const seen = new Set(previous.map((file) => file.path.toLowerCase()))
        const merged = [...previous]
        for (const file of incoming) {
          if (seen.has(file.path.toLowerCase())) continue
          seen.add(file.path.toLowerCase())
          merged.push(file)
          if (merged.length >= MAX_FILES) break
        }
        if (merged.length > MAX_FILES) showNotice(t('最多附加 {n} 个文件/文件夹', { n: MAX_FILES }))
        return merged.slice(0, MAX_FILES)
      })
    },
    [showNotice]
  )

  const resize = (): void => {
    const element = ref.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`
  }

  useEffect(() => {
    ref.current?.focus()
    resize()
  }, [focusNonce])

  useEffect(() => {
    if (!quote || lastQuoteId.current === quote.id) return
    lastQuoteId.current = quote.id
    const trimmed = quote.text.trim()
    if (!trimmed) return
    const clipped = trimmed.length > 2000 ? `${trimmed.slice(0, 2000)}…` : trimmed
    const label = quote.role === 'user' ? t('你') : 'AI'
    const block = `> ${label}：${clipped.split('\n').join('\n> ')}\n\n`
    setValue((previous) => {
      const base = previous.replace(/\s+$/, '')
      return base ? `${base}\n\n${block}` : block
    })
    requestAnimationFrame(() => {
      const element = ref.current
      if (!element) return
      element.focus()
      const end = element.value.length
      element.setSelectionRange(end, end)
      resize()
    })
  }, [quote])

  useEffect(() => {
    const target = pendingAnnotateImage.current
    if (!target) return
    const index = images.indexOf(target)
    if (index < 0) return
    pendingAnnotateImage.current = null
    setEditingImage({ index, image: target })
  }, [images])

  useEffect(() => {
    let cancelled = false
    void window.qxai.draft
      .get()
      .then((draft) => {
        if (cancelled) return
        setValue(draft.text)
        setImages(draft.images)
        setFiles(draft.files)
        draftLoaded.current = true
        requestAnimationFrame(resize)
        return window.qxai.capture.takePending()
      })
      .then((payload) => {
        if (!cancelled && payload?.images?.length) {
          if (payload.annotate) pendingAnnotateImage.current = payload.images[0]
          addImages(payload.images)
          if (!payload.annotate) showNotice(t('截图已添加，点铅笔或右键图片可以批注'))
        }
      })
      .catch(() => {
        draftLoaded.current = true
      })
    return () => {
      cancelled = true
    }
  }, [addImages, showNotice])

  useEffect(() => {
    valueRef.current = value
    imagesRef.current = images
    filesRef.current = files
  }, [value, images, files])

  useEffect(() => {
    return window.qxai.window.onWillHide(() => {
      void window.qxai.draft
        .set({
          text: valueRef.current,
          images: imagesRef.current,
          files: filesRef.current
        })
        .catch(() => undefined)
    })
  }, [])

  useEffect(() => {
    if (!draftLoaded.current) return
    void window.qxai.draft.set({ text: value }).catch(() => undefined)
  }, [value])

  useEffect(() => {
    if (!draftLoaded.current) return
    void window.qxai.draft.set({ images }).catch(() => undefined)
  }, [images])

  useEffect(() => {
    if (!draftLoaded.current) return
    void window.qxai.draft.set({ files }).catch(() => undefined)
  }, [files])

  useEffect(() => {
    return window.qxai.capture.onSelected((payload) => {
      if (!payload.images || payload.images.length === 0) return
      if (payload.annotate) pendingAnnotateImage.current = payload.images[0]
      addImages(payload.images)
      if (!payload.annotate) showNotice(t('截图已添加，点铅笔或右键图片可以批注'))
      ref.current?.focus()
    })
  }, [addImages, showNotice])

  const removeImage = (index: number): void => {
    setImages((previous) => previous.filter((_, itemIndex) => itemIndex !== index))
  }

  const removeFile = (index: number): void => {
    setFiles((previous) => previous.filter((_, itemIndex) => itemIndex !== index))
  }

  const changeMode = (next: ChatMode): void => {
    setMode(next)
    void window.qxai.config.save({ chatMode: next }).catch(() => undefined)
  }

  const changeThinking = (next: ThinkingLevel): void => {
    setThinking(next)
  }

  const commitThinking = (next: ThinkingLevel): void => {
    void window.qxai.config.save({ thinkingLevel: next }).catch(() => undefined)
  }

  const submit = (): void => {
    const text = value.trim()
    if ((!text && images.length === 0 && files.length === 0) || running) return
    gsap.fromTo(
      sendButtonRef.current,
      { scale: 0.82 },
      { scale: 1, duration: dur(0.42), ease: 'back.out(2.2)' }
    )
    onSend(text, images, files)
    setValue('')
    setImages([])
    setFiles([])
    void window.qxai.draft
      .set({ text: '', images: [], files: [] })
      .catch(() => undefined)
    if (ref.current) {
      ref.current.style.height = 'auto'
      ref.current.focus()
    }
    resize()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const files: File[] = []
    for (const item of Array.from(event.clipboardData.items)) {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
      const file = item.getAsFile()
      if (file) files.push(file)
    }
    if (files.length === 0) return
    event.preventDefault()
    void addImagesFromFiles(files)
  }

  const handleDragOver = useCallback((event: DragEvent): void => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    // Cancel a pending blur-hide so Explorer can be used as the drag source.
    window.qxai.window.keepOpen()
  }, [])

  const handleDrop = useCallback(
    (event: DragEvent): void => {
      if (!event.dataTransfer) return
      event.preventDefault()
      window.qxai.window.keepOpen()
      const droppedImages: File[] = []
      const droppedFiles: FileAttachment[] = []
      for (const item of Array.from(event.dataTransfer.items)) {
        if (item.kind !== 'file') continue
        const file = item.getAsFile()
        const entry = (
          item as DataTransferItem & { webkitGetAsEntry?: () => { isDirectory?: boolean } | null }
        ).webkitGetAsEntry?.()
        if (!file) continue
        if (entry?.isDirectory) {
          const path = window.qxai.files.getPath(file)
          if (path) droppedFiles.push({ path, name: file.name, isDirectory: true })
          continue
        }
        if (file.type.startsWith('image/')) {
          droppedImages.push(file)
          continue
        }
        const path = window.qxai.files.getPath(file)
        if (path) droppedFiles.push({ path, name: file.name, isDirectory: false })
      }
      if (droppedImages.length > 0) void addImagesFromFiles(droppedImages)
      if (droppedFiles.length > 0) addPathAttachments(droppedFiles)
      if (droppedImages.length === 0 && droppedFiles.length === 0) {
        showNotice(t('没有读取到可用的文件或图片'))
      }
      ref.current?.focus()
    },
    [addImagesFromFiles, addPathAttachments, showNotice]
  )

  // Accept drops anywhere in the window (header, chat area, composer), not
  // only over the composer box.
  useEffect(() => {
    const onDragOver = (event: DragEvent): void => handleDragOver(event)
    const onDrop = (event: DragEvent): void => handleDrop(event)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [handleDragOver, handleDrop])

  const canSend = Boolean(value.trim()) || images.length > 0 || files.length > 0
  const hasAttachments = images.length > 0 || files.length > 0

  return (
    <div
      className={`composer ${running ? 'is-running' : ''} ${hasAttachments ? 'has-images' : ''}`}
    >
      {hasAttachments ? (
        <div className="composer-attachments">
          {images.map((image, index) => (
            <div
              className="composer-thumb"
              key={`${image.mimeType}-${index}`}
              onContextMenu={(event) => {
                event.preventDefault()
                setImageMenu({ x: event.clientX, y: event.clientY, index })
              }}
            >
              <img src={toolImageDataUrl(image)} alt={t('附件 {n}', { n: index + 1 })} />
              <button
                type="button"
                className="composer-thumb-edit"
                title={t('批注 / 编辑图片')}
                aria-label={t('批注图片')}
                onClick={() => setEditingImage({ index, image })}
              >
                <PencilIcon />
              </button>
              <button
                type="button"
                className="composer-thumb-remove"
                title={t('移除图片')}
                onClick={() => removeImage(index)}
              >
                ×
              </button>
            </div>
          ))}
          {files.map((file, index) => (
            <div
              className={`composer-file ${file.isDirectory ? 'folder' : ''}`}
              key={file.path}
              title={file.path}
            >
              <FileGlyph directory={file.isDirectory} />
              <span className="composer-file-name">{file.name}</span>
              <button
                type="button"
                className="composer-thumb-remove"
                title={t('移除')}
                onClick={() => removeFile(index)}
              >
                ×
              </button>
            </div>
          ))}
          {images.length > 0 ? (
            <span className="composer-attachments-count">
              {images.length}/{MAX_IMAGES}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="composer-box">
        <button
          type="button"
          className="composer-attach"
          title={t('添加图片（也可以直接粘贴图片，或把文件/文件夹拖进来）')}
          onClick={() => fileInputRef.current?.click()}
        >
          <AttachIcon />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) void addImagesFromFiles(event.target.files)
            event.target.value = ''
          }}
        />
        <textarea
          ref={ref}
          className="composer-input"
          rows={1}
          value={value}
          placeholder={
            running
              ? t('任务执行中，可点击右侧停止…')
              : mode === 'say'
                ? t('随便聊聊，或者问点什么…')
                : files.length > 0
                  ? t('说明一下这些文件/文件夹要做什么…（可留空直接发送）')
                  : images.length > 0
                    ? t('补充说明这张图片要做什么…（可留空直接发送）')
                    : t('交代一件事，或直接问点什么')
          }
          onChange={(event) => {
            setValue(event.target.value)
            resize()
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />
        {running ? (
          <button type="button" className="send-button stop" title={t('停止任务')} onClick={onStop}>
            <StopIcon width={16} height={16} />
          </button>
        ) : (
          <button
            ref={sendButtonRef}
            type="button"
            className="send-button"
            title={t('发送 (Enter)')}
            disabled={!canSend}
            onClick={submit}
          >
            <SendIcon width={16} height={16} />
          </button>
        )}
      </div>
      {notice ? <div className="composer-notice">{notice}</div> : null}
      <div className="composer-hint">
        <span className="composer-hint-left">
          <span
            className={`composer-mode mode-${mode}`}
            role="group"
            aria-label={t('对话模式')}
          >
            <span className="composer-mode-thumb" aria-hidden />
            <button
              type="button"
              className={`composer-mode-btn ${mode === 'say' ? 'active' : ''}`}
              title={t('Say：可查看屏幕等只读信息，但不会修改电脑')}
              aria-pressed={mode === 'say'}
              onClick={() => changeMode('say')}
            >
              Say
            </button>
            <button
              type="button"
              className={`composer-mode-btn ${mode === 'do' ? 'active' : ''}`}
              title={t('Do：可以调用工具、操作电脑')}
              aria-pressed={mode === 'do'}
              onClick={() => changeMode('do')}
            >
              Do
            </button>
          </span>
          <ThinkingSlider
            value={thinking}
            onChange={changeThinking}
            onCommit={commitThinking}
          />
          <span className="composer-hint-shortcut">{t('Alt+Q 隐藏 · Alt+W 截屏')}</span>
        </span>
        <span className="composer-permission">
          <i className="permission-dot" aria-hidden />
          {t('敏感操作会先征得你的同意')}
        </span>
      </div>
      {imageMenu ? (
        <ContextMenu
          x={imageMenu.x}
          y={imageMenu.y}
          items={[
            {
              label: t('批注 / 编辑图片'),
              onSelect: () => {
                const image = images[imageMenu.index]
                if (image) setEditingImage({ index: imageMenu.index, image })
              }
            },
            {
              label: t('移除图片'),
              danger: true,
              onSelect: () => removeImage(imageMenu.index)
            }
          ]}
          onClose={() => setImageMenu(null)}
        />
      ) : null}
      {editingImage ? (
        <ImageAnnotator
          key={editingImage.index}
          image={editingImage.image}
          onCancel={() => setEditingImage(null)}
          onApply={(next) => {
            setImages((previous) =>
              previous.map((image, index) => (index === editingImage.index ? next : image))
            )
            setEditingImage(null)
            showNotice(t('批注已应用'))
          }}
        />
      ) : null}
    </div>
  )
}
