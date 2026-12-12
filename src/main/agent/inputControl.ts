import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ToolResult } from '@shared/types'

const execFileAsync = promisify(execFile)

export const INPUT_HELPER_SCRIPT = String.raw`param(
  [Parameter(Mandatory=$true)][string]$Action,
  [double]$X = -1,
  [double]$Y = -1,
  [double]$ToX = -1,
  [double]$ToY = -1,
  [string]$Button = 'left',
  [int]$Clicks = 1,
  [string]$TextB64 = '',
  [string]$Keys = '',
  [long]$Hwnd = 0,
  [int]$Amount = 0,
  [int]$Duration = 320
)

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class InputSim {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll")] public static extern short VkKeyScan(char ch);

  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const uint KEYEVENTF_UNICODE = 0x0004;
  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP = 0x0004;
  public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
  public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
  public const uint MOUSEEVENTF_WHEEL = 0x0800;

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT { public uint type; public InputUnion U; }
  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

  static void KeyEvent(ushort vk, ushort scan, uint flags) {
    INPUT[] inputs = new INPUT[1];
    inputs[0].type = 1;
    inputs[0].U.ki.wVk = vk;
    inputs[0].U.ki.wScan = scan;
    inputs[0].U.ki.dwFlags = flags;
    SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
  }

  public static void KeyDown(ushort vk) { KeyEvent(vk, 0, 0); }
  public static void KeyUp(ushort vk) { KeyEvent(vk, 0, KEYEVENTF_KEYUP); }
  public static void PressKey(ushort vk) { KeyDown(vk); Thread.Sleep(20); KeyUp(vk); }

  public static void SendChar(char c) {
    KeyEvent(0, (ushort)c, KEYEVENTF_UNICODE);
    Thread.Sleep(5);
    KeyEvent(0, (ushort)c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP);
  }

  public static void TypeText(string text) {
    for (int i = 0; i < text.Length; i++) {
      char c = text[i];
      if (c == '\r') continue;
      if (c == '\n') PressKey(0x0D);
      else if (c == '\t') PressKey(0x09);
      else SendChar(c);
      Thread.Sleep(8);
    }
  }

  static ushort ModifierVk(string token) {
    switch (token) {
      case "ctrl": case "control": return 0x11;
      case "shift": return 0x10;
      case "alt": return 0x12;
      case "win": case "windows": case "meta": return 0x5B;
      default: return 0;
    }
  }

  static ushort KeyVk(string token) {
    switch (token) {
      case "enter": case "return": return 0x0D;
      case "esc": case "escape": return 0x1B;
      case "tab": return 0x09;
      case "space": return 0x20;
      case "backspace": return 0x08;
      case "delete": case "del": return 0x2E;
      case "insert": case "ins": return 0x2D;
      case "home": return 0x24;
      case "end": return 0x23;
      case "pageup": case "pgup": return 0x21;
      case "pagedown": case "pgdn": return 0x22;
      case "up": return 0x26;
      case "down": return 0x28;
      case "left": return 0x25;
      case "right": return 0x27;
      case "printscreen": case "prtsc": return 0x2C;
      case "capslock": return 0x14;
      case "numlock": return 0x90;
      case "scrolllock": case "scroll": return 0x91;
      case "pause": return 0x13;
      case "apps": case "menu": return 0x5D;
      case "sleep": return 0x5F;
      case "num0": return 0x60;
      case "num1": return 0x61;
      case "num2": return 0x62;
      case "num3": return 0x63;
      case "num4": return 0x64;
      case "num5": return 0x65;
      case "num6": return 0x66;
      case "num7": return 0x67;
      case "num8": return 0x68;
      case "num9": return 0x69;
      case "multiply": return 0x6A;
      case "add": return 0x6B;
      case "separator": return 0x6C;
      case "subtract": return 0x6D;
      case "decimal": return 0x6E;
      case "divide": return 0x6F;
      case "mute": case "volumemute": return 0xAD;
      case "volumedown": return 0xAE;
      case "volumeup": return 0xAF;
      case "medianext": return 0xB0;
      case "mediaprev": return 0xB1;
      case "mediastop": return 0xB2;
      case "mediaplay": case "mediaplaypause": return 0xB3;
      case "browserback": return 0xA6;
      case "browserforward": return 0xA7;
      case "browserrefresh": return 0xA8;
      case "browserstop": return 0xA9;
      case "browsersearch": return 0xAA;
      case "browserfavorites": return 0xAB;
      case "browserhome": return 0xAC;
      case "launchmail": return 0xB4;
      case "launchmediaselect": return 0xB5;
      case "launchapp1": return 0xB6;
      case "launchapp2": return 0xB7;
      case "plus": case "equal": return 0xBB;
      case "minus": return 0xBD;
      case "comma": return 0xBC;
      case "period": case "dot": return 0xBE;
      case "slash": return 0xBF;
      case "backslash": return 0xDC;
      case "semicolon": return 0xBA;
      case "quote": return 0xDE;
      case "backtick": case "grave": return 0xC0;
      case "leftbracket": return 0xDB;
      case "rightbracket": return 0xDD;
      default:
        if (token.Length == 1) {
          char ch = char.ToUpperInvariant(token[0]);
          if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) return (ushort)ch;
          short vk = VkKeyScan(token[0]);
          if (vk != -1) return (ushort)(vk & 0xFF);
          return 0;
        }
        if (token.Length >= 2 && token[0] == 'f') {
          int n;
          if (int.TryParse(token.Substring(1), out n) && n >= 1 && n <= 24) return (ushort)(0x70 + n - 1);
        }
        return 0;
    }
  }

  public static bool PressKeys(string keys) {
    string[] parts = keys.ToLowerInvariant().Split('+');
    var modifiers = new System.Collections.Generic.List<ushort>();
    ushort key = 0;
    foreach (string raw in parts) {
      string token = raw.Trim();
      if (token.Length == 0) continue;
      ushort mod = ModifierVk(token);
      if (mod != 0) { modifiers.Add(mod); continue; }
      ushort vk = KeyVk(token);
      if (vk == 0) return false;
      key = vk;
    }
    if (key == 0) {
      if (modifiers.Count != 1) return false;
      // Allow pressing a modifier by itself (e.g. a lone Alt tap).
      key = modifiers[0];
      modifiers.Clear();
    }
    foreach (ushort mod in modifiers) KeyDown(mod);
    Thread.Sleep(20);
    KeyDown(key);
    Thread.Sleep(30);
    KeyUp(key);
    for (int i = modifiers.Count - 1; i >= 0; i--) KeyUp(modifiers[i]);
    return true;
  }

  static void ScreenPoint(double nx, double ny, out int x, out int y) {
    int w = GetSystemMetrics(0);
    int h = GetSystemMetrics(1);
    x = (int)Math.Round(Math.Max(0, Math.Min(1, nx)) * (w - 1));
    y = (int)Math.Round(Math.Max(0, Math.Min(1, ny)) * (h - 1));
  }

  public static void Move(double nx, double ny) {
    int x; int y;
    ScreenPoint(nx, ny, out x, out y);
    SetCursorPos(x, y);
  }

  static void MouseDown(string button) {
    if (button == "right") mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
    else if (button == "middle") mouse_event(MOUSEEVENTF_MIDDLEDOWN, 0, 0, 0, UIntPtr.Zero);
    else mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
  }

  static void MouseUp(string button) {
    if (button == "right") mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, UIntPtr.Zero);
    else if (button == "middle") mouse_event(MOUSEEVENTF_MIDDLEUP, 0, 0, 0, UIntPtr.Zero);
    else mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
  }

  public static void Click(double nx, double ny, string button, int clicks) {
    Move(nx, ny);
    Thread.Sleep(50);
    int count = Math.Max(1, Math.Min(2, clicks));
    for (int i = 0; i < count; i++) {
      MouseDown(button);
      Thread.Sleep(30);
      MouseUp(button);
      if (i < count - 1) Thread.Sleep(80);
    }
  }

  public static void Drag(double fx, double fy, double tx, double ty, string button, int durationMs) {
    if (durationMs < 40) durationMs = 40;
    if (durationMs > 30000) durationMs = 30000;
    Move(fx, fy);
    Thread.Sleep(60);
    MouseDown(button);
    Thread.Sleep(80);
    int steps = Math.Max(8, Math.Min(240, durationMs / 16));
    for (int i = 1; i <= steps; i++) {
      double t = (double)i / steps;
      Move(fx + (tx - fx) * t, fy + (ty - fy) * t);
      Thread.Sleep(Math.Max(4, durationMs / steps));
    }
    Thread.Sleep(80);
    MouseUp(button);
  }

  public static void Scroll(double nx, double ny, int amount) {
    if (nx >= 0 && ny >= 0) Move(nx, ny);
    Thread.Sleep(30);
    int delta = amount * 120;
    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, unchecked((uint)delta), UIntPtr.Zero);
  }

  public static bool Focus(IntPtr hwnd) {
    if (!IsWindow(hwnd)) return false;
    ShowWindow(hwnd, 9);
    if (SetForegroundWindow(hwnd)) return true;
    IntPtr fg = GetForegroundWindow();
    uint fgPid;
    uint fgThread = GetWindowThreadProcessId(fg, out fgPid);
    uint current = GetCurrentThreadId();
    AttachThreadInput(fgThread, current, true);
    bool ok = SetForegroundWindow(hwnd);
    AttachThreadInput(fgThread, current, false);
    return ok;
  }
}
"@

try {
  [InputSim]::SetProcessDPIAware() | Out-Null
  switch ($Action) {
    'click' {
      [InputSim]::Click($X, $Y, $Button, $Clicks)
    }
    'drag' {
      [InputSim]::Drag($X, $Y, $ToX, $ToY, $Button, $Duration)
    }
    'scroll' {
      [InputSim]::Scroll($X, $Y, $Amount)
    }
    'type' {
      $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($TextB64))
      [InputSim]::TypeText($text)
    }
    'key' {
      $ok = [InputSim]::PressKeys($Keys)
      if (-not $ok) { Write-Error 'unknown key combination'; exit 2 }
    }
    'focus' {
      $ok = [InputSim]::Focus([IntPtr]$Hwnd)
      if (-not $ok) { Write-Error 'focus failed'; exit 3 }
    }
    default {
      Write-Error 'unknown action'
      exit 1
    }
  }
  Write-Output 'ok'
} catch {
  Write-Error $_.Exception.Message
  exit 4
}
`

