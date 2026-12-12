import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'

export const MAIN_CARD_WIDTH = 780
export const MAIN_CARD_HEIGHT = 600
export const WINDOW_PADDING = 24
export const MAIN_WINDOW_WIDTH = MAIN_CARD_WIDTH + WINDOW_PADDING * 2
export const MAIN_WINDOW_HEIGHT = MAIN_CARD_HEIGHT + WINDOW_PADDING * 2
const BOTTOM_MARGIN = 8
const HIDE_ANIMATION_MS = 180

export interface WindowManagerOptions {
  preloadPath: string
  rendererUrl?: string
  hideOnBlur: boolean
  iconPath?: string
}

/**
 * Owns the floating main window.
 *
 * A BrowserWindow is bound to the Windows virtual desktop it was created on.
 * To make Alt+Q summon the assistant on the desktop the user is *currently*
 * looking at, every summon creates a fresh window (new top-level windows land
 * on the active virtual desktop) and then destroys the previous one. The old
 * window is destroyed only after the replacement is visible, so the app never
 * runs with zero windows.
 */
export class WindowManager {
  private main: BrowserWindow | null = null
  private pendingReveal: BrowserWindow | null = null
  private hideOnBlur: boolean
  private pinned = false
  private blurTimer: ReturnType<typeof setTimeout> | null = null
  private blurCursor: { x: number; y: number } | null = null
  private blurDeferrals = 0
  private readonly preloadPath: string
  private readonly rendererUrl?: string
  private readonly iconPath?: string
  private readonly visibilityListeners = new Set<(visible: boolean) => void>()
  private quitting = false
  private shownAt = 0
  private hideTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: WindowManagerOptions) {
    this.preloadPath = options.preloadPath
    this.rendererUrl = options.rendererUrl
    this.hideOnBlur = options.hideOnBlur
    this.iconPath = options.iconPath
  }

  /** Native dialogs use this as their parent so blur-to-hide doesn't fire. */
  browserWindow(): BrowserWindow | null {
    return this.main && !this.main.isDestroyed() ? this.main : null
  }

  showMain(): void {
    this.clearHideTimer()

    if (this.main && !this.main.isDestroyed() && this.main.isVisible()) {
      this.positionMain(this.main)
      this.main.focus()
      this.notifyVisibility(true)
      this.main.webContents.send('window:shown')
      return
    }

    if (this.pendingReveal && !this.pendingReveal.isDestroyed()) {
      // A replacement window is already loading; let it reveal.
      return
    }

    const previous = this.main && !this.main.isDestroyed() ? this.main : null
    const win = this.createWindow()
    this.main = win
    this.pendingReveal = win

    let revealed = false
    const reveal = (): void => {
      if (revealed || this.main !== win || win.isDestroyed()) return
      revealed = true
      this.pendingReveal = null
      this.positionMain(win)
      this.shownAt = Date.now()
      win.show()
      win.focus()
      this.notifyVisibility(true)
      win.webContents.send('window:shown')

      if (previous && previous !== win && !previous.isDestroyed()) {
        previous.removeAllListeners('close')
        previous.destroy()
      }
    }

    if (win.webContents.isLoadingMainFrame()) {
      win.once('ready-to-show', reveal)
      win.webContents.once('did-finish-load', () => setTimeout(reveal, 0))
    } else {
      reveal()
    }
  }

  hideMain(animated = true): void {
    if (!this.main || this.main.isDestroyed() || !this.main.isVisible()) return
    if (animated) {
      if (this.hideTimer) return
      this.main.webContents.send('window:will-hide')
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null
        this.finishHide()
      }, HIDE_ANIMATION_MS)
      return
    }
    this.clearHideTimer()
    this.finishHide()
  }

  toggleMain(): void {
    if (this.hideTimer) {
      this.showMain()
      return
    }
    if (this.isMainVisible()) this.hideMain(true)
    else this.showMain()
  }

  isMainVisible(): boolean {
    return this.main?.isVisible() ?? false
  }

  setHideOnBlur(value: boolean): void {
    this.hideOnBlur = value
  }

  setPinned(value: boolean): void {
    this.pinned = value
    if (value) this.cancelHide()
  }

  isPinned(): boolean {
    return this.pinned
  }

  /** Cancels a pending blur-hide, e.g. while a file is being dragged in. */
  cancelHide(): void {
    if (!this.blurTimer) return
    clearTimeout(this.blurTimer)
    this.blurTimer = null
  }

  /**
   * Hides the window after a short delay unless a file drag is heading for it.
   *
   * Dragging from Explorer blurs QxAI immediately, so a fixed delay can expire
   * before the drop arrives. While the cursor is over the window or moving
   * toward it, the hide is re-checked instead of executed; a successful drop
   * cancels the timer entirely through cancelHide().
   */
  private scheduleBlurHide(win: BrowserWindow, delay = 1200): void {
    if (this.blurTimer) clearTimeout(this.blurTimer)
    this.blurTimer = setTimeout(() => {
      this.blurTimer = null
      if (this.main !== win || this.pinned) return
      if (win.isFocused()) return
      const point = screen.getCursorScreenPoint()
      const bounds = win.getBounds()
      const distance = distanceToBounds(point, bounds)
      const previous = this.blurCursor
      const previousDistance = previous ? distanceToBounds(previous, bounds) : distance
      this.blurCursor = point
      if (distance <= 24) {
        this.scheduleBlurHide(win, 700)
        return
      }
      if (previous && previousDistance - distance > 16 && this.blurDeferrals < 8) {
        this.blurDeferrals += 1
        this.scheduleBlurHide(win, 600)
        return
      }
      this.hideMain(false)
    }, delay)
  }

  onVisibilityChange(listener: (visible: boolean) => void): () => void {
    this.visibilityListeners.add(listener)
    return () => this.visibilityListeners.delete(listener)
  }

  send(channel: string, payload?: unknown): void {
    if (this.main && !this.main.isDestroyed()) {
      this.main.webContents.send(channel, payload)
    }
  }

  sendWhenReady(channel: string, payload?: unknown): void {
    const win = this.main
    if (!win || win.isDestroyed()) return
    if (win.webContents.isLoadingMainFrame()) {
      win.webContents.once('did-finish-load', () => {
        if (this.main === win && !win.isDestroyed()) {
          win.webContents.send(channel, payload)
        }
      })
    } else {
      win.webContents.send(channel, payload)
    }
  }

  prepareQuit(): void {
    this.quitting = true
    this.clearHideTimer()
  }

  private finishHide(): void {
    if (!this.main || this.main.isDestroyed()) return
    this.main.hide()
    this.notifyVisibility(false)
  }

  private clearHideTimer(): void {
    this.cancelHide()
    if (!this.hideTimer) return
    clearTimeout(this.hideTimer)
    this.hideTimer = null
  }

  private createWindow(): BrowserWindow {
    const win = new BrowserWindow({
      width: MAIN_WINDOW_WIDTH,
      height: MAIN_WINDOW_HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      minimizable: false,
      hasShadow: false,
      thickFrame: false,
      title: process.env['QXAI_WINDOW_TITLE'] || 'QxAI',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false
      }
    })

    this.positionMain(win)
    if (this.iconPath) win.setIcon(this.iconPath)

    win.on('blur', () => {
      if (this.main !== win) return
      if (!this.hideOnBlur || this.pinned) return
      if (Date.now() - this.shownAt < 200) return
      if (win.webContents.isDevToolsOpened()) return
      // Give the user time to drag a file from Explorer onto the window. The
      // renderer cancels this timer on dragenter/dragover; the cursor heuristic
      // in scheduleBlurHide keeps the window around while a drag approaches.
      this.blurCursor = screen.getCursorScreenPoint()
      this.blurDeferrals = 0
      this.scheduleBlurHide(win)
    })

    win.on('close', (event) => {
      if (this.main !== win) return
      if (this.quitting) return
      event.preventDefault()
      this.hideMain(true)
    })

    win.on('closed', () => {
      if (this.pendingReveal === win) this.pendingReveal = null
      if (this.main === win) this.main = null
    })

    if (this.rendererUrl) {
      void win.loadURL(this.rendererUrl)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'))
    }

    if (process.env['QXAI_WINDOW_TITLE']) {
      const customTitle = process.env['QXAI_WINDOW_TITLE']
      win.webContents.once('did-finish-load', () => {
        if (!win.isDestroyed()) win.setTitle(customTitle)
      })
    }

    if (process.env['QXAI_DEVTOOLS'] === '1') {
      win.webContents.openDevTools({ mode: 'detach' })
    }

    return win
  }

  private positionMain(win: BrowserWindow): void {
    const { workArea } = screen.getPrimaryDisplay()
    const x = Math.round(workArea.x + (workArea.width - MAIN_WINDOW_WIDTH) / 2)
    const y = Math.round(workArea.y + workArea.height - MAIN_WINDOW_HEIGHT - BOTTOM_MARGIN)
    win.setBounds({ x, y, width: MAIN_WINDOW_WIDTH, height: MAIN_WINDOW_HEIGHT })
  }

  private notifyVisibility(visible: boolean): void {
    for (const listener of this.visibilityListeners) listener(visible)
  }
}

/** Shortest distance from a screen point to a window rectangle (0 when inside). */
function distanceToBounds(
  point: { x: number; y: number },
  bounds: { x: number; y: number; width: number; height: number }
): number {
  const dx = Math.max(bounds.x - point.x, 0, point.x - (bounds.x + bounds.width))
  const dy = Math.max(bounds.y - point.y, 0, point.y - (bounds.y + bounds.height))
  return Math.hypot(dx, dy)
}
