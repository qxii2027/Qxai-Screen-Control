import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { findExecutable, McpManager } from '../../src/main/mcp/manager'
import type { McpServerConfig } from '../../src/shared/types'

const fixture = fileURLToPath(new URL('../fixtures/echo-mcp-server.mjs', import.meta.url))

describe('findExecutable', () => {
  it('resolves commands from PATH with the platform extension', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qxai-exec-'))
    const name = process.platform === 'win32' ? 'qxai-fake-tool.cmd' : 'qxai-fake-tool'
    const contents = process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n'
    writeFileSync(join(dir, name), contents)
    const original = process.env.PATH
    process.env.PATH = original ? dir + delimiter + original : dir
    try {
      expect(findExecutable('qxai-fake-tool')).toBe(join(dir, name))
    } finally {
      process.env.PATH = original
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns null when the command cannot be found', () => {
    expect(findExecutable('qxai-definitely-missing-xyz')).toBeNull()
  })
})

function echoServer(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'echo',
    name: 'echo-test',
    command: process.execPath,
    args: [fixture],
    env: {},
    enabled: true,
    ...overrides
  }
}

const managers: McpManager[] = []

function makeManager(servers: McpServerConfig[]): McpManager {
  const manager = new McpManager(() => servers)
  managers.push(manager)
  return manager
}

afterEach(async () => {
  await Promise.all(managers.splice(0).map((m) => m.stopAll()))
})

describe('McpManager', () => {
  it('connects to a stdio server and discovers tools', async () => {
    const manager = makeManager([echoServer()])
    await manager.startAll()

    const status = manager.statuses().find((s) => s.id === 'echo')
    expect(status?.state).toBe('ready')
    expect(status?.toolCount).toBe(2)
    expect(status?.tools.some((t) => t.namespacedName === 'mcp__echo-test__echo')).toBe(true)

    const tools = manager.getOpenAITools()
    const echo = tools.find((t) => t.function.name === 'mcp__echo-test__echo')
    expect(echo?.function.description).toContain('Echo')
  })

  it('calls a tool and returns its text output', async () => {
    const manager = makeManager([echoServer()])
    await manager.startAll()

    const result = await manager.callTool(
      'mcp__echo-test__echo',
      { message: 'hi' },
      AbortSignal.timeout(5000)
    )
    expect(result.text).toBe('echo:hi')
  })

  it('throws on tool errors and unknown tools', async () => {
    const manager = makeManager([echoServer()])
    await manager.startAll()

    await expect(
      manager.callTool('mcp__echo-test__fail_tool', {}, AbortSignal.timeout(5000))
    ).rejects.toThrow(/something broke/)
    await expect(
      manager.callTool('mcp__echo-test__missing', {}, AbortSignal.timeout(5000))
    ).rejects.toThrow(/未知工具/)
  })

  it('keeps other servers running when one fails to start', async () => {
    const manager = makeManager([
      echoServer(),
      {
        id: 'broken',
        name: 'broken',
        command: 'qxai-definitely-not-a-command',
        args: [],
        env: {},
        enabled: true
      }
    ])
    await manager.startAll()

    const statuses = manager.statuses()
    expect(statuses.find((s) => s.id === 'echo')?.state).toBe('ready')
    expect(statuses.find((s) => s.id === 'broken')?.state).toBe('error')
    expect(statuses.find((s) => s.id === 'broken')?.error).toBeTruthy()
  })

  it('supports restarting a server', async () => {
    const manager = makeManager([echoServer()])
    await manager.startAll()
    expect(manager.statuses()[0].state).toBe('ready')

    await manager.restart('echo')
    expect(manager.statuses()[0].state).toBe('ready')
    expect(
      (
        await manager.callTool(
          'mcp__echo-test__echo',
          { message: 'again' },
          AbortSignal.timeout(5000)
        )
      ).text
    ).toBe('echo:again')
  })

  it('collects stderr logs', async () => {
    const manager = makeManager([echoServer()])
    await manager.startAll()
    const status = manager.statuses()[0]
    expect(status.logs.join('\n')).toContain('echo server started')
  })
})