export type MouseButton = 'left' | 'right' | 'middle'

export type InputAction =
  | { type: 'click'; x: number; y: number; button?: MouseButton; clicks?: number }
  | {
      type: 'drag'
      fromX: number
      fromY: number
      toX: number
      toY: number
      button?: MouseButton
      durationMs?: number
    }
  | { type: 'scroll'; x?: number; y?: number; amount: number }
  | { type: 'type'; text: string }
  | { type: 'key'; keys: string }
  | { type: 'focus'; hwnd: number }

const MAX_TEXT_LENGTH = 4000

/**
 * Thin wrapper around a Windows SendInput helper. The same underlying API is
 * used by Nut.js / PyAutoGUI / robotjs, but keeping it in PowerShell avoids
 * native-module ABI problems in Electron.
 */
export class InputController {
  private readonly dataDir: string
  private scriptPath: string | null = null

  constructor(dataDir: string) {
    this.dataDir = dataDir
  }

  async run(action: InputAction): Promise<ToolResult> {
    const args: string[] = []
    let description = ''

    switch (action.type) {
      case 'click': {
        const x = clamp01(action.x)
        const y = clamp01(action.y)
        const button = action.button ?? 'left'
        const clicks = action.clicks === 2 ? 2 : 1
        args.push('-X', String(x), '-Y', String(y), '-Button', button, '-Clicks', String(clicks))
        description = `已点击屏幕 (${Math.round(x * 100)}%, ${Math.round(y * 100)}%)，${button} 键${
          clicks === 2 ? '（双击）' : ''
        }。`
        break
      }
      case 'drag': {
        const fromX = clamp01(action.fromX)
        const fromY = clamp01(action.fromY)
        const toX = clamp01(action.toX)
        const toY = clamp01(action.toY)
        const button = action.button ?? 'left'
        const duration = Number.isFinite(action.durationMs)
          ? Math.max(40, Math.min(30_000, Math.round(action.durationMs as number)))
          : 320
        args.push(
          '-X',
          String(fromX),
          '-Y',
          String(fromY),
          '-ToX',
          String(toX),
          '-ToY',
          String(toY),
          '-Button',
          button,
          '-Duration',
          String(duration)
        )
        description = `已从 (${Math.round(fromX * 100)}%, ${Math.round(fromY * 100)}%) 拖拽到 (${Math.round(
          toX * 100
        )}%, ${Math.round(toY * 100)}%)，${button} 键。`
        break
      }
      case 'scroll': {
        const amount = Math.max(-20, Math.min(20, Math.round(action.amount)))
        if (typeof action.x === 'number' && typeof action.y === 'number') {
          args.push('-X', String(clamp01(action.x)), '-Y', String(clamp01(action.y)))
        }
        args.push('-Amount', String(amount))
        description = `已向${amount >= 0 ? '上' : '下'}滚动 ${Math.abs(amount)} 格。`
        break
      }
      case 'type': {
        const text = action.text.slice(0, MAX_TEXT_LENGTH)
        if (!text) return { text: '没有可输入的文本。' }
        args.push('-TextB64', Buffer.from(text, 'utf8').toString('base64'))
        description = `已输入 ${text.length} 个字符。`
        break
      }
      case 'key': {
        const keys = action.keys.trim()
        if (!keys) return { text: '请提供按键组合，例如 ctrl+s。' }
        args.push('-Keys', keys)
        description = `已按下 ${keys}。`
        break
      }
      case 'focus': {
        args.push('-Hwnd', String(action.hwnd))
        description = '已激活目标窗口。'
        break
      }
      default:
        return { text: '未知的输入操作。' }
    }

    const scriptPath = this.ensureScript()
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Action', action.type, ...args],
        {
          timeout: 12000,
          windowsHide: true,
          maxBuffer: 1024 * 1024,
          encoding: 'utf8'
        }
      )
      if (!stdout.includes('ok')) {
        return { text: `输入操作失败：${stdout.trim() || '未知错误'}` }
      }
      return {
        text: `${description}\n建议调用 agent_capture_screen 确认操作结果。`
      }
    } catch (error) {
      return {
        text: `输入操作失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
  }

  private ensureScript(): string {
    if (!this.scriptPath) {
      this.scriptPath = join(this.dataDir, 'input-control.ps1')
      writeFileSync(this.scriptPath, INPUT_HELPER_SCRIPT, 'utf8')
    }
    return this.scriptPath
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0, Math.min(1, value))
}
