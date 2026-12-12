/**
 * Compares two BGRA bitmaps produced by Electron's NativeImage.toBitmap()
 * and reports the fraction of pixels that visibly changed.
 *
 * A small per-channel tolerance ignores JPEG/rendering noise and cursor
 * antialiasing, while sampling keeps large regions cheap to compare.
 */
export function changedPixelRatio(
  before: Buffer,
  after: Buffer,
  tolerance = 18,
  maxSamples = 200_000
): number {
  const size = Math.min(before.length, after.length)
  const pixels = Math.floor(size / 4)
  if (pixels === 0) return 0
  if (before.length !== after.length) return 1

  const stride = Math.max(1, Math.ceil(pixels / Math.max(1, maxSamples)))
  let checked = 0
  let changed = 0
  for (let pixel = 0; pixel < pixels; pixel += stride) {
    const offset = pixel * 4
    const db = Math.abs(before[offset] - after[offset])
    const dg = Math.abs(before[offset + 1] - after[offset + 1])
    const dr = Math.abs(before[offset + 2] - after[offset + 2])
    if (db > tolerance || dg > tolerance || dr > tolerance) changed += 1
    checked += 1
  }
  return checked === 0 ? 0 : changed / checked
}
