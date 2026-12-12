import { describe, expect, it } from 'vitest'
import { changedPixelRatio } from '../../src/main/tools/visualDiff'

function bitmap(pixels: number, value: (index: number) => number[]): Buffer {
  const buffer = Buffer.alloc(pixels * 4)
  for (let index = 0; index < pixels; index += 1) {
    const [b, g, r] = value(index)
    buffer[index * 4] = b
    buffer[index * 4 + 1] = g
    buffer[index * 4 + 2] = r
    buffer[index * 4 + 3] = 255
  }
  return buffer
}

describe('changedPixelRatio', () => {
  it('reports zero for identical bitmaps', () => {
    const image = bitmap(100, () => [10, 20, 30])
    expect(changedPixelRatio(image, image)).toBe(0)
  })

  it('ignores differences below the tolerance', () => {
    const before = bitmap(100, () => [10, 20, 30])
    const after = bitmap(100, () => [20, 30, 40])
    expect(changedPixelRatio(before, after, 18)).toBe(0)
  })

  it('reports the fraction of visibly changed pixels', () => {
    const before = bitmap(100, () => [0, 0, 0])
    const after = bitmap(100, (index) => (index < 25 ? [255, 255, 255] : [0, 0, 0]))
    expect(changedPixelRatio(before, after, 18)).toBeCloseTo(0.25)
  })

  it('treats differently sized images as a full change', () => {
    expect(changedPixelRatio(Buffer.alloc(8), Buffer.alloc(12))).toBe(1)
  })
})
