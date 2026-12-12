import { app, ipcMain, shell } from 'electron'
import type {
  ApiProfile,
  CaptureSelectedPayload,
  AppConfig,
  ApprovalDecision,
  ComposerDraft,
  FileAttachment,
  FlowWindowInfo,
  McpServerConfig,
  ToolCatalogEntry,
  ToolFlow,
  ToolImage,
  ToolsRunPayload
} from '@shared/types'
import type { AppContext } from './appContext'
import type { AgentManager } from './agentBackend/manager'
import type { CaptureOverlay } from './captureOverlay'
import type { DesktopWindowInfo } from './desktopContext'
import type { PillWindow } from './pill'
import type { ToolFlowStore } from './tools/flowStore'
import type { ToolsOverlay } from './tools/overlay'
import type { UniversalOverlay } from './tools/universalOverlay'
import type { WindowManager } from './windows'

export interface IpcDeps {
  agentManager: AgentManager | null
  context: AppContext
  windows: WindowManager
  pill: PillWindow
  capture: CaptureOverlay
  tools: ToolsOverlay | null
  flow: UniversalOverlay | null
  toolFlows: ToolFlowStore | null
  desktopWindows: () => Promise<DesktopWindowInfo[]>
  toolCatalog: () => ToolCatalogEntry[]
  takePendingCapture: () => CaptureSelectedPayload | null
  broadcast: (channel: string, payload?: unknown) => void
}

const DECISIONS: ApprovalDecision[] = ['allow', 'always', 'deny']

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

const MAX_ATTACHMENTS = 8
const MAX_IMAGE_CHARS = 8_000_000

function asFiles(value: unknown): FileAttachment[] {
  if (!Array.isArray(value)) return []
  const files: FileAttachment[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as { path?: unknown; name?: unknown; isDirectory?: unknown }
    if (typeof candidate.path !== 'string' || !candidate.path.trim()) continue
    if (candidate.path.length > 4096) continue
    files.push({
      path: candidate.path,
      name: typeof candidate.name === 'string' ? candidate.name.slice(0, 260) : candidate.path,
      isDirectory: candidate.isDirectory === true
    })
    if (files.length >= 50) break
  }
  return files
}

const EMPTY_DRAFT: ComposerDraft = { text: '', images: [], files: [] }

function asImages(value: unknown): ToolImage[] {
  if (!Array.isArray(value)) return []
  const images: ToolImage[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as { mimeType?: unknown; data?: unknown }
    if (typeof candidate.mimeType !== 'string' || typeof candidate.data !== 'string') continue
    if (!candidate.mimeType.startsWith('image/')) continue
    if (candidate.data.length === 0 || candidate.data.length > MAX_IMAGE_CHARS) continue
    images.push({ mimeType: candidate.mimeType, data: candidate.data })
    if (images.length >= MAX_ATTACHMENTS) break
  }
  return images
}

/** Composer draft lives in the main process only; never written to disk. */
let composerDraft: ComposerDraft = { ...EMPTY_DRAFT }

