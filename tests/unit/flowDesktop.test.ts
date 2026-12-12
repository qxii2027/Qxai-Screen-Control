import { describe, expect, it } from 'vitest'
import type { FlowControlState } from '../../src/shared/types'
import {
  FlowDesktopSession,
  type DesktopBackend
} from '../../src/main/tools/flowDesktop'
import {
  AUTOMATION_DESKTOP_NAME,
  type DesktopSnapshot
} from '../../src/main/tools/virtualDesktop'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

class FakeBackend implements DesktopBackend {
  snapshot: DesktopSnapshot | null = null
  readonly switched: (number | string)[] = []
  readonly moves: [string, number | string][] = []
  readonly pins: string[] = []
  readonly unpins: string[] = []
  available = true
  automationIndex = 1
  failSwitch = false
  private readonly listeners = new Set<(snapshot: DesktopSnapshot | null) => void>()

  isAvailable = (): boolean => this.available
  current = async (): Promise<{ index: number; name: string } | null> => ({
    index: 0,
    name: 'Desktop 1'
  })
  ensureAutomationDesktop = async (): Promise<number> => this.automationIndex
  switchTo = async (target: number | string): Promise<boolean> => {
    if (this.failSwitch) return false
    this.switched.push(target)
    this.setActive(target === this.automationIndex)
    return true
  }
  moveWindow = async (hwnd: string, target: number | string): Promise<boolean> => {
    this.moves.push([hwnd, target])
    return true
  }
  pinWindow = async (hwnd: string): Promise<boolean> => {
    this.pins.push(hwnd)
    return true
  }
  unpinWindow = async (hwnd: string): Promise<boolean> => {
    this.unpins.push(hwnd)
    return true
  }
  getSnapshot = (): DesktopSnapshot | null => this.snapshot
  isAutomationActive = (): boolean => this.snapshot?.automation === true
  subscribe = (listener: (snapshot: DesktopSnapshot | null) => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  startWatch = (): void => undefined
  stopWatch = (): void => undefined

  setActive(active: boolean): void {
    this.snapshot = {
      index: active ? this.automationIndex : 0,
      name: active ? AUTOMATION_DESKTOP_NAME : 'Desktop 1',
      automation: active,
      at: Date.now()
    }
    for (const listener of this.listeners) listener(this.snapshot)
  }
}

function createSession(): {
  backend: FakeBackend
  session: FlowDesktopSession
  updates: Partial<FlowControlState>[]
} {
  const backend = new FakeBackend()
  const updates: Partial<FlowControlState>[] = []
  const session = new FlowDesktopSession(
    backend,
    { hwnd: () => 'ctrl', update: (patch) => updates.push(patch) },
    { stableMs: 0, pollMs: 5 }
  )
  return { backend, session, updates }
}

describe('FlowDesktopSession', () => {
  it('moves the overlay and control bar, then switches to the task desktop', async () => {
    const { backend, session, updates } = createSession()
    const result = await session.begin({ overlayHwnd: 'overlay', targetHwnds: ['target', 'overlay'] })
    expect(result.ok).toBe(true)
    expect(backend.moves).toEqual([['overlay', 1], ['target', 1]])
    expect(backend.pins).toEqual(['ctrl'])
    expect(backend.switched).toEqual([1])
    expect(updates.some((patch) => patch.isolated === true && patch.running === true)).toBe(true)
    await session.end()
    expect(backend.switched).toEqual([1, 0])
    expect(backend.moves).toEqual([
      ['overlay', 1],
      ['target', 1],
      ['overlay', 0]
    ])
    expect(backend.unpins).toEqual(['ctrl'])
    expect(updates.at(-1)?.running).toBe(false)
  })

  it('blocks input while the user is on their own desktop and resumes on return', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    expect(session.isSafe()).toBe(true)

    backend.setActive(false)
    let resumed = false
    void session.beforeAction(() => false).then(() => {
      resumed = true
    })
    await sleep(80)
    expect(resumed).toBe(false)
    expect(session.isSafe()).toBe(false)

    backend.setActive(true)
    await sleep(80)
    expect(resumed).toBe(true)
    await session.end()
  })

  it('stops waiting when the flow is cancelled', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    backend.setActive(false)
    let resumed = false
    const deadline = Date.now() + 30
    void session
      .beforeAction(() => Date.now() > deadline)
      .then(() => {
        resumed = true
      })
    await sleep(120)
    expect(resumed).toBe(true)
    await session.end()
  })

  it('fails without switching when the helper is unavailable', async () => {
    const { backend, session } = createSession()
    backend.available = false
    const result = await session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(false)
    expect(backend.switched).toEqual([])
    expect(session.isActive()).toBe(false)
  })

  it('returns to the original desktop when the switch fails', async () => {
    const { backend, session } = createSession()
    backend.failSwitch = true
    const result = await session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(false)
    expect(session.isActive()).toBe(false)
  })
})
