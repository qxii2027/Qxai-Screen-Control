import type { ChildProcess } from 'node:child_process'
import crossSpawn from 'cross-spawn'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AgentProvider, AgentStatus } from '@shared/types'
import { findExecutable } from '../mcp/manager'
import type { AgentBackend, AgentBackendDeps, AgentChunk, AgentSendInput } from './types'

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

interface CommandSpec {
  command: string
  args: string[]
  shell: boolean
  stdinPrompt: string
}

/**
 * Generic one-shot CLI backend: Claude Code, Codex CLI or a user command.
 * Each message starts a process and streams stdout into the chat.
 */
export class CliAgentBackend implements AgentBackend {
  readonly provider: AgentProvider
  private readonly deps: AgentBackendDeps
  private child: ChildProcess | null = null
  private detail = ''
  private state: AgentStatus['state'] = 'off'
  private readonly logs: string[] = []

  constructor(provider: AgentProvider, deps: AgentBackendDeps) {
    this.provider = provider
    this.deps = deps
    this.refreshStatus()
  }

  private refreshStatus(): void {
    const command = this.resolveBaseCommand()
    if (!command) {
      this.state = 'error'
      this.detail =
        this.provider === 'custom'
          ? '请填写自定义命令（必须包含 {prompt} 或 {promptFile}）'
          : `未找到 ${this.provider} 命令，请先安装`
      return
    }
    this.state = 'ready'
    this.detail = `使用 ${command}，每条消息启动一个进程`
  }

