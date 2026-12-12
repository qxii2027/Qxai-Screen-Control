import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InputController } from '../../src/main/agent/inputControl'
import { DesktopContextService } from '../../src/main/desktopContext'

const enabled = process.env.QXAI_TEST_INPUT === '1'

function powershell(script: string): string {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { encoding: 'utf8' }
  )
}

describe.skipIf(!enabled)('InputController integration', () => {
  it(
    'focuses Notepad, types unicode text and captures the window',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'qxai-input-'))
      const desktop = new DesktopContextService(dir, process.env.USERPROFILE + '\\Desktop')
      let notepadPid = 0
      try {
        const existing = await desktop.get()
        if (existing.windows.some((window) => /记事本|Notepad/i.test(window.title))) {
          console.warn('检测到已有 Notepad 窗口，为避免影响用户文档，跳过输入集成测试')
          return
        }
        const started = powershell(
          '$p = Start-Process notepad.exe -PassThru; Write-Output $p.Id; Start-Sleep -Milliseconds 2200'
        )
        notepadPid = Number(started.trim().split(/\r?\n/)[0])
        console.info('notepad pid:', notepadPid)
        const context = await desktop.get()
        console.info(
          'windows:',
          context.windows.map((window) => `${window.processName}::${window.title}::${window.hwnd}`)
        )
        const notepad = context.windows.find((window) => /记事本|Notepad/i.test(window.title))
        expect(notepad).toBeTruthy()
        const hwnd = notepad!.hwnd
        expect(hwnd).toBeGreaterThan(0)

        const controller = new InputController(dir)
        const focus = await controller.run({ type: 'focus', hwnd })
        console.info('focus:', focus.text)
        const typed = await controller.run({ type: 'type', text: 'QxAI input test 你好' })
        console.info('typed:', typed.text)
        await new Promise((resolve) => setTimeout(resolve, 700))

        let capture = await desktop.captureWindow('记事本')
        if (!capture.images?.length) capture = await desktop.captureWindow('Notepad')
        console.info('capture:', capture.text)
        expect(capture.images?.[0]?.data.length).toBeGreaterThan(1000)
        writeFileSync(join(dir, 'capture.jpg'), Buffer.from(capture.images![0].data, 'base64'))
      } finally {
        if (notepadPid > 0) {
          powershell(
            `Stop-Process -Id ${notepadPid} -Force -ErrorAction SilentlyContinue`
          )
        }
        rmSync(dir, { recursive: true, force: true })
      }
    },
    45000
  )
})