export function registerIpc(deps: IpcDeps): void {
  const { agentManager, context, windows, pill, capture, tools, flow, toolFlows, desktopWindows, toolCatalog, takePendingCapture, broadcast } = deps

  ipcMain.handle(
    'chat:send',
    async (_event, conversationId: unknown, text: unknown, images: unknown, files: unknown) => {
      const id = asString(conversationId)
      const content = asString(text)
      if (!id || content === null) return { ok: false, error: '参数错误' }
      return context.send(id, content, asImages(images), asFiles(files))
    }
  )

  ipcMain.handle('draft:get', () => composerDraft)

  ipcMain.handle('draft:set', (_event, draft: unknown) => {
    const value = (draft ?? {}) as Partial<ComposerDraft>
    if (typeof value.text === 'string') composerDraft.text = value.text.slice(0, 20000)
    if (Array.isArray(value.images)) composerDraft.images = asImages(value.images)
    if (Array.isArray(value.files)) composerDraft.files = asFiles(value.files)
  })

  ipcMain.handle('capture:initData', () => capture.getInit())

  ipcMain.handle('capture:takePending', () => takePendingCapture())

  ipcMain.handle('capture:confirm', (_event, rects: unknown, annotate: unknown) => {
    if (!Array.isArray(rects)) return
    const safe = rects
      .slice(0, 8)
      .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>) : null))
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((item) => ({
        x: Number(item.x),
        y: Number(item.y),
        width: Number(item.width),
        height: Number(item.height)
      }))
      .filter(
        (rect) =>
          Number.isFinite(rect.x) &&
          Number.isFinite(rect.y) &&
          Number.isFinite(rect.width) &&
          Number.isFinite(rect.height) &&
          rect.width > 2 &&
          rect.height > 2
      )
    capture.confirm(safe, annotate === true)
  })

  ipcMain.handle('capture:cancel', () => {
    capture.cancel()
  })

  ipcMain.handle('tools:open', (_event, flowId: unknown, mode: unknown) => {
    if (!tools) return false
    const stored =
      typeof flowId === 'string' && flowId ? (toolFlows?.get(flowId) ?? null) : null
    const flow = stored?.kind === 'universal' ? null : stored
    return tools.open(flow, mode === 'use' ? 'use' : 'edit')
  })

  ipcMain.handle('tools:initData', () => tools?.getInit() ?? null)

  ipcMain.handle('tools:close', () => {
    tools?.close()
  })

  ipcMain.on('tools:set-zones', (_event, zones: unknown) => {
    tools?.setZones(zones)
  })

  ipcMain.handle('tools:run', (_event, payload: unknown) => {
    if (!tools) return { ok: false, error: '工具模块不可用' }
    return tools.run(payload as ToolsRunPayload)
  })

  ipcMain.handle('tools:flows', () => toolFlows?.list() ?? [])

  ipcMain.handle('tools:save-flow', (_event, flow: unknown) => {
    if (!toolFlows) return null
    try {
      return toolFlows.save(flow as ToolFlow)
    } catch {
      return null
    }
  })

  ipcMain.handle('tools:delete-flow', (_event, id: unknown) => {
    if (typeof id === 'string' && id) toolFlows?.remove(id)
  })

  ipcMain.handle('flow:open', (_event, flowId: unknown, mode: unknown) => {
    if (!flow) return false
    const stored =
      typeof flowId === 'string' && flowId ? (toolFlows?.get(flowId) ?? null) : null
    const target = stored?.kind === 'universal' ? stored : null
    return flow.open(target, mode === 'use' ? 'use' : 'edit')
  })

  ipcMain.handle('flow:initData', () => flow?.getInit() ?? null)

  ipcMain.handle('flow:close', () => {
    flow?.close()
  })

  ipcMain.handle('flow:run', (_event, payload: unknown) => {
    if (!flow) return { ok: false, error: '工具模块不可用' }
    return flow.run(payload as ToolsRunPayload)
  })

  ipcMain.handle('flow:set-mode', (_event, edit: unknown) => {
    flow?.setEditMode(edit === true)
  })

  ipcMain.handle('flow:suspend-alt', (_event, suspended: unknown) => {
    flow?.setAltSuspended(suspended === true)
  })

  ipcMain.handle(
    'flow:respond-approval',
    (_event, id: unknown, decision: unknown) => {
      if (typeof id !== 'string') return
      const safe =
        decision === 'allow' || decision === 'always' || decision === 'deny'
          ? decision
          : 'deny'
      flow?.respondApproval(id, safe)
    }
  )

  ipcMain.handle('flow:catalog', () => toolCatalog())

  ipcMain.handle('flow:windows', async (): Promise<FlowWindowInfo[]> => {
    try {
      const windows = await desktopWindows()
      return windows.map((window) => ({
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
  })

  ipcMain.handle('agent:status', () => agentManager?.status() ?? null)

  ipcMain.handle('agent:restart', async () => agentManager?.restart() ?? null)

  ipcMain.handle('agent:preparePlugin', async () => agentManager?.preparePlugin() ?? null)

  ipcMain.handle('chat:abort', () => {
    context.abort()
  })

  ipcMain.handle('approval:respond', (_event, id: unknown, decision: unknown) => {
    const approvalId = asString(id)
    if (!approvalId) return false
    if (!DECISIONS.includes(decision as ApprovalDecision)) return false
    return context.respondApproval(approvalId, decision as ApprovalDecision)
  })

  ipcMain.handle('approval:pending', () => context.approvals.pendingRequests())

  ipcMain.handle('conversations:list', () => context.conversations.list())

  ipcMain.handle('conversations:get', (_event, id: unknown) => {
    const conversationId = asString(id)
    return conversationId ? context.conversations.get(conversationId) : null
  })

  ipcMain.handle('conversations:create', (_event, title: unknown) => {
    const conversation = context.conversations.create(
      typeof title === 'string' && title.trim() ? title.trim() : '新会话'
    )
    broadcast('conversations:changed')
    return conversation
  })

  ipcMain.handle('conversations:rename', (_event, id: unknown, title: unknown) => {
    const conversationId = asString(id)
    const nextTitle = asString(title)
    if (!conversationId || nextTitle === null) return
    context.conversations.rename(conversationId, nextTitle)
    broadcast('conversations:changed')
  })

  ipcMain.handle('conversations:remove', (_event, id: unknown) => {
    const conversationId = asString(id)
    if (!conversationId) return
    if (
      context.runtime.isRunning() &&
      context.runtime.getActiveConversationId() === conversationId
    ) {
      throw new Error('任务正在运行，无法删除当前会话')
    }
    context.runtime.clearAutoApprovals(conversationId)
    context.conversations.remove(conversationId)
    broadcast('conversations:changed')
  })

  ipcMain.handle('config:get', () => context.getConfig())

  ipcMain.handle('config:save', async (_event, patch: unknown) => {
    if (!patch || typeof patch !== 'object') throw new Error('参数错误')
    return context.saveConfig(patch as Partial<AppConfig>)
  })

  ipcMain.handle('config:testProfile', async (_event, profile: unknown) => {
    if (!profile || typeof profile !== 'object') {
      return { ok: false, message: '参数错误' }
    }
    return context.testProfile(profile as ApiProfile)
  })

  ipcMain.handle('mcp:list', () => context.mcp.statuses())

  ipcMain.handle('mcp:upsert', async (_event, server: unknown) => {
    if (!server || typeof server !== 'object') throw new Error('参数错误')
    const value = server as McpServerConfig
    if (typeof value.command !== 'string' || !value.command.trim()) {
      throw new Error('启动命令不能为空')
    }
    await context.upsertMcpServer({
      ...value,
      id: value.id || `mcp-${Date.now()}`,
      name: value.name || value.command,
      args: Array.isArray(value.args) ? value.args : [],
      env: value.env ?? {},
      enabled: value.enabled !== false
    })
  })

  ipcMain.handle('mcp:remove', async (_event, id: unknown) => {
    const serverId = asString(id)
    if (serverId) await context.removeMcpServer(serverId)
  })

  ipcMain.handle('mcp:restart', async (_event, id: unknown) => {
    const serverId = asString(id)
    if (serverId) await context.restartMcpServer(serverId)
  })

  ipcMain.handle('pill:expand', (_event, expanded: unknown) => {
    pill.setExpanded(expanded === true)
  })

  ipcMain.handle('pill:showMain', () => {
    windows.showMain()
  })

  ipcMain.handle('pill:endTask', () => {
    context.abort()
    pill.hide()
  })

  ipcMain.handle('window:setPinned', (_event, pinned: unknown) => {
    windows.setPinned(pinned === true)
  })

  ipcMain.on('window:keepOpen', () => {
    windows.cancelHide()
  })

  ipcMain.handle('window:hide', () => {
    windows.hideMain()
  })

  ipcMain.handle('window:show', () => {
    windows.showMain()
  })

  ipcMain.handle('app:state', () => context.getAppState())

  ipcMain.handle('app:setAutoStart', async (_event, enabled: unknown) => {
    return context.setAutoStart(enabled === true)
  })

  ipcMain.handle('app:openDataDir', async () => {
    await shell.openPath(app.getPath('userData'))
  })

  ipcMain.handle('app:quit', () => {
    app.quit()
  })
}
