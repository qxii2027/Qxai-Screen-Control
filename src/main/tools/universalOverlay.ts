import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import type {
  FlowApprovalDecision,
  FlowApprovalRequest,
  FlowWindowInfo,
  ToolFlow,
  ToolsDonePayload,
  ToolsInitPayload,
  ToolsRunPayload,
  ToolsRunState
} from '@shared/types'
import { AltWatcher } from './altWatcher'
import { shouldIgnoreMouse } from './overlayInput'
import type { ToolFlowRunner } from './runner'
import type { ToolFlowStore } from './flowStore'
import type { FlowControl } from './flowControl'
import type { FlowDesktopSession } from './flowDesktop'

interface UniversalOverlayOptions {
  preloadPath: string
  rendererUrl?: string
  dataDir: string
  store: ToolFlowStore
  runner: ToolFlowRunner
  control: FlowControl
  desktop: FlowDesktopSession
  listWindows?: () => Promise<FlowWindowInfo[]>
  onClosed: () => void
}

/**
 * Full-screen node-graph editor for the universal workflow tool.
 *
 * Alt toggles between editing (interactive, graph visible) and normal use
 * (click-through, so the desktop/apps below can be operated normally).
 */
export class UniversalOverlay {
  private win: BrowserWindow | null = null
  private initPayload: ToolsInitPayload | null = null
  private readonly alt: AltWatcher
  private editMode = true
  private altSuspended = false
  private ignored: boolean | null = null
  private running = false
  private disposed = true
  private approval: {
    id: string
    resolve: (decision: FlowApprovalDecision) => void
  } | null = null
  private readonly approvalQueue: {
    request: FlowApprovalRequest
    resolve: (decision: FlowApprovalDecision) => void
  }[] = []

  constructor(private readonly options: UniversalOverlayOptions) {
    this.alt = new AltWatcher(options.dataDir)
  }

  isOpen(): boolean {
    return this.win !== null
  }

  getInit(): ToolsInitPayload | null {
    return this.initPayload
  }

