import { desktopCapturer, screen } from 'electron'
import type { FlowTarget, FlowWindowInfo, GraphRect, ToolImage } from '@shared/types'
import type { InputController } from '../agent/inputControl'
import type { DesktopContextService } from '../desktopContext'

const CAPTURE_MAX = { width: 1920, height: 1200 }
const JPEG_QUALITY = 85

export interface CapturedTarget {
  mode: FlowTarget['mode']
  image: ToolImage
  /** BGRA pixels of the same image, used by the diff watcher. */
  bitmap?: Buffer
  /** Screen rectangle in CSS pixels, relative to the primary display. */
  rect: { x: number; y: number; width: number; height: number }
  screenWidth: number
  screenHeight: number
  label: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function normalizeRegion(raw: GraphRect | undefined): GraphRect {
  const region = raw ?? { x: 0, y: 0, width: 1, height: 1 }
  const x = clamp01(region.x)
  const y = clamp01(region.y)
  return {
    x,
    y,
    width: Math.max(0.01, Math.min(1 - x, region.width)),
    height: Math.max(0.01, Math.min(1 - y, region.height))
  }
}

/**
 * Captures what an AI/flow node should look at: the primary screen, a named
 * window (with its screen rectangle, so relative tool coordinates can be
 * converted), or a region of the primary screen.
 */
export class ScreenTargetService {
  constructor(
    private readonly desktop: DesktopContextService,
    private readonly input: InputController
  ) {}

  async listWindows(): Promise<FlowWindowInfo[]> {
    try {
      const context = await this.desktop.get(true)
      return context.windows.map((window) => ({
        title: window.title,
        processName: window.processName,
        hwnd: window.hwnd,
        width: window.width,
        height: window.height,
        isCurrent: window.isCurrent,
        desktopId: window.desktopId
      }))
    } catch {
      return []
    }
  }

  async capture(
    target: FlowTarget,
    options: { skipFocus?: boolean } = {}
  ): Promise<CapturedTarget> {
    if (target.mode === 'window') return this.captureWindow(target, options.skipFocus === true)
    const display = screen.getPrimaryDisplay()
    const source = await this.capturePrimary()
    const size = source.thumbnail.getSize()
    if (target.mode === 'region' && target.region) {
      const region = normalizeRegion(target.region)
      const crop = {
        x: Math.floor(region.x * size.width),
        y: Math.floor(region.y * size.height),
        width: Math.max(1, Math.round(region.width * size.width)),
        height: Math.max(1, Math.round(region.height * size.height))
      }
      crop.width = Math.min(crop.width, size.width - crop.x)
      crop.height = Math.min(crop.height, size.height - crop.y)
      const cropped = source.thumbnail.crop(crop)
      return {
        mode: 'region',
        image: { mimeType: 'image/jpeg', data: cropped.toJPEG(JPEG_QUALITY).toString('base64') },
        bitmap: cropped.toBitmap(),
        rect: {
          x: display.bounds.x + region.x * display.bounds.width,
          y: display.bounds.y + region.y * display.bounds.height,
          width: region.width * display.bounds.width,
          height: region.height * display.bounds.height
        },
        screenWidth: display.bounds.width,
        screenHeight: display.bounds.height,
        label: `屏幕区域 ${Math.round(region.x * 100)}%, ${Math.round(region.y * 100)}% · ${Math.round(
          region.width * 100
        )}% × ${Math.round(region.height * 100)}%`
      }
    }
    return {
      mode: 'screen',
      image: {
        mimeType: 'image/jpeg',
        data: source.thumbnail.toJPEG(JPEG_QUALITY).toString('base64')
      },
      bitmap: source.thumbnail.toBitmap(),
      rect: {
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height
      },
      screenWidth: display.bounds.width,
      screenHeight: display.bounds.height,
      label: '整个屏幕'
    }
  }

  private async captureWindow(target: FlowTarget, skipFocus: boolean): Promise<CapturedTarget> {
    const info = await this.desktop.findWindow({
      title: target.windowTitle,
      hwnd: target.windowHwnd
    })
    if (!info) {
      const title = target.windowTitle?.trim()
      throw new Error(title ? `未找到窗口「${title}」` : '请先选择一个窗口')
    }
    if (!skipFocus && target.focus !== false) {
      const focused = await this.input.run({ type: 'focus', hwnd: info.hwnd })
      // Foreground activation can be refused by Windows (other desktop, elevated
      // window). PrintWindow may still capture it, so keep going.
      if (!focused.text.startsWith('输入操作失败')) await sleep(350)
    }
    const capture = await this.desktop.captureWindowImage(info)
    const display = screen.getPrimaryDisplay()
    const scale = display.scaleFactor || 1
    return {
      mode: 'window',
      image: capture.image,
      bitmap: undefined,
      rect: {
        x: capture.rect.x / scale - display.bounds.x,
        y: capture.rect.y / scale - display.bounds.y,
        width: capture.rect.width / scale,
        height: capture.rect.height / scale
      },
      screenWidth: display.bounds.width,
      screenHeight: display.bounds.height,
      label: `窗口「${capture.title}」`
    }
  }

  private async capturePrimary() {
    const display = screen.getPrimaryDisplay()
    const scale = display.scaleFactor || 1
    const thumbnailSize = {
      width: Math.min(CAPTURE_MAX.width, Math.max(320, Math.round(display.size.width * scale))),
      height: Math.min(CAPTURE_MAX.height, Math.max(200, Math.round(display.size.height * scale)))
    }
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize,
      fetchWindowIcons: false
    })
    if (sources.length === 0) throw new Error('系统没有返回屏幕源')
    const source =
      sources.find((item) => item.display_id === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) throw new Error('屏幕截图失败')
    return source
  }
}
