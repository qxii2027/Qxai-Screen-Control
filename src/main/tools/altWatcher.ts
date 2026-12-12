import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SCRIPT = String.raw`
param([int]$AppPid = 0)
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class QxaiKeyState {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
}
"@
$previous = $false
$tick = 0
while ($true) {
  $tick += 1
  if ($AppPid -gt 0 -and ($tick % 20) -eq 0) {
    if (-not (Get-Process -Id $AppPid -ErrorAction SilentlyContinue)) { break }
  }
  $raw = [QxaiKeyState]::GetAsyncKeyState(0x12)
  $down = (($raw -band 0x8000) -ne 0)
  $pressed = (($raw -band 0x0001) -ne 0)
  if ($pressed -and -not $down -and -not $previous) {
    # A quick tap can start and end between two polls. The low bit remembers it.
    Write-Output 'down'
    [Console]::Out.Flush()
    Write-Output 'up'
    [Console]::Out.Flush()
    $previous = $false
    Start-Sleep -Milliseconds 45
    continue
  }
  if ($down -ne $previous) {
    if ($down) { Write-Output 'down' } else { Write-Output 'up' }
    [Console]::Out.Flush()
    $previous = $down
  }
  Start-Sleep -Milliseconds 45
}
`

/**
 * Watches the global Alt key state while the Tools overlay is open.
 *
 * Electron cannot observe modifier keys globally, and the overlay must stay
 * click-through for normal use, so a tiny PowerShell loop polls GetAsyncKeyState
 * and reports only state changes.
 */
export class AltWatcher {
  private child: ChildProcess | null = null
  private last: boolean | null = null

  constructor(private readonly dataDir: string) {}

  start(onChange: (down: boolean) => void): void {
    if (this.child) return
    try {
      mkdirSync(this.dataDir, { recursive: true })
      const scriptPath = join(this.dataDir, 'tools-alt-watch.ps1')
      writeFileSync(scriptPath, SCRIPT, 'utf8')
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
          '-AppPid',
          String(process.pid)
        ],
        {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      )
      this.child = child
      this.last = false
      let buffer = ''
      child.stdout?.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8')
        let index = buffer.indexOf('\n')
        while (index >= 0) {
          const line = buffer.slice(0, index).trim()
          buffer = buffer.slice(index + 1)
          if (line === 'down' || line === 'up') {
            const down = line === 'down'
            if (down !== this.last) {
              this.last = down
              onChange(down)
            }
          }
          index = buffer.indexOf('\n')
        }
      })
      child.stderr?.on('data', () => undefined)
      child.once('exit', () => {
        this.child = null
        this.last = null
        onChange(false)
      })
      child.once('error', () => {
        this.child = null
        this.last = null
        onChange(false)
      })
    } catch {
      this.child = null
    }
  }

  stop(): void {
    const child = this.child
    this.child = null
    this.last = null
    if (!child) return
    try {
      child.kill()
    } catch {
      // Ignore.
    }
  }
}
