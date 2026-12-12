import type { FlowControlState } from '@shared/types'
import type { InputAction } from '../agent/inputControl'
import type { ToolResult } from '@shared/types'
import { AUTOMATION_DESKTOP_NAME, USER_DESKTOP_NAME, type DesktopSnapshot } from './virtualDesktop'

interface ControlBridge {
  hwnd: () => string | null
  update: (patch: Partial<FlowControlState>) => void
}

/** The subset of VirtualDesktopService the session needs (also used by tests). */
export interface DesktopBackend {
  isAvailable: () => boolean
  current: () => Promise<{ index: number; name: string } | null>
  ensureDesktop: (name: string) => Promise<number>
  createDesktop: () => Promise<number>
  switchTo: (target: number | string) => Promise<boolean>
  pinWindow: (hwnd: string) => Promise<boolean>
  unpinWindow: (hwnd: string) => Promise<boolean>
  getSnapshot: () => DesktopSnapshot | null
  subscribe: (listener: (snapshot: DesktopSnapshot | null) => void) => () => void
  startWatch: () => void
  stopWatch: () => void
}

/** Kept for callers that inject a timing profile in tests. */
interface Timing {
  pollMs?: number
  stableMs?: number
}

/** The background engine the session drives (also faked in tests). */
export interface BackgroundDriver {
  isAvailable: () => boolean
  hasSnapshot: () => boolean
  captureSnapshot: () => Promise<{ path: string; windows: number }>
  discardSnapshot?: () => void
  run: (action: InputAction) => Promise<ToolResult>
}

interface BeginOptions {
  overlayHwnd: string | null
  /** Windows the graph explicitly targets. They already live on the automation desktop. */
  targetHwnds?: string[]
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Runs a flow on the desktop where it started while the user works on a fresh
 * Windows virtual desktop.
 *
 * Windows has one input queue, so the runner never uses SendInput here: every
 * click, keystroke and capture is addressed to a specific HWND with posted
 * messages (see BackgroundInput). The user's pointer, focus and foreground
 * window are untouched, and the flow keeps running when the user leaves the
 * automation desktop.
 */
export class FlowDesktopSession {
  private active = false
  private aborted = false
  private automationIndex: number | null = null
  private userIndex: number | null = null
  private controlPinned = false
  private overlayPinned = false
  private overlayHwnd: string | null = null
  private lastControlSide: boolean | null = null
  private readonly pollMs: number
  private readonly stableMs: number

  constructor(
    private readonly service: DesktopBackend,
    private readonly control: ControlBridge,
    private readonly background: BackgroundDriver,
    timing: Timing = {}
  ) {
    this.pollMs = timing.pollMs ?? 200
    this.stableMs = timing.stableMs ?? 250
    this.service.subscribe((snapshot) => {
      if (!this.active) return
      const onAutomation = this.isAutomationDesktop(snapshot)
      if (onAutomation === this.lastControlSide) return
      this.lastControlSide = onAutomation
      this.control.update({
        onAutomation,
        paused: onAutomation,
        label: onAutomation ? '你在任务桌面，已暂停' : '后台执行中'
      })
    })
  }

  isActive(): boolean {
    return this.active
  }

  /** True while actions are delivered as posted messages instead of real input. */
  usesBackgroundInput(): boolean {
    return this.active && this.background.hasSnapshot()
  }

  /** Background input is safe unless the user is standing on the task desktop. */
  isSafe(): boolean {
    if (!this.active) return false
    if (this.automationIndex === null) return true
    const snapshot = this.service.getSnapshot()
    // No fresh desktop info: keep going rather than stalling the flow.
    return snapshot === null || snapshot.index !== this.automationIndex
  }

  /** Wakes any waiting runner immediately when the user asks to interrupt. */
  abort(): void {
    this.aborted = true
  }

  /** Runs one input action against the automation desktop. */
  async run(action: InputAction): Promise<ToolResult> {
    return this.background.run(action)
  }

