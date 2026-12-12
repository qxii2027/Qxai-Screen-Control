import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DesktopContextService,
  formatDesktopContext,
  groupWindows,
  parseProbeOutput
} from '../../src/main/desktopContext'

const enabled = process.env.QXAI_TEST_DESKTOP === '1'
const GUID_A = '11111111-1111-1111-1111-111111111111'
const GUID_B = '22222222-2222-2222-2222-222222222222'

describe('parseProbeOutput', () => {
  it('parses multi-desktop probe lines and filters shells', () => {
    const stdout = [
      `100\tchrome\tGoogle Chrome\t1600\t900\t12345\t${GUID_A}\t1`,
      `101\texplorer\t文件资源管理器\t1200\t800\t23456\t${GUID_A}\t1\tD:\\项目`,
      `102\tpowershell\tWindows PowerShell\t800\t600\t34567\t${GUID_A}\t1`,
      `103\texplorer\tProgram Manager\t2560\t1440\t45678\t${GUID_A}\t1`,
      `104\tCode\tREADME.md - QxAI - Visual Studio Code\t1600\t1000\t56789\t${GUID_B}\t0`,
      'bad line'
    ].join('\r\n')

    const windows = parseProbeOutput(stdout)
    expect(windows).toEqual([
      {
        processName: 'chrome',
        title: 'Google Chrome',
        width: 1600,
        height: 900,
        desktopId: GUID_A,
        isCurrent: true,
        hwnd: 12345,
        path: undefined
      },
      {
        processName: 'explorer',
        title: '文件资源管理器',
        width: 1200,
        height: 800,
        desktopId: GUID_A,
        isCurrent: true,
        hwnd: 23456,
        path: 'D:\\项目'
      },
      {
        processName: 'Code',
        title: 'README.md - QxAI - Visual Studio Code',
        width: 1600,
        height: 1000,
        desktopId: GUID_B,
        isCurrent: false,
        hwnd: 56789,
        path: undefined
      }
    ])
  })
})

describe('groupWindows', () => {
  it('labels the current desktop and groups other desktops', () => {
    const windows = parseProbeOutput(
      [
        `1\tchrome\tA\t100\t100\t1\t${GUID_A}\t1`,
        `2\tCode\tB\t100\t100\t2\t${GUID_B}\t0`,
        `3\texplorer\tC\t100\t100\t3\t${GUID_B}\t0`,
        `4\tClawd on Desk\tWidget\t100\t100\t4\t00000000-0000-0000-0000-000000000000\t1`
      ].join('\n')
    )
    const groups = groupWindows(windows)
    expect(groups[0].label).toBe('当前桌面')
    expect(groups[0].windows.map((window) => window.processName)).toEqual([
      'chrome',
      'Clawd on Desk'
    ])
    expect(groups[1].label).toBe('其他桌面 1')
    expect(groups[1].windows).toHaveLength(2)
  })
})

describe('formatDesktopContext', () => {
  it('includes all desktops, window titles and explorer paths', () => {
    const windows = parseProbeOutput(
      [
        `1\tchrome\t示例窗口\t100\t100\t1\t${GUID_A}\t1`,
        `2\tCode\tREADME.md - 项目 - Visual Studio Code\t100\t100\t2\t${GUID_B}\t0`,
        `3\texplorer\t课件\t100\t100\t3\t${GUID_B}\t0\tD:\\课件`
      ].join('\n')
    )
    const text = formatDesktopContext({
      desktopPath: 'D:\\Desktop',
      capturedAt: new Date('2026-10-17T16:00:00').getTime(),
      windows,
      groups: groupWindows(windows)
    })
    expect(text).toContain('D:\\Desktop')
    expect(text).toContain('[当前桌面]')
    expect(text).toContain('[其他桌面 1]')
    expect(text).toContain('chrome：示例窗口')
    expect(text).toContain('README.md - 项目')
    expect(text).toContain('[D:\\课件]')
    expect(text).toContain('虚拟桌面上下文')
  })
})

describe.skipIf(!enabled)('DesktopContextService integration', () => {
  it(
    'reads windows from all virtual desktops',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'qxai-desktop-'))
      try {
        const service = new DesktopContextService(dir, process.env.USERPROFILE + '\\Desktop')
        const context = await service.get()
        console.info('desktop context:', JSON.stringify(context, null, 2).slice(0, 3000))
        const formatted = await service.getFormatted()
        expect(formatted).toContain('虚拟桌面上下文')
        expect(formatted).toContain(process.env.USERPROFILE + '\\Desktop')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    30000
  )
})
