/**
 * Click-through policy for the full-screen flow overlay.
 *
 * The overlay is normally click-through while a flow runs or while it is in
 * normal-operation mode, so the user can operate the desktop underneath it.
 * An approval dialog is the exception: it must be interactive even while the
 * flow is running, otherwise its buttons cannot be pressed.
 */
export function shouldIgnoreMouse(options: {
  running: boolean
  hasApproval: boolean
  editMode: boolean
}): boolean {
  if (options.hasApproval) return false
  return options.running || !options.editMode
}
