import type { ToolImage } from '@shared/types'

/** Largest edge for attached images; keeps requests and drafts reasonably small. */
const MAX_EDGE = 1600
const JPEG_QUALITY = 0.9

export function toolImageDataUrl(image: ToolImage): string {
  return `data:${image.mimeType};base64,${image.data}`
}

/** Converts a screenshot/data URL produced by the main process. */
export function dataUrlToToolImage(dataUrl: string): ToolImage | null {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl)
  if (!match) return null
  return { mimeType: match[1], data: match[2] }
}

export async function fileToToolImage(file: File): Promise<ToolImage | null> {
  if (!file.type.startsWith('image/')) return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close()
    return null
  }
  // JPEG has no alpha; use a warm white backdrop instead of black.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  // JPEG keeps screenshots and photos small enough to send to vision models.
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  return dataUrlToToolImage(dataUrl)
}

export async function filesToToolImages(files: FileList | File[]): Promise<ToolImage[]> {
  const images: ToolImage[] = []
  for (const file of Array.from(files)) {
    const image = await fileToToolImage(file)
    if (image) images.push(image)
  }
  return images
}
