import type { FlowControlState } from '@shared/types'
import {
  AUTOMATION_DESKTOP_NAME,
  type DesktopSnapshot
} from './virtualDesktop'

interface ControlBridge {
  hwnd: () => string | null
  update: (patch: Partial<FlowControlState>) => void
}

/** The subset of VirtualDesktopService the session needs (also used by tests). */
export interface DesktopBackend {
  isAvailable: () => boolean
  current: () => Promise<{ index: number; name: string } | null>
  ensureAutomationDesktop: () => Promise<number>
  switchTo: (target: number | string) => Promise<boolean>
  moveWindow: (hwnd: string, target: number | string) => Promise<boolean>
  pinWindow: (hwnd: string) => Promise<boolean>
  unpinWindow: (hwnd: string) => Promise<boolean>
  getSnapshot: () => DesktopSnapshot | null
  isAutomationActive: () => boolean
  subscribe: (listener: (snapshot: DesktopSnapshot | null) => void) => () => void
  startWatch: () => void
  stopWatch: () => void
}

interface Timing {
  /** How long the automation desktop must stay active before input resumes. */
  stableMs?: number
  /** How often a waiting runner re-checks the active desktop. */
  pollMs?: number
}

interface BeginOptions {
  overlayHwnd: string | null
  targetHwnds?: string[]
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Runs a flow on a dedicated Windows virtual desktop.
 *
 * Windows only delivers keyboard/mouse input to the active desktop, so while
 * the user is back on their own desktop the runner blocks before every input
 * or capture. Returning to the automation desktop resumes it.
 */
export class FlowDesktopSession {
  private active = false
  private aborted = false
  private originalIndex: number | null = null
  private automationIndex: number | null = null
  private controlPinned = false
  private overlayHwnd: string | null = null
  private lastAutomationActive: boolean | null = null
  private activeSince = 0
  private lastControlMove = 0
  private readonly stableMs: number
  private readonly pollMs: number

  constructor(
    private readonly service: DesktopBackend,
    private readonly control: ControlBridge,
    timing: Timing = {}
  ) {
    this.stableMs = timing.stableMs ?? 500
    this.pollMs = timing.pollMs ?? 200
    this.service.subscribe((snapshot) => {
      const active = snapshot?.automation === true
      if (active === this.lastAutomationActive) return
      this.lastAutomationActive = active
      this.activeSince = active ? Date.now() : 0
      this.control.update({
        isolated: this.active,
        onAutomation: active,
        paused: this.active && !active
      })
      if (this.active && !this.controlPinned && snapshot) {
        void this.moveControlTo(snapshot.index)
      }
    })
  }

  isActive(): boolean {
    return this.active
  }

  /** True when the automation desktop has been focused for long enough to act. */
  isSafe(): boolean {
    return (
      this.active &&
      this.service.isAutomationActive() &&
      this.activeSince > 0 &&
      Date.now() - this.activeSince >= this.stableMs
    )
  }

  /** Wakes any input gate immediately when the user asks to interrupt. */
  abort(): void {
    this.aborted = true
  }

  async begin(options: BeginOptions): Promise<{ ok: boolean; error?: string }> {
    if (this.active) return { ok: false, error: '已有操作流在任务桌面执行' }
    if (!this.service.isAvailable()) {
      return { ok: false, error: '虚拟桌面组件缺失，无法在新桌面执行' }
    }
    this.aborted = false
    const current = await this.service.current()
    if (!current) {
      return { ok: false, error: '无法读取当前虚拟桌面，请确认系统支持 Windows 虚拟桌面' }
    }
    this.originalIndex =
      current.name === AUTOMATION_DESKTOP_NAME ? Math.max(0, current.index - 1) : current.index
    let automationIndex: number
    try {
      automationIndex = await this.service.ensureAutomationDesktop()
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    if (this.originalIndex === automationIndex) {
      this.originalIndex = automationIndex === 0 ? 1 : automationIndex - 1
    }
    this.automationIndex = automationIndex
    this.overlayHwnd = options.overlayHwnd
    this.active = true
    this.lastAutomationActive = null
    this.activeSince = 0
    this.service.startWatch()
    this.control.update({
      running: true,
      isolated: true,
      paused: true,
      onAutomation: false,
      label: '正在准备任务桌面…'
    })

    try {
      if (options.overlayHwnd) {
        await this.service.moveWindow(options.overlayHwnd, automationIndex)
      }
      for (const hwnd of options.targetHwnds ?? []) {
        if (hwnd && hwnd !== options.overlayHwnd) {
          await this.service.moveWindow(hwnd, automationIndex)
        }
      }
      const controlHwnd = this.control.hwnd()
      if (controlHwnd) {
        this.controlPinned = await this.service.pinWindow(controlHwnd)
        if (!this.controlPinned) {
          await this.service.moveWindow(controlHwnd, automationIndex)
        }
      }
      const switched = await this.service.switchTo(automationIndex)
      if (!switched || this.aborted) {
        await this.end()
        return { ok: false, error: '无法切换到任务桌面' }
      }
      const deadline = Date.now() + 6000
      while (Date.now() < deadline && !this.isSafe()) {
        if (this.aborted) break
        await sleep(this.pollMs)
      }
      if (!this.isSafe()) {
        await this.end()
        return { ok: false, error: '任务桌面没有成功切换，已取消执行' }
      }
      return { ok: true }
    } catch (error) {
      await this.end()
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Blocks the runner until the automation desktop is active again. */
  async beforeAction(isCancelled: () => boolean): Promise<void> {
    if (!this.active) return
    while (!isCancelled() && !this.aborted) {
      if (this.isSafe()) return
      await sleep(this.pollMs)
    }
  }

  /** Switches between the automation desktop and the user's original desktop. */
  async toggle(): Promise<void> {
    if (!this.active) return
    const snapshot = this.service.getSnapshot()
    if (snapshot?.automation) {
      if (this.originalIndex !== null) await this.service.switchTo(this.originalIndex)
    } else if (this.automationIndex !== null) {
      await this.service.switchTo(this.automationIndex)
    }
  }

  async end(): Promise<void> {
    if (!this.active) return
    this.active = false
    const wasAutomation = this.service.isAutomationActive()
    this.service.stopWatch()
    const controlHwnd = this.control.hwnd()
    if (this.controlPinned && controlHwnd) {
      await this.service.unpinWindow(controlHwnd)
    }
    this.controlPinned = false
    if (this.overlayHwnd && this.originalIndex !== null) {
      await this.service.moveWindow(this.overlayHwnd, this.originalIndex)
    }
    if (wasAutomation && this.originalIndex !== null) {
      await this.service.switchTo(this.originalIndex)
    }
    this.overlayHwnd = null
    this.originalIndex = null
    this.automationIndex = null
    this.lastAutomationActive = null
    this.activeSince = 0
    this.control.update({
      running: false,
      isolated: false,
      paused: false,
      onAutomation: false,
      label: ''
    })
  }

  private async moveControlTo(index: number): Promise<void> {
    if (Date.now() - this.lastControlMove < 600) return
    this.lastControlMove = Date.now()
    const controlHwnd = this.control.hwnd()
    if (controlHwnd) await this.service.moveWindow(controlHwnd, index)
  }
}

export { AUTOMATION_DESKTOP_NAME }
