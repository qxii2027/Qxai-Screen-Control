import { execFile } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { CaptureRect, ToolImage, ToolResult } from '@shared/types'

const execFileAsync = promisify(execFile)

const PROBE_SCRIPT = String.raw`[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

[ComImport, Guid("A5CD92FF-29BE-454C-8D04-D82879FB3F1B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IVirtualDesktopManager {
  [PreserveSig] int IsWindowOnCurrentVirtualDesktop(IntPtr topLevelWindow, out int onCurrentDesktop);
  [PreserveSig] int GetWindowDesktopId(IntPtr topLevelWindow, out Guid desktopId);
  [PreserveSig] int MoveWindowToDesktop(IntPtr topLevelWindow, ref Guid desktopId);
}

[ComImport, Guid("AA509086-5CA9-4C25-8F95-589D3C07B48A")]
public class VirtualDesktopManagerClass { }

public static class DesktopProbe {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int maxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  public static List<string> Query() {
    var manager = (IVirtualDesktopManager)new VirtualDesktopManagerClass();
    var results = new List<string>();
    int selfPid = Process.GetCurrentProcess().Id;

    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      if (!IsWindowVisible(hWnd)) return true;
      var buffer = new StringBuilder(512);
      GetWindowText(hWnd, buffer, 512);
      string title = buffer.ToString();
      if (string.IsNullOrWhiteSpace(title)) return true;
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid == (uint)selfPid) return true;

      int onCurrent = 0;
      try { manager.IsWindowOnCurrentVirtualDesktop(hWnd, out onCurrent); } catch { }

      int cloaked = 0;
      try { DwmGetWindowAttribute(hWnd, 14, out cloaked, sizeof(int)); } catch { }
      // Windows on other virtual desktops are DWM-cloaked but perfectly
      // capturable with PrintWindow and drivable with posted messages. Keep
      // them so isolated flows and agent_list_desktops can see them; skip only
      // shell-cloaked windows on the desktop the user is looking at.
      if (cloaked != 0 && onCurrent != 0) return true;

      string processName = "";
      try { processName = Process.GetProcessById((int)pid).ProcessName; } catch { }
      if (processName.Length == 0) return true;

      RECT rect;
      GetWindowRect(hWnd, out rect);
      int width = rect.Right - rect.Left;
      int height = rect.Bottom - rect.Top;
      if (width < 80 || height < 40) return true;

      Guid desktopId = Guid.Empty;
      try { manager.GetWindowDesktopId(hWnd, out desktopId); } catch { }

      results.Add(string.Join("\t", new string[] {
        pid.ToString(), processName, title.Replace("\t", " "),
        width.ToString(), height.ToString(),
        hWnd.ToInt64().ToString(),
        desktopId.ToString(),
        onCurrent.ToString()
      }));
      return true;
    }, IntPtr.Zero);

    return results;
  }
}
"@

$lines = [DesktopProbe]::Query()

# Resolve real folder paths for File Explorer windows (works for windows on
# any virtual desktop, not just the current one).
$explorerPaths = @{}
try {
  $shell = New-Object -ComObject Shell.Application
  foreach ($window in $shell.Windows()) {
    try {
      $hwnd = [int64]$window.HWND
      $path = $null
      try { $path = $window.Document.Folder.Self.Path } catch { }
      if (-not $path) {
        try { $path = ([uri]$window.LocationURL).LocalPath } catch { }
      }
      if ($hwnd -gt 0 -and $path) { $explorerPaths[$hwnd] = $path }
    } catch { }
  }
} catch { }

foreach ($line in $lines) {
  $fields = $line -split ([char]9)
  if ($fields.Length -ge 8) {
    $hwnd = [int64]$fields[5]
    if ($explorerPaths.ContainsKey($hwnd)) {
      $line = $line + ([char]9) + $explorerPaths[$hwnd]
    }
  }
  Write-Output $line
}
`

