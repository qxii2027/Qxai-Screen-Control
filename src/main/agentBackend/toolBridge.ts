import { createServer, type Server } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BuiltinToolRegistry } from '../agent/builtinTools'
import type { ToolImage } from '@shared/types'

export interface ToolBridgeTool {
  name: string
  description: string
  parameters: Record<string, unknown>
}

interface BridgeOptions {
  builtin: BuiltinToolRegistry
  userDataDir: string
  log: (line: string) => void
}

/**
 * Loopback HTTP bridge that lets an external agent (through the generated
 * opencode plugin) call QxAI's auto-approved observation and sandbox tools.
 * Mouse/keyboard tools are deliberately not exposed: an external agent already
 * has its own shell, and these tools bypass QxAI's per-call approval UI.
 */
export class AgentToolBridge {
  private server: Server | null = null
  private url = ''
  private token = ''
  private readonly options: BridgeOptions

  constructor(options: BridgeOptions) {
    this.options = options
  }

  get endpointUrl(): string {
    return this.url
  }

  get authToken(): string {
    return this.token
  }

  get pluginDir(): string {
    return join(this.options.userDataDir, 'agent-bridge', 'opencode-plugin')
  }

  get endpointFile(): string {
    return join(this.options.userDataDir, 'agent-bridge', 'endpoint.json')
  }

  get mcpServerPath(): string {
    return join(this.options.userDataDir, 'agent-bridge', 'qxai-mcp-server.js')
  }

  get pluginCommand(): string {
    return `opencode plugin -g "${this.pluginDir.replace(/\\/g, '/')}"`
  }

