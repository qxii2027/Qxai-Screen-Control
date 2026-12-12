import { describe, expect, it } from 'vitest'
import type { FlowControlState } from '../../src/shared/types'
import {
  FlowDesktopSession,
  type BackgroundDriver,
  type DesktopBackend
} from '../../src/main/tools/flowDesktop'
import {
  AUTOMATION_DESKTOP_NAME,
  USER_DESKTOP_NAME,
  type DesktopSnapshot
} from '../../src/main/tools/virtualDesktop'

class FakeBackend implements DesktopBackend {
  snapshot: DesktopSnapshot | null = {
    index: 0,
    name: 'Desktop 1',
    automation: false,
    at: Date.now()
  }
  readonly switched: (number | string)[] = []
  readonly pins: string[] = []
  readonly unpins: string[] = []
  readonly ensured: string[] = []
  available = true
  userIndex = 2
  failSwitch = false
  private readonly listeners = new Set<(snapshot: DesktopSnapshot | null) => void>()

  isAvailable = (): boolean => this.available
  current = async (): Promise<{ index: number; name: string } | null> => ({
    index: this.snapshot?.index ?? 0,
    name: this.snapshot?.name ?? 'Desktop 1'
  })
  ensureDesktop = async (name: string): Promise<number> => {
    this.ensured.push(name)
    return this.userIndex
  }
  createDesktop = async (): Promise<number> => this.userIndex + 1
  switchTo = async (target: number | string): Promise<boolean> => {
    if (this.failSwitch) return false
    this.switched.push(target)
    const index = Number(target)
    this.snapshot = {
      index,
      name: index === this.userIndex ? USER_DESKTOP_NAME : AUTOMATION_DESKTOP_NAME,
      automation: index === 0,
      at: Date.now()
    }
    for (const listener of this.listeners) listener(this.snapshot)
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
  subscribe = (listener: (snapshot: DesktopSnapshot | null) => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  startWatch = (): void => undefined
  stopWatch = (): void => undefined
}

class FakeBackground implements BackgroundDriver {
  available = true
  snapshotWindows = 5
  readonly events: string[] = []
  readonly actions: string[] = []
  switchedAtSnapshot = -1
  switchCount: () => number = () => 0

  isAvailable = (): boolean => this.available
  hasSnapshot = (): boolean => this.snapshotWindows > 0
  captureSnapshot = async (): Promise<{ path: string; windows: number }> => {
    this.events.push('snapshot')
    this.switchedAtSnapshot = this.switchCount()
    return { path: 'bg.tsv', windows: this.snapshotWindows }
  }
  run = async (action: { type: string }): Promise<{ text: string }> => {
    this.actions.push(action.type)
    return { text: 'ok' }
  }
}

function createSession(): {
  backend: FakeBackend
  background: FakeBackground
  session: FlowDesktopSession
  updates: Partial<FlowControlState>[]
} {
  const backend = new FakeBackend()
  const background = new FakeBackground()
  const updates: Partial<FlowControlState>[] = []
  background.switchCount = () => backend.switched.length
  const session = new FlowDesktopSession(
    backend,
    { hwnd: () => 'ctrl', update: (patch) => updates.push(patch) },
    background,
    { stableMs: 0, pollMs: 5 }
  )
  return { backend, background, session, updates }
}

describe('FlowDesktopSession', () => {
  it('snapshots the current desktop, then moves the user to a new one', async () => {
    const { backend, background, session, updates } = createSession()
    const result = await session.begin({ overlayHwnd: 'overlay', targetHwnds: ['target'] })
    expect(result.ok).toBe(true)
    // The window inventory must exist before the desktop changes.
    expect(background.events[0]).toBe('snapshot')
    expect(background.switchedAtSnapshot).toBe(0)
    expect(backend.switched).toHaveLength(1)
    expect(backend.ensured).toEqual([USER_DESKTOP_NAME])
    expect(backend.switched).toEqual([2])
    expect(backend.pins).toEqual(['ctrl'])
    expect(session.usesBackgroundInput()).toBe(true)
    expect(updates.some((patch) => patch.isolated === true && patch.running === true)).toBe(true)
  })

  it('never waits for the desktop: actions are posted from anywhere', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    // The user is on their work desktop; the old implementation paused here.
    expect(backend.getSnapshot()?.index).toBe(2)
    await expect(session.beforeAction(() => false)).resolves.toBeUndefined()
    expect(session.isSafe()).toBe(true)
  })

  it('runs input actions through the background engine while isolated', async () => {
    const { background, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.run({ type: 'click', x: 0.5, y: 0.5 })
    await session.run({ type: 'type', text: 'hi' })
    expect(background.actions).toEqual(['click', 'type'])
  })

  it('toggles between the work desktop and the automation desktop', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.toggle()
    expect(backend.switched.at(-1)).toBe(0)
    expect(backend.getSnapshot()?.index).toBe(0)
    await session.toggle()
    expect(backend.switched.at(-1)).toBe(2)
  })

  it('pins the overlay only while an approval needs the user', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.pinOverlay()
    expect(backend.pins).toContain('overlay')
    await session.unpinOverlay()
    expect(backend.unpins).toContain('overlay')
  })

  it('returns the user to the original desktop when the flow ends', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.end()
    expect(backend.switched).toEqual([2, 0])
    expect(backend.unpins).toEqual(['ctrl'])
    expect(session.isActive()).toBe(false)
  })

  it('leaves the user alone when they are watching the automation desktop', async () => {
    const { backend, session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.toggle()
    expect(backend.getSnapshot()?.index).toBe(0)
    await session.end()
    expect(backend.switched).toEqual([2, 0])
  })

  it('fails before switching when the helper is unavailable', async () => {
    const { backend, session } = createSession()
    backend.available = false
    const result = await session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(false)
    expect(backend.switched).toEqual([])
    expect(session.isActive()).toBe(false)
  })

  it('fails before switching when the background engine is unavailable', async () => {
    const { backend, background, session } = createSession()
    background.available = false
    const result = await session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(false)
    expect(backend.switched).toEqual([])
  })

  it('does not start when the desktop has no drivable windows', async () => {
    const { backend, background, session } = createSession()
    background.snapshotWindows = 0
    const result = await session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(false)
    expect(backend.switched).toEqual([])
  })

  it('rolls back when the switch fails', async () => {
    const { session } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.end()

    const failing = createSession()
    failing.backend.failSwitch = true
    const result = await failing.session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(false)
    expect(failing.session.isActive()).toBe(false)
  })

  it('creates a fresh work desktop when the run starts from it', async () => {
    const { backend, session } = createSession()
    backend.snapshot = {
      index: 0,
      name: USER_DESKTOP_NAME,
      automation: false,
      at: Date.now()
    }
    const result = await session.begin({ overlayHwnd: 'overlay' })
    expect(result.ok).toBe(true)
    expect(backend.ensured).toEqual([])
    expect(backend.switched.at(-1)).toBe(3)
  })

  it('marks the control bar when the user visits the automation desktop', async () => {
    const { backend, session, updates } = createSession()
    await session.begin({ overlayHwnd: 'overlay' })
    await session.toggle()
    expect(updates.some((patch) => patch.onAutomation === true)).toBe(true)
  })

  it('exports the automation desktop name for compatibility', () => {
    expect(AUTOMATION_DESKTOP_NAME).toBe('QxAI Task')
  })
})
