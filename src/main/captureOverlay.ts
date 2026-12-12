import { BrowserWindow, desktopCapturer, screen } from 'electron'
import { join } from 'node:path'
import type { CaptureInitPayload, CaptureRect, CaptureSelectedPayload } from '@shared/types'

interface CaptureOverlayOptions {
  preloadPath: string
  rendererUrl?: string
  onSelected: (payload: CaptureSelectedPayload) => void
}

const MAX_SELECTIONS = 8
const MAX_EDGE = 1600

/**
 * Full-screen frozen-screenshot overlay for Alt+W. The user drags one or more
 * rectangles; each is cropped from the native screenshot and handed to the
 * main window as an attachment.
 */
export class CaptureOverlay {
  private win: BrowserWindow | null = null
  private image: Electron.NativeImage | null = null
  private scale = 1
  private cssWidth = 0
  private cssHeight = 0
  private initPayload: CaptureInitPayload | null = null

  constructor(private readonly options: CaptureOverlayOptions) {}

  isOpen(): boolean {
    return this.win !== null
  }

  async open(): Promise<boolean> {
    if (this.win) return false
    try {
      const point = screen.getCursorScreenPoint()
      const display = screen.getDisplayNearestPoint(point)
      const scaleFactor = display.scaleFactor || 1
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.round(display.size.width * scaleFactor),
          height: Math.round(display.size.height * scaleFactor)
        },
        fetchWindowIcons: false
      })
      const source =
        sources.find((item) => item.display_id === String(display.id)) ?? sources[0]
      if (!source || source.thumbnail.isEmpty()) return false

      this.image = source.thumbnail
      this.cssWidth = display.size.width
      this.cssHeight = display.size.height
      this.scale = this.image.getSize().width / Math.max(1, this.cssWidth)

      const win = new BrowserWindow({
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
        show: false,
        frame: false,
        transparent: false,
        backgroundColor: '#111111',
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        hasShadow: false,
        title: 'QxAI 截屏',
        webPreferences: {
          preload: this.options.preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          additionalArguments: ['--qxai-window=capture']
        }
      })
      this.win = win
      win.setAlwaysOnTop(true, 'screen-saver')
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
      win.on('closed', () => {
        if (this.win === win) {
          this.win = null
          this.image = null
          this.initPayload = null
        }
      })

      this.initPayload = {
        // JPEG keeps the IPC payload small; crops are still taken from the PNG image.
        image: `data:image/jpeg;base64,${this.image.toJPEG(92).toString('base64')}`,
        width: this.cssWidth,
        height: this.cssHeight
      }

      if (this.options.rendererUrl) {
        void win.loadURL(`${this.options.rendererUrl}?window=capture`)
      } else {
        void win.loadFile(join(__dirname, '../renderer/index.html'), {
          query: { window: 'capture' }
        })
      }

      win.webContents.once('did-finish-load', () => {
        if (this.win !== win || win.isDestroyed() || !this.image) return
        // The overlay is shown only once the frozen screenshot is being sent,
        // so there is no visible desktop flash before the image appears.
        win.show()
        win.focus()
        if (this.initPayload) win.webContents.send('capture:init', this.initPayload)
      })
      return true
    } catch (error) {
      console.error('[capture] failed to open overlay', error)
      this.close()
      return false
    }
  }

  /** Allows the renderer to fetch the screenshot in case it missed the event. */
  getInit(): CaptureInitPayload | null {
    return this.initPayload
  }

  confirm(rects: CaptureRect[], annotate = false): void {
    const image = this.image
    if (!image) {
      this.close()
      return
    }
    const images = rects
      .slice(0, MAX_SELECTIONS)
      .map((rect) => this.crop(image, rect))
      .filter((item): item is { mimeType: string; data: string } => item !== null)
    this.close()
    if (images.length > 0) this.options.onSelected({ images, annotate })
  }

  cancel(): void {
    this.close()
  }

  private crop(
    image: Electron.NativeImage,
    rect: CaptureRect
  ): { mimeType: string; data: string } | null {
    const x = Math.max(0, Math.round(rect.x * this.scale))
    const y = Math.max(0, Math.round(rect.y * this.scale))
    const maxX = image.getSize().width
    const maxY = image.getSize().height
    const width = Math.min(maxX - x, Math.round(rect.width * this.scale))
    const height = Math.min(maxY - y, Math.round(rect.height * this.scale))
    if (width < 4 || height < 4) return null
    let cropped = image.crop({ x, y, width, height })
    const size = cropped.getSize()
    const largest = Math.max(size.width, size.height)
    if (largest > MAX_EDGE) {
      const ratio = MAX_EDGE / largest
      cropped = cropped.resize({
        width: Math.max(1, Math.round(size.width * ratio)),
        height: Math.max(1, Math.round(size.height * ratio)),
        quality: 'best'
      })
    }
    return { mimeType: 'image/jpeg', data: cropped.toJPEG(90).toString('base64') }
  }

  private close(): void {
    const win = this.win
    this.win = null
    this.image = null
    this.initPayload = null
    if (win && !win.isDestroyed()) win.destroy()
  }
}