  async begin(options: BeginOptions): Promise<{ ok: boolean; error?: string }> {
    if (this.active) return { ok: false, error: '已有操作流在后台执行' }
    if (!this.service.isAvailable()) {
      return { ok: false, error: '虚拟桌面组件缺失，无法隔离执行' }
    }
    if (!this.background.isAvailable()) {
      return { ok: false, error: '后台输入组件缺失，无法隔离执行' }
    }
    const current = await this.service.current()
    if (!current) {
      return { ok: false, error: '无法读取当前虚拟桌面，请确认系统支持 Windows 虚拟桌面' }
    }

    this.aborted = false
    this.automationIndex = current.index

    // Snapshot the automation desktop while it is still the active one: only
    // its windows are uncloaked, which is exactly what the flow may drive.
    try {
      const snapshot = await this.background.captureSnapshot()
      if (snapshot.windows === 0) {
        return { ok: false, error: '当前桌面没有可操作的后台窗口' }
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }

    try {
      let userIndex =
        current.name === USER_DESKTOP_NAME
          ? await this.service.createDesktop()
          : await this.service.ensureDesktop(USER_DESKTOP_NAME)
      if (userIndex === this.automationIndex) {
        userIndex = await this.service.createDesktop()
      }
      this.userIndex = userIndex
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }

    this.overlayHwnd = options.overlayHwnd
    this.lastControlSide = null
    this.service.startWatch()
    this.control.update({
      running: true,
      isolated: true,
      paused: false,
      onAutomation: false,
      label: '正在准备后台桌面…'
    })

    try {
      const controlHwnd = this.control.hwnd()
      if (controlHwnd) this.controlPinned = await this.service.pinWindow(controlHwnd)

      const switched = await this.service.switchTo(this.userIndex as number)
      if (!switched || this.aborted) {
        await this.end()
        return { ok: false, error: '无法切换到你的新桌面' }
      }
      const deadline = Date.now() + 6000
      while (Date.now() < deadline && !this.isUserDesktopActive()) {
        if (this.aborted) break
        await sleep(this.pollMs)
      }
      if (!this.isUserDesktopActive()) {
        await this.end()
        return { ok: false, error: '新桌面没有成功切换，已取消执行' }
      }
      // Give the shell a moment to settle so the first posted clicks are not
      // racing the virtual-desktop animation.
      await sleep(this.stableMs)
      this.active = true
      this.control.update({
        running: true,
        isolated: true,
        paused: false,
        onAutomation: false,
        label: '后台执行中'
      })
      return { ok: true }
    } catch (error) {
      await this.end()
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /**
   * Only waits while the user is standing on the task desktop, where their own
   * mouse and keyboard would fight the flow. Working on the new desktop never
   * pauses anything.
   */
  async beforeAction(isCancelled: () => boolean): Promise<void> {
    if (!this.active) return
    while (!isCancelled() && !this.aborted) {
      if (this.isSafe()) return
      await sleep(this.pollMs)
    }
  }

  /** Shows the flow overlay on the user's desktop while an approval waits. */
  async pinOverlay(): Promise<void> {
    if (!this.active || !this.overlayHwnd || this.overlayPinned) return
    this.overlayPinned = await this.service.pinWindow(this.overlayHwnd)
  }

  /** Returns the overlay to the automation desktop once no approval is waiting. */
  async unpinOverlay(): Promise<void> {
    if (!this.overlayPinned || !this.overlayHwnd) return
    await this.service.unpinWindow(this.overlayHwnd)
    this.overlayPinned = false
  }

  /** Switches between the user's new desktop and the automation desktop. */
  async toggle(): Promise<void> {
    if (!this.active) return
    const index = this.service.getSnapshot()?.index
    if (index === this.automationIndex && this.userIndex !== null) {
      await this.service.switchTo(this.userIndex)
    } else if (this.automationIndex !== null) {
      await this.service.switchTo(this.automationIndex)
    }
  }

  /** True when the active desktop is where the user works (not automation). */
  isUserDesktopActive(): boolean {
    const snapshot = this.service.getSnapshot()
    return this.userIndex !== null && snapshot?.index === this.userIndex
  }

  /**
   * Ends the isolation bookkeeping but never yanks the user's desktop: the
   * flow may finish while they are working somewhere else. The control bar's
   * toggle stays available until the run state is cleared.
   */
  async end(restoreDesktop = true): Promise<void> {
    if (!this.active && this.automationIndex === null) return
    this.active = false
    const controlHwnd = this.control.hwnd()
    if (this.controlPinned && controlHwnd) await this.service.unpinWindow(controlHwnd)
    this.controlPinned = false
    if (this.overlayPinned && this.overlayHwnd) await this.service.unpinWindow(this.overlayHwnd)
    this.overlayPinned = false

    // The flow moved the user to a work desktop; when it ends, put them back
    // where their apps are. A user who wandered to a third desktop is left there.
    const current = restoreDesktop ? await this.service.current() : null
    if (
      current &&
      this.automationIndex !== null &&
      current.index === this.userIndex &&
      this.userIndex !== this.automationIndex
    ) {
      await this.service.switchTo(this.automationIndex)
    }

    this.service.stopWatch()
    this.background.discardSnapshot?.()
    this.overlayHwnd = null
    this.automationIndex = null
    this.userIndex = null
    this.lastControlSide = null
    this.control.update({
      running: false,
      isolated: false,
      paused: false,
      onAutomation: false,
      label: ''
    })
  }

  private isAutomationDesktop(snapshot: DesktopSnapshot | null): boolean {
    return snapshot !== null && this.automationIndex !== null && snapshot.index === this.automationIndex
  }
}

export { AUTOMATION_DESKTOP_NAME, USER_DESKTOP_NAME }