const WINDOW_CAPTURE_SCRIPT = String.raw`param(
  [Parameter(Mandatory=$true)][long]$Hwnd,
  [Parameter(Mandatory=$true)][string]$Out
)

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinCap {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
}
"@

[WinCap]::SetProcessDPIAware() | Out-Null
$handle = [IntPtr]$Hwnd
if (-not [WinCap]::IsWindow($handle)) { Write-Error 'window not found'; exit 1 }
$rect = New-Object WinCap+RECT
[WinCap]::GetWindowRect($handle, [ref]$rect) | Out-Null
$w = $rect.Right - $rect.Left
$h = $rect.Bottom - $rect.Top
if ($w -le 0 -or $h -le 0) { Write-Error 'invalid window size'; exit 1 }
Write-Output ("RECT" + [char]9 + $rect.Left + [char]9 + $rect.Top + [char]9 + $w + [char]9 + $h)

$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [WinCap]::PrintWindow($handle, $hdc, 2)
$g.ReleaseHdc($hdc)
$g.Dispose()

if ($w -gt 1600) {
  $scale = 1600 / $w
  $nw = 1600
  $nh = [int]($h * $scale)
  $resized = New-Object System.Drawing.Bitmap $nw, $nh
  $rg = [System.Drawing.Graphics]::FromImage($resized)
  $rg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $rg.DrawImage($bmp, 0, 0, $nw, $nh)
  $rg.Dispose()
  $bmp.Dispose()
  $bmp = $resized
}

$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Jpeg)
$bmp.Dispose()
if (-not $ok) { Write-Error 'PrintWindow failed'; exit 2 }
Write-Output 'ok'
`

export interface DesktopWindowInfo {
  processName: string
  title: string
  width: number
  height: number
  desktopId: string
  isCurrent: boolean
  hwnd: number
  path?: string
}

/** A window screenshot plus its physical screen rectangle. */
export interface WindowImageCapture {
  title: string
  image: ToolImage
  rect: CaptureRect
}

export interface DesktopGroup {
  id: string
  label: string
  isCurrent: boolean
  windows: DesktopWindowInfo[]
}

export interface DesktopContext {
  windows: DesktopWindowInfo[]
  groups: DesktopGroup[]
  desktopPath: string
  capturedAt: number
}

const EXCLUDED_PROCESSES = new Set([
  'qxai',
  'electron',
  'powershell',
  'pwsh',
  'conhost',
  'searchhost'
])

const EXCLUDED_TITLES = new Set(['Program Manager', 'Windows Input Experience'])

const MAX_WINDOWS_TOTAL = 30
const MAX_WINDOWS_PER_DESKTOP = 10

export class DesktopContextService {
  private readonly dataDir: string
  private readonly desktopPath: string
  private readonly scriptPath: string
  private readonly captureScriptPath: string
  private cached: { at: number; value: DesktopContext } | null = null
  private warned = false

  constructor(dataDir: string, desktopPath: string) {
    this.dataDir = dataDir
    this.desktopPath = desktopPath
    this.scriptPath = join(dataDir, 'desktop-probe.ps1')
    this.captureScriptPath = join(dataDir, 'window-capture.ps1')
  }

  async get(force = false): Promise<DesktopContext> {
    const now = Date.now()
    if (!force && this.cached && now - this.cached.at < 4000) return this.cached.value

    const windows = await this.probe()
    const value: DesktopContext = {
      windows,
      groups: groupWindows(windows),
      desktopPath: this.desktopPath,
      capturedAt: now
    }
    this.cached = { at: now, value }
    return value
  }

  async getFormatted(): Promise<string> {
    return formatDesktopContext(await this.get())
  }


