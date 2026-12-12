import { describe, expect, it } from 'vitest'
import { shouldIgnoreMouse } from '../../src/main/tools/overlayInput'

describe('flow overlay click-through policy', () => {
  it('is interactive while an approval dialog is open', () => {
    expect(shouldIgnoreMouse({ running: true, hasApproval: true, editMode: false })).toBe(false)
    expect(shouldIgnoreMouse({ running: false, hasApproval: true, editMode: true })).toBe(false)
  })

  it('is click-through while running without an approval', () => {
    expect(shouldIgnoreMouse({ running: true, hasApproval: false, editMode: true })).toBe(true)
  })

  it('follows the edit mode when idle', () => {
    expect(shouldIgnoreMouse({ running: false, hasApproval: false, editMode: true })).toBe(false)
    expect(shouldIgnoreMouse({ running: false, hasApproval: false, editMode: false })).toBe(true)
  })
})