  open(flow: ToolFlow | null, mode: 'edit' | 'use'): boolean {
    if (this.win) {
      this.win.show()
      this.win.focus()
      return false
    }
    const display = screen.getPrimaryDisplay()
    const bounds = display.bounds
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: false,
      title: 'QxAI 全能操作流',
      webPreferences: {
        preload: this.options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: ['--qxai-window=flow']
      }
    })
    this.win = win
    this.disposed = false
    this.editMode = true
    this.altSuspended = false
    this.running = false
    this.ignored = null
    this.approval = null
    this.approvalQueue.length = 0
    this.initPayload = {
      width: bounds.width,
      height: bounds.height,
      flow,
      mode
    }

    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
    win.setIgnoreMouseEvents(true, { forward: true })
    this.ignored = true
    win.on('closed', () => this.dispose())

    if (this.options.rendererUrl) {
      void win.loadURL(`${this.options.rendererUrl}?window=flow`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), {
        query: { window: 'flow' }
      })
    }

    win.webContents.once('did-finish-load', () => {
      if (this.win !== win || win.isDestroyed()) return
      win.show()
      win.focus()
      if (this.initPayload) win.webContents.send('flow:init', this.initPayload)
      this.alt.start((down) => {
        if (!down || this.altSuspended || this.running || this.approval) return
        this.setEditMode(!this.editMode)
      })
      this.applyMouseIgnore()
    })
    win.webContents.on('render-process-gone', () => this.close())
    return true
  }

  close(): void {
    if (this.running) this.options.runner.cancel()
    this.denyAllApprovals()
    const win = this.win
    if (win && !win.isDestroyed()) win.destroy()
    else this.dispose()
  }

  shutdown(): void {
    this.disposed = true
    if (this.running) this.options.runner.cancel()
    this.alt.stop()
    this.denyAllApprovals()
    const win = this.win
    this.win = null
    this.initPayload = null
    if (win && !win.isDestroyed()) win.destroy()
  }

  setEditMode(value: boolean): void {
    if (this.editMode === value) return
    this.editMode = value
    this.send('flow:mode', { edit: value })
    this.applyMouseIgnore()
  }

  /** Prevents Alt from toggling modes while the UI records a shortcut. */
  setAltSuspended(value: boolean): void {
    this.altSuspended = value
  }

  requestApproval(request: FlowApprovalRequest): Promise<FlowApprovalDecision> {
    if (!this.win || this.win.isDestroyed()) return Promise.resolve('deny')
    return new Promise<FlowApprovalDecision>((resolve) => {
      const item = { request, resolve }
      // Parallel branches can ask at the same time; approvals are shown one by
      // one so the user never gets two stacked dialogs.
      if (this.approval) this.approvalQueue.push(item)
      else this.showApproval(item)
    })
  }

  respondApproval(id: string, decision: FlowApprovalDecision): void {
    if (!this.approval || this.approval.id !== id) return
    this.resolveApproval(decision)
  }

  private showApproval(item: {
    request: FlowApprovalRequest
    resolve: (decision: FlowApprovalDecision) => void
  }): void {
    this.approval = { id: item.request.id, resolve: item.resolve }
    this.send('flow:approval', item.request)
    this.applyMouseIgnore()
  }

  sendRunState(state: ToolsRunState): void {
    this.running = state.running
    this.send('flow:run-state', state)
    this.applyMouseIgnore()
  }

  async run(payload: ToolsRunPayload): Promise<{ ok: boolean; error?: string }> {
    if (this.running || this.options.runner.isRunning()) {
      return { ok: false, error: '已有操作流正在执行' }
    }
    if (!this.win || this.win.isDestroyed()) {
      return { ok: false, error: '工具窗口已关闭' }
    }
    if (!payload?.flow || !payload.flow.graph) {
      return { ok: false, error: '操作流格式不正确' }
    }
    let flow = payload.flow
    let saved = false
    if (payload.save) {
      try {
        flow = this.options.store.save({ ...payload.flow, name: payload.save.name || payload.flow.name })
        saved = true
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
    const isolate = payload.runOnNewDesktop ?? flow.runOnNewDesktop === true
    this.running = true
    this.applyMouseIgnore()
    this.options.control.update({
      running: true,
      isolated: isolate,
      paused: false,
      onAutomation: false,
      round: 0,
      totalRounds: 0,
      step: 0,
      totalSteps: 0,
      label: isolate ? '正在准备任务桌面…' : '正在执行…'
    })
    let isolated = false
    try {
      if (isolate) {
        const targets = await this.isolationTargets(flow)
        const begun = await this.options.desktop.begin({
          overlayHwnd: this.hwnd(),
          targetHwnds: targets
        })
        if (!begun.ok) {
          this.running = false
          this.applyMouseIgnore()
          this.options.control.update({ running: false })
          return { ok: false, error: begun.error }
        }
        isolated = true
        this.options.control.update({ label: '执行中' })
      }
      this.send('flow:run-begin', flow)
      await this.options.runner.runGraph(flow, payload.repeat)
      if (saved) {
        try {
          flow = this.options.store.save(flow)
        } catch {
          // Best effort.
        }
      }
      this.running = false
      this.setEditMode(true)
      this.applyMouseIgnore()
      this.send('flow:done', { ok: true, flow } satisfies ToolsDonePayload)
      return { ok: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.running = false
      this.setEditMode(true)
      this.applyMouseIgnore()
      this.send('flow:done', { ok: false, error: message, flow } satisfies ToolsDonePayload)
      return { ok: false, error: message }
    } finally {
      if (isolated) await this.options.desktop.end()
      this.running = false
      this.setEditMode(true)
      this.applyMouseIgnore()
      this.options.control.update({ running: false })
    }
  }

  /** Window handles the graph explicitly targets; moved to the task desktop. */
  private async isolationTargets(flow: ToolFlow): Promise<string[]> {
    const nodes = flow.graph?.nodes ?? []
    const handles = new Set<string>()
    const titles: string[] = []
    for (const node of nodes) {
      const target = node.target
      if (!target || target.mode !== 'window') continue
      if (target.windowHwnd && target.windowHwnd > 0) {
        handles.add(String(Math.round(target.windowHwnd)))
      } else if (target.windowTitle?.trim()) {
        titles.push(target.windowTitle.trim())
      }
    }
    if (titles.length > 0 && this.options.listWindows) {
      try {
        const windows = await this.options.listWindows()
        for (const title of titles) {
          const match = windows.find((window) => window.title.includes(title))
          if (match?.hwnd) handles.add(String(match.hwnd))
        }
      } catch {
        // The title may belong to a window that is already gone.
      }
    }
    return [...handles]
  }

  /** Native handle of the overlay window, used to move it to the task desktop. */
  hwnd(): string | null {
    const win = this.win
    if (!win || win.isDestroyed()) return null
    try {
      const handle = win.getNativeWindowHandle()
      if (handle.length >= 8) return handle.readBigUInt64LE(0).toString()
      return String(handle.readUInt32LE(0))
    } catch {
      return null
    }
  }

  private applyMouseIgnore(): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    // Approval dialogs are interactive even while the flow is running.
    const ignore = shouldIgnoreMouse({
      running: this.running,
      hasApproval: Boolean(this.approval),
      editMode: this.editMode
    })
    if (this.ignored === ignore) return
    this.ignored = ignore
    win.setIgnoreMouseEvents(ignore, { forward: true })
    if (!ignore) win.focus()
  }

  private denyAllApprovals(): void {
    const current = this.approval
    this.approval = null
    current?.resolve('deny')
    const queued = this.approvalQueue.splice(0)
    for (const item of queued) item.resolve('deny')
  }

  private resolveApproval(decision: FlowApprovalDecision): void {
    const approval = this.approval
    this.approval = null
    if (approval) approval.resolve(decision)
    const next = this.approvalQueue.shift()
    if (next) this.showApproval(next)
    else this.applyMouseIgnore()
  }

  private send(channel: string, payload: unknown): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.webContents.send(channel, payload)
  }

  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.alt.stop()
    this.denyAllApprovals()
    this.running = false
    this.win = null
    this.initPayload = null
    this.ignored = null
    this.options.onClosed()
  }
}