  /**
   * Capture a specific top-level window by title/process substring. Uses
   * PrintWindow so it can also render windows that live on another virtual
   * desktop. Returns a JPEG for the vision model.
   */
  async captureWindow(query: string): Promise<ToolResult> {
    const context = await this.get()
    const needle = query.trim().toLowerCase()
    if (!needle) return { text: '请提供窗口标题或其中的一段文字。' }

    const matches = context.windows.filter(
      (window) =>
        window.title.toLowerCase().includes(needle) ||
        window.processName.toLowerCase().includes(needle)
    )
    const unique = matches.filter(
      (window, index, all) =>
        all.findIndex(
          (item) => item.hwnd === window.hwnd && item.title === window.title
        ) === index
    )

    const describe = (window: DesktopWindowInfo): string => {
      const path = window.path ? `，文件夹：${window.path}` : ''
      const desktop = window.isCurrent ? '当前桌面' : '其他虚拟桌面'
      return `${window.processName}：${window.title}（${desktop}${path}）`
    }

    if (unique.length === 0) {
      const available = context.windows.slice(0, 10).map((w) => `- ${describe(w)}`).join('\n')
      return {
        text: `未找到标题包含「${query}」的窗口。当前可见窗口：\n${available || '（无）'}`
      }
    }
    if (unique.length > 3) {
      return {
        text: `匹配到多个窗口，请提供更精确的标题片段：\n${unique
          .slice(0, 10)
          .map((w) => `- ${describe(w)}`)
          .join('\n')}`
      }
    }

    const target = unique[0]
    if (!target.hwnd) return { text: `窗口「${target.title}」没有有效的窗口句柄，无法截图。` }

    try {
      writeFileSync(this.captureScriptPath, WINDOW_CAPTURE_SCRIPT, 'utf8')
      const outputPath = join(this.dataDir, `window-capture-${Date.now()}.jpg`)
      try {
        await execFileAsync(
          'powershell.exe',
          [
            '-NoProfile',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            this.captureScriptPath,
            '-Hwnd',
            String(target.hwnd),
            '-Out',
            outputPath
          ],
          { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' }
        )
        if (!existsSync(outputPath)) {
          return { text: `窗口「${target.title}」截图失败（系统没有生成图像）。` }
        }
        const data = readFileSync(outputPath).toString('base64')
        return {
          text: `已截取窗口：${describe(target)}`,
          images: [{ mimeType: 'image/jpeg', data }]
        }
      } finally {
        try {
          rmSync(outputPath, { force: true })
        } catch {
          // Ignore cleanup failures.
        }
      }
    } catch (error) {
      return {
        text: `窗口「${target.title}」截图失败：${
          error instanceof Error ? error.message : String(error)
        }`
      }
    }
  }

  /** Finds a window by handle first, then by a title/process fragment. */
  async findWindow(query: { title?: string; hwnd?: number }): Promise<DesktopWindowInfo | null> {
    const context = await this.get()
    if (typeof query.hwnd === 'number' && query.hwnd > 0) {
      const byHandle = context.windows.find((window) => window.hwnd === query.hwnd)
      if (byHandle) return byHandle
    }
    const needle = (query.title ?? '').trim().toLowerCase()
    if (!needle) return null
    return (
      context.windows.find(
        (window) =>
          window.title.toLowerCase().includes(needle) ||
          window.processName.toLowerCase().includes(needle)
      ) ?? null
    )
  }

  /** Captures a resolved window with PrintWindow and returns its screen rect. */
  async captureWindowImage(target: DesktopWindowInfo): Promise<WindowImageCapture> {
    if (!target.hwnd) throw new Error(`窗口「${target.title}」没有有效的窗口句柄`)
    writeFileSync(this.captureScriptPath, WINDOW_CAPTURE_SCRIPT, 'utf8')
    const outputPath = join(this.dataDir, `window-capture-${Date.now()}.jpg`)
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          this.captureScriptPath,
          '-Hwnd',
          String(target.hwnd),
          '-Out',
          outputPath
        ],
        { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' }
      )
      if (!existsSync(outputPath)) {
        throw new Error('系统没有生成窗口图像')
      }
      const data = readFileSync(outputPath).toString('base64')
      let rect: CaptureRect = {
        x: 0,
        y: 0,
        width: target.width,
        height: target.height
      }
      const rectLine = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.startsWith('RECT\t'))
      if (rectLine) {
        const fields = rectLine.split('\t').slice(1).map(Number)
        if (fields.length >= 4 && fields.every((value) => Number.isFinite(value))) {
          rect = { x: fields[0], y: fields[1], width: fields[2], height: fields[3] }
        }
      }
      return {
        title: target.title,
        image: { mimeType: 'image/jpeg', data },
        rect
      }
    } finally {
      try {
        rmSync(outputPath, { force: true })
      } catch {
        // Ignore cleanup failures.
      }
    }
  }

  private async probe(): Promise<DesktopWindowInfo[]> {
    try {
      writeFileSync(this.scriptPath, PROBE_SCRIPT, 'utf8')
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        {
          timeout: 5000,
          windowsHide: true,
          maxBuffer: 2 * 1024 * 1024,
          encoding: 'utf8'
        }
      )
      return parseProbeOutput(stdout)
    } catch (error) {
      if (!this.warned) {
        console.warn('无法读取虚拟桌面窗口:', error)
        this.warned = true
      }
      return []
    }
  }
}

export function parseProbeOutput(stdout: string): DesktopWindowInfo[] {
  const windows: DesktopWindowInfo[] = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const fields = line.split('\t')
    if (fields.length < 8) continue
    const processName = fields[1].trim()
    const title = fields[2].trim()
    const width = Number(fields[3])
    const height = Number(fields[4])
    const hwnd = Number(fields[5])
    const desktopId = fields[6].trim() || 'unknown'
    const isCurrent = fields[7].trim() === '1'
    const path = fields.length >= 9 ? fields.slice(8).join('\t').trim() : ''
    if (!processName || !title) continue
    if (EXCLUDED_PROCESSES.has(processName.toLowerCase())) continue
    if (EXCLUDED_TITLES.has(title)) continue
    if (!Number.isFinite(width) || !Number.isFinite(height)) continue
    windows.push({
      processName,
      title: title.slice(0, 120),
      width,
      height,
      desktopId,
      isCurrent,
      hwnd: Number.isFinite(hwnd) ? hwnd : 0,
      path: path || undefined
    })
    if (windows.length >= MAX_WINDOWS_TOTAL) break
  }
  return windows
}

