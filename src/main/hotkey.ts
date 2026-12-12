import { globalShortcut } from 'electron'

export interface HotkeyBinding {
  accelerator: string
  handler: () => void
}

/**
 * Replaces every registered shortcut. Returning one boolean per binding lets
 * the caller report a conflict for the primary hotkey without losing the
 * screenshot shortcut when only that one failed.
 */
export function registerGlobalHotkeys(bindings: HotkeyBinding[]): boolean[] {
  unregisterGlobalHotkeys()
  return bindings.map(({ accelerator, handler }) => {
    const trimmed = accelerator.trim()
    if (!trimmed) return false
    try {
      return globalShortcut.register(trimmed, handler)
    } catch {
      return false
    }
  })
}

export function registerGlobalHotkey(accelerator: string, handler: () => void): boolean {
  const [registered] = registerGlobalHotkeys([{ accelerator, handler }])
  return registered ?? false
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll()
}