  async start(): Promise<void> {
    if (this.server) return
    this.token = randomBytes(24).toString('hex')
    const server = createServer((request, response) => {
      void this.handle(request, response)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      server.close()
      throw new Error('无法启动 QxAI 工具桥接服务')
    }
    this.server = server
    this.url = `http://127.0.0.1:${address.port}`
    mkdirSync(join(this.options.userDataDir, 'agent-bridge'), { recursive: true })
    writeFileSync(
      this.endpointFile,
      JSON.stringify({ url: this.url, token: this.token, version: 1 }, null, 2),
      'utf8'
    )
    this.prepareMcpServer()
    this.options.log(`工具桥接已启动：${this.url}`)
  }

  stop(): void {
    if (!this.server) return
    this.server.close()
    this.server = null
    this.url = ''
  }

  tools(): ToolBridgeTool[] {
    return this.options.builtin
      .definitions()
      .filter((tool) => this.options.builtin.isAutoApproved(tool.function.name))
      .map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters ?? { type: 'object', properties: {} }
      }))
  }

  /** Writes the stdio MCP server that opencode (or another agent) can launch. */
  prepareMcpServer(): string {
    mkdirSync(join(this.options.userDataDir, 'agent-bridge'), { recursive: true })
    writeFileSync(this.mcpServerPath, this.mcpServerSource(), 'utf8')
    return this.mcpServerPath
  }

  private mcpServerSource(): string {
    return `const fs = require("node:fs")
const readline = require("node:readline")
const ENDPOINT = ${JSON.stringify(this.endpointFile.replace(/\\/g, '/'))}

function readEndpoint() {
  try {
    const value = JSON.parse(fs.readFileSync(ENDPOINT, "utf8"))
    if (value && typeof value.url === "string" && typeof value.token === "string") return value
  } catch {}
  return null
}

async function fetchTools() {
  const endpoint = readEndpoint()
  if (!endpoint) return []
  const response = await fetch(endpoint.url + "/tools", {
    headers: { Authorization: "Bearer " + endpoint.token }
  })
  if (!response.ok) return []
  const payload = await response.json()
  return (payload.tools || []).map((entry) => ({
    name: "qxai_" + entry.name,
    description: entry.description,
    inputSchema: entry.parameters || { type: "object", properties: {} }
  }))
}

async function callTool(name, args) {
  const endpoint = readEndpoint()
  if (!endpoint) throw new Error("QxAI 未运行或工具桥接未启动")
  const bare = name.startsWith("qxai_") ? name.slice(5) : name
  const response = await fetch(endpoint.url + "/tools/" + encodeURIComponent(bare), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + endpoint.token
    },
    body: JSON.stringify({ args: args || {} })
  })
  if (!response.ok) throw new Error("QxAI 工具调用失败：HTTP " + response.status)
  return await response.json()
}

const rl = readline.createInterface({ input: process.stdin })
rl.on("line", async (line) => {
  let request
  try { request = JSON.parse(line) } catch { return }
  if (!request || request.id === undefined) return
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }) + "\\n")
  const fail = (code, message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, error: { code, message } }) + "\\n")
  try {
    if (request.method === "initialize") {
      reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "qxai", version: "1.0.0" } })
    } else if (request.method === "tools/list") {
      reply({ tools: await fetchTools() })
    } else if (request.method === "tools/call") {
      const params = request.params || {}
      const result = await callTool(String(params.name || ""), params.arguments || {})
      const content = [{ type: "text", text: String(result.text || "") }]
      for (const image of result.images || []) content.push({ type: "image", data: image.data, mimeType: image.mimeType })
      reply({ content, isError: false })
    } else if (request.method === "ping") {
      reply({})
    } else {
      fail(-32601, "Method not found")
    }
  } catch (error) {
    fail(-32603, error instanceof Error ? error.message : String(error))
  }
})
`
  }

  /** Writes the opencode plugin package and returns its install command. */
  preparePlugin(): { command: string; ready: boolean } {
    mkdirSync(this.pluginDir, { recursive: true })
    const endpointPath = this.endpointFile.replace(/\\/g, '/')
    writeFileSync(
      join(this.pluginDir, 'package.json'),
      JSON.stringify(
        {
          name: 'qxai-opencode-plugin',
          version: '1.0.0',
          type: 'module',
          main: 'index.js'
        },
        null,
        2
      ),
      'utf8'
    )
    writeFileSync(join(this.pluginDir, 'index.js'), this.pluginSource(endpointPath), 'utf8')
    return { command: this.pluginCommand, ready: true }
  }

  private pluginSource(endpointPath: string): string {
    return `import { tool } from "@opencode-ai/plugin"
import fs from "node:fs"

const ENDPOINT = ${JSON.stringify(endpointPath)}
const LOG = ENDPOINT.replace(/endpoint\.json$/, "plugin.log")
function debug(message) {
  try { fs.appendFileSync(LOG, new Date().toISOString() + " " + message + "\\n") } catch {}
}
debug("plugin module loaded")

function readEndpoint() {
  try {
    const raw = fs.readFileSync(ENDPOINT, "utf8")
    const value = JSON.parse(raw)
    if (value && typeof value.url === "string" && typeof value.token === "string") return value
  } catch {}
  return null
}

const SYSTEM_NOTE = [
  "QxAI desktop tools are external tools supplied by the QxAI desktop app and are all prefixed with qxai_.",
  "They are NOT your built-in tools. Call them only by their full qxai_* name, and never substitute a built-in tool with the same short name.",
  "QxAI tools take a single string argument named arguments containing a JSON object; pass {} when the tool takes no arguments."
].join(" ")

async function loadTools() {
  const endpoint = readEndpoint()
  if (!endpoint) { debug("no endpoint file"); return {} }
  debug("endpoint " + endpoint.url)
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const response = await fetch(endpoint.url + "/tools", {
        headers: { Authorization: "Bearer " + endpoint.token }
      })
      debug("tools response " + response.status)
      if (response.ok) {
        const list = await response.json()
        debug("tool count " + ((list.tools || []).length))
        const tools = {}
        for (const entry of list.tools || []) {
          const name = "qxai_" + entry.name
          const parameterText = JSON.stringify(entry.parameters || {})
          tools[name] = tool({
            description: entry.description + "\\n参数 JSON Schema: " + parameterText,
            args: {
              arguments: tool.schema.string().describe("JSON 对象参数，例如 {\\"x\\":0.5}；无参数传 {}")
            },
            async execute(args) {
              let parsed = {}
              try { parsed = JSON.parse(args.arguments || "{}") } catch {}
              const current = readEndpoint()
              if (!current) throw new Error("QxAI 未运行或工具桥接未启动")
              const res = await fetch(current.url + "/tools/" + encodeURIComponent(entry.name), {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: "Bearer " + current.token
                },
                body: JSON.stringify({ args: parsed })
              })
              if (!res.ok) throw new Error("QxAI 工具调用失败：HTTP " + res.status)
              const result = await res.json()
              const attachments = (result.images || []).map((image, index) => ({
                type: "file",
                mime: image.mimeType,
                url: "data:" + image.mimeType + ";base64," + image.data,
                filename: "qxai-image-" + (index + 1) + ".jpg"
              }))
              return { title: "QxAI " + entry.name, output: String(result.text || ""), attachments }
            }
          })
        }
        return tools
      }
    } catch (error) { debug("tools fetch failed " + error) }
    await new Promise((resolve) => setTimeout(resolve, 750))
  }
  return {}
}

export const QxaiPlugin = async () => {
  debug("plugin init")
  const tools = await loadTools()
  debug("registered " + Object.keys(tools).join(","))
  return {
    tool: tools,
    "experimental.chat.system.transform": async (_input, output) => {
      output.system.push(SYSTEM_NOTE)
    }
  }
}
`
  }

  private async handle(
    request: import('node:http').IncomingMessage,
    response: import('node:http').ServerResponse
  ): Promise<void> {
    const send = (status: number, body: unknown): void => {
      const text = JSON.stringify(body)
      response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(text)
      })
      response.end(text)
    }
    if (request.method === 'GET' && request.url === '/health') {
      send(200, { ok: true })
      return
    }
    const auth = request.headers.authorization ?? ''
    if (auth !== `Bearer ${this.token}`) {
      send(401, { error: 'unauthorized' })
      return
    }
    if (request.method === 'GET' && request.url === '/tools') {
      send(200, { tools: this.tools() })
      return
    }
    const match = /^\/tools\/([A-Za-z0-9_]+)$/.exec(request.url ?? '')
    if (request.method === 'POST' && match) {
      const name = match[1]
      if (!this.options.builtin.isBuiltin(name) || !this.options.builtin.isAutoApproved(name)) {
        send(403, { error: 'tool not exposed' })
        return
      }
      let body = ''
      for await (const chunk of request) body += chunk
      let args: Record<string, unknown> = {}
      try {
        const parsed = JSON.parse(body || '{}') as { args?: Record<string, unknown> }
        if (parsed.args && typeof parsed.args === 'object') args = parsed.args
      } catch {
        send(400, { error: 'invalid json' })
        return
      }
      try {
        const result = await this.options.builtin.call(name, args)
        send(200, {
          text: result.text,
          images: (result.images ?? []) as ToolImage[]
        })
      } catch (error) {
        send(500, { error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    send(404, { error: 'not found' })
  }
}
