import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import type { PillState } from '@shared/types'

const PILL_CARD_WIDTH = 420
const PILL_CARD_HEIGHT = 52
const PILL_CARD_EXPANDED_HEIGHT = 112
const WINDOW_PADDING = 14
const PILL_WINDOW_WIDTH = PILL_CARD_WIDTH + WINDOW_PADDING * 2
const PILL_WINDOW_HEIGHT = PILL_CARD_HEIGHT + WINDOW_PADDING * 2
const PILL_WINDOW_EXPANDED_HEIGHT = PILL_CARD_EXPANDED_HEIGHT + WINDOW_PADDING * 2
const BOTTOM_MARGIN = 14
const MORPH_DURATION_MS = 320

export interface PillWindowOptions {
  preloadPath: string
  rendererUrl?: string
}

export class PillWindow {
  private win: BrowserWindow | null = null
  private readonly preloadPath: string
  private readonly rendererUrl?: string
  private lastState: PillState | null = null
  private expanded = false
  private resizeTimer: ReturnType<typeof setInterval> | null = null
  private destroyTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: PillWindowOptions) {
    this.preloadPath = options.preloadPath
    this.rendererUrl = options.rendererUrl
  }

  create(): BrowserWindow {
    if (this.win) return this.win

    const win = new BrowserWindow({
      width: PILL_WINDOW_WIDTH,
      height: PILL_WINDOW_HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      focusable: false,
      hasShadow: false,
      thickFrame: false,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      title: 'QxAI 任务',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: ['--qxai-window=pill'],
        spellcheck: false
      }
    })

    this.win = win
    this.position(win)

    if (this.rendererUrl) {
      void win.loadURL(`${this.rendererUrl}?window=pill`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), {
        query: { window: 'pill' }
      })
    }

    win.webContents.on('did-finish-load', () => {
      if (this.lastState) win.webContents.send('pill:state', this.lastState)
    })

    return win
  }

  show(state: PillState): void {
    this.cancelDestroy()
    const win = this.create()
    this.lastState = state
    this.expanded = false
    this.stopResize()
    this.position(win)

    const reveal = (): void => {
      if (!this.win || this.win.isDestroyed()) return
      this.position(this.win)
      if (!this.win.isVisible()) this.win.showInactive()
      if (!this.win.webContents.isLoading()) this.win.webContents.send('pill:state', state)
    }

    if (win.webContents.isLoadingMainFrame()) {
      win.webContents.once('did-finish-load', () => setTimeout(reveal, 0))
      win.once('ready-to-show', reveal)
    } else {
      reveal()
    }
  }

  update(state: PillState): void {
    this.lastState = state
    if (!this.win || this.win.isDestroyed()) return
    if (!this.win.webContents.isLoading()) {
      this.win.webContents.send('pill:state', state)
    }
  }

  hide(): void {
    if (!this.win || this.win.isDestroyed()) return
    this.expanded = false
    this.stopResize()
    this.position(this.win)
    this.win.hide()
    this.scheduleDestroy()
  }

  isVisible(): boolean {
    return this.win?.isVisible() ?? false
  }

  setExpanded(expanded: boolean): void {
    if (!this.win || this.win.isDestroyed()) return
    if (this.expanded === expanded) return
    this.expanded = expanded
    this.animateHeight(expanded ? PILL_WINDOW_EXPANDED_HEIGHT : PILL_WINDOW_HEIGHT)
  }

  send(channel: string, payload?: unknown): void {
    if (!this.win || this.win.isDestroyed()) return
    this.win.webContents.send(channel, payload)
  }

  private animateHeight(targetHeight: number): void {
    const win = this.win
    if (!win || win.isDestroyed()) return

    const { workArea } = screen.getPrimaryDisplay()
    const startHeight = win.getBounds().height
    if (startHeight === targetHeight) return
    const startedAt = Date.now()

    this.stopResize()
    this.resizeTimer = setInterval(() => {
      if (!this.win || this.win.isDestroyed()) {
        this.stopResize()
        return
      }
      const t = Math.min(1, (Date.now() - startedAt) / MORPH_DURATION_MS)
      const eased = 1 - Math.pow(1 - t, 4)
      const height = Math.round(startHeight + (targetHeight - startHeight) * eased)
      const x = Math.round(workArea.x + (workArea.width - PILL_WINDOW_WIDTH) / 2)
      const y = Math.round(workArea.y + workArea.height - height - BOTTOM_MARGIN)
      this.win.setBounds({ x, y, width: PILL_WINDOW_WIDTH, height })
      if (t >= 1) this.stopResize()
    }, 16)
  }

  private stopResize(): void {
    if (!this.resizeTimer) return
    clearInterval(this.resizeTimer)
    this.resizeTimer = null
  }

  private scheduleDestroy(): void {
    this.cancelDestroy()
    this.destroyTimer = setTimeout(() => {
      this.destroyTimer = null
      if (!this.win || this.win.isDestroyed()) {
        this.win = null
        return
      }
      if (this.win.isVisible()) return
      const win = this.win
      this.win = null
      this.stopResize()
      win.destroy()
    }, 400)
  }

  private cancelDestroy(): void {
    if (!this.destroyTimer) return
    clearTimeout(this.destroyTimer)
    this.destroyTimer = null
  }

  private position(win: BrowserWindow): void {
    const { workArea } = screen.getPrimaryDisplay()
    const height = this.expanded ? PILL_WINDOW_EXPANDED_HEIGHT : PILL_WINDOW_HEIGHT
    const x = Math.round(workArea.x + (workArea.width - PILL_WINDOW_WIDTH) / 2)
    const y = Math.round(workArea.y + workArea.height - height - BOTTOM_MARGIN)
    win.setBounds({ x, y, width: PILL_WINDOW_WIDTH, height })
  }
}