  private resolveBaseCommand(): string | null {
    if (this.provider === 'claude') return findExecutable('claude')
    if (this.provider === 'codex') return findExecutable('codex')
    const template = this.deps.getConfig().customCommand.trim()
    if (!template) return null
    const first = template.match(/^"([^"]+)"|^(\S+)/)
    const command = first ? first[1] || first[2] : ''
    return command ? findExecutable(command) ?? command : null
  }

  status(): AgentStatus {
    this.refreshStatus()
    return {
      provider: this.provider,
      state: this.state,
      detail: this.detail,
      logs: [...this.logs]
    }
  }

  async start(): Promise<void> {
    this.refreshStatus()
  }

  stop(): void {
    const child = this.child
    this.child = null
    if (child && child.exitCode === null) {
      try {
        child.kill()
      } catch {
        // Ignore.
      }
    }
  }

  private log(line: string): void {
    if (!line.trim()) return
    this.logs.push(line.slice(0, 500))
    if (this.logs.length > 80) this.logs.shift()
    this.deps.log(`[${this.provider}] ${line}`)
  }

  private build(): CommandSpec {
    const config = this.deps.getConfig()
    if (this.provider === 'claude') {
      const command = findExecutable('claude')
      if (!command) throw new Error('未找到 claude 命令')
      return {
        command,
        args: ['-p', '--output-format', 'text'],
        shell: false,
        stdinPrompt: '{prompt}'
      }
    }
    if (this.provider === 'codex') {
      const command = findExecutable('codex')
      if (!command) throw new Error('未找到 codex 命令')
      return { command, args: ['exec', '-'], shell: false, stdinPrompt: '{prompt}' }
    }
    const template = config.customCommand.trim()
    if (!template) throw new Error('请填写自定义命令')
    if (!template.includes('{prompt}') && !template.includes('{promptFile}')) {
      throw new Error('自定义命令必须包含 {prompt} 或 {promptFile}')
    }
    const command = this.resolveBaseCommand() ?? 'cmd'
    const usesFile = template.includes('{promptFile}')
    return {
      command: template,
      args: [],
      shell: true,
      stdinPrompt: usesFile ? '' : '{prompt}'
    }
  }

  async *send(input: AgentSendInput): AsyncGenerator<AgentChunk> {
    const spec = this.build()
    const promptPath = join(
      this.deps.userDataDir,
      'agent-bridge',
      'tmp',
      `prompt-${randomUUID()}.txt`
    )
    mkdirSync(join(this.deps.userDataDir, 'agent-bridge', 'tmp'), { recursive: true })

    let prompt = input.text
    if (input.files.length > 0) {
      prompt +=
        '\n\n[用户附加的文件/文件夹]\n' +
        input.files
          .map((file) => `- ${file.path}${file.isDirectory ? '（文件夹）' : ''}`)
          .join('\n')
    }
    if (input.mode === 'say') {
      prompt +=
        '\n\n当前是 Say 模式：可以查看屏幕、窗口、文件等只读信息，但不要修改电脑、文件、设置，也不要执行任何会改变状态的工具；需要改动时请提示用户切换到 Do 模式。'
    }
    if (input.sandboxDir) {
      prompt +=
        '\n\n[文件沙箱]\n可用沙箱目录：' +
        input.sandboxDir +
        '。需要反复修改或试验的文件，可以先把原文件复制到该目录再操作；大文件、网络盘文件或需要就地生效的文件直接在原位置处理，不要复制。'
    }
    const imagePaths: string[] = []
    if (input.images.length > 0) {
      const paths = imagePaths
      input.images.forEach((image, index) => {
        const extension = image.mimeType === 'image/png' ? 'png' : 'jpg'
        const path = join(
          this.deps.userDataDir,
          'agent-bridge',
          'tmp',
          `image-${randomUUID()}-${index}.${extension}`
        )
        writeFileSync(path, Buffer.from(image.data, 'base64'))
        paths.push(path)
      })
      prompt += `\n\n[用户附带的图片文件]\n${paths.join('\n')}`
    }
    writeFileSync(promptPath, prompt, 'utf8')

    const command = spec.shell
      ? spec.command
          .replace(/\{promptFile\}/g, quoteForShell(promptPath))
          .replace(/\{prompt\}/g, quoteForShell(prompt))
      : spec.command
    const args = spec.args
    const child = crossSpawn(command, args, {
      cwd: this.deps.getConfig().cwd.trim() || this.deps.desktopDir,
      env: process.env,
      shell: spec.shell,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child = child
    this.detail = 'Agent 正在回复…'
    this.state = 'ready'

    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').replace(ANSI, '')
      stderr = (stderr + text).slice(-4000)
      this.log(text.trim())
    })

    if (!spec.shell) {
      child.stdin?.write(prompt)
    }
    child.stdin?.end()

    const onAbort = (): void => {
      try {
        child.kill()
      } catch {
        // Ignore.
      }
    }
    input.signal.addEventListener('abort', onAbort, { once: true })

    try {
      const queue: Buffer[] = []
      let ended = false
      let failure: Error | null = null
      child.stdout?.on('data', (chunk: Buffer) => {
        queue.push(chunk)
      })
      const done = new Promise<void>((resolve) => {
        child.once('close', (code) => {
          ended = true
          if (code !== 0 && code !== null) {
            failure = new Error(
              `Agent 进程退出（code=${code}）${stderr ? `：${stderr.trim().slice(-500)}` : ''}`
            )
          }
          resolve()
        })
        child.once('error', (error) => {
          failure = error instanceof Error ? error : new Error(String(error))
          ended = true
          resolve()
        })
      })

      while (!ended || queue.length > 0) {
        if (input.signal.aborted) return
        const chunk = queue.shift()
        if (chunk) {
          const text = chunk.toString('utf8').replace(ANSI, '')
          if (text) yield { text }
          continue
        }
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
      await done
      if (failure) throw failure
    } finally {
      input.signal.removeEventListener('abort', onAbort)
      this.child = null
      try {
        rmSync(promptPath, { force: true })
        for (const path of imagePaths) rmSync(path, { force: true })
      } catch {
        // Ignore.
      }
    }
  }
}

function quoteForShell(value: string): string {
  if (process.platform !== 'win32') {
    return `'${value.replace(/'/g, `'\\''`)}'`
  }
  return `"${value.replace(/"/g, '""')}"`
}