export function groupWindows(windows: DesktopWindowInfo[]): DesktopGroup[] {
  const ZERO_GUID = '00000000-0000-0000-0000-000000000000'
  const byDesktop = new Map<string, DesktopWindowInfo[]>()
  for (const window of windows) {
    const list = byDesktop.get(window.desktopId) ?? []
    list.push(window)
    byDesktop.set(window.desktopId, list)
  }

  const entries = [...byDesktop.entries()].map(([id, list]) => ({
    id,
    isCurrent: list.some((window) => window.isCurrent),
    windows: list
  }))

  // Prefer the desktop reported by windows with a real GUID. Windows with an
  // unknown GUID (some always-on-top helper windows) are folded into the
  // current desktop instead of becoming a bogus extra desktop.
  const validCurrent = entries.find((entry) => entry.isCurrent && entry.id !== ZERO_GUID)
  let currentId = validCurrent?.id
  if (!currentId) {
    currentId = entries.find((entry) => entry.isCurrent)?.id ?? entries[0]?.id
  }

  const currentWindows = windows.filter(
    (window) =>
      window.desktopId === currentId ||
      window.desktopId === ZERO_GUID ||
      window.desktopId === 'unknown'
  )

  const otherIds = entries
    .map((entry) => entry.id)
    .filter((id) => id !== currentId && id !== ZERO_GUID && id !== 'unknown')
    .sort((a, b) => {
      const countA = byDesktop.get(a)?.length ?? 0
      const countB = byDesktop.get(b)?.length ?? 0
      return countB - countA
    })

  const groups: DesktopGroup[] = []
  groups.push({
    id: currentId ?? ZERO_GUID,
    label: '当前桌面',
    isCurrent: true,
    windows: currentWindows.slice(0, MAX_WINDOWS_PER_DESKTOP)
  })
  otherIds.forEach((id, index) => {
    groups.push({
      id,
      label: `其他桌面 ${index + 1}`,
      isCurrent: false,
      windows: (byDesktop.get(id) ?? []).slice(0, MAX_WINDOWS_PER_DESKTOP)
    })
  })
  return groups
}

export function formatDesktopContext(context: DesktopContext): string {
  const timestamp = new Date(context.capturedAt).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })

  const groups =
    context.groups.length > 0
      ? context.groups
          .map((group) => {
            const lines =
              group.windows.length > 0
                ? group.windows
                    .map((window) => {
                      const suffix = window.path ? ` [${window.path}]` : ''
                      return `- ${window.processName}：${window.title}${suffix}`
                    })
                    .join('\n')
                : '- （没有可见窗口）'
            return `[${group.label}]\n${lines}`
          })
          .join('\n')
      : '[当前桌面]\n- （未检测到窗口）'

  return [
    '【虚拟桌面上下文】',
    `当前时间：${timestamp}`,
    `Windows 桌面文件夹：${context.desktopPath}`,
    `用户共有 ${context.groups.length || 1} 个包含窗口的 Windows 虚拟桌面：`,
    groups,
    '说明：Windows 虚拟桌面共享同一个文件系统。',
    '当用户提到某个桌面上的文件时，优先使用该桌面窗口标题中的文件名，或方括号中的文件夹路径；只看到文件名时，可以用 start_search 在磁盘上搜索该文件。',
    '资源管理器窗口的方括号路径是真实文件夹路径，可直接用文件工具读取。',
    '截图只能拍到当前所在桌面的画面；如果你想看其他桌面上的某个窗口，请调用 agent_capture_window 并传入窗口标题片段（会直接截取该窗口的画面并作为图片返回）。',
    '你也可以调用 agent_capture_screen 查看用户当前桌面的画面，或 agent_list_desktops 刷新桌面/窗口列表。',
    '需要操作鼠标/键盘时，使用 agent_click / agent_drag / agent_type / agent_key / agent_scroll / agent_focus_window；这些操作会先请求用户授权。',
    '如果无法从窗口标题确定文件路径，先用 start_search 按文件名搜索；仍找不到时询问用户，不要默认使用程序启动目录。'
  ].join('\n')
}
