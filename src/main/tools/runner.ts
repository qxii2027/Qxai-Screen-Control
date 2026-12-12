import { randomUUID } from 'node:crypto'
import { desktopCapturer, screen } from 'electron'
import type {
  ApiProfile,
  ChatEvent,
  ChatMessage,
  Conversation,
  FlowApprovalDecision,
  FlowApprovalRequest,
  FlowTarget,
  JudgeResult,
  LLMContentPart,
  LLMMessage,
  LLMToolCall,
  OpenAITool,
  ToolFlow,
  ToolFlowStep,
  ToolImage,
  ToolResult,
  ToolsRunState,
  UniversalEdge,
  UniversalNode
} from '@shared/types'
import type { ChatChunk, StreamChatOptions } from '../llm/client'
import type { ConversationStore } from '../storage/conversations'
import { deriveTitle } from '../storage/conversations'
import { InputController, type InputAction } from '../agent/inputControl'
import { toolLabel } from './toolCatalog'
import { changedPixelRatio } from './visualDiff'
import type { CapturedTarget } from './screenTargets'

export interface ToolFlowToolDeps {
  getTools: () => OpenAITool[]
  getBuiltinTools: () => OpenAITool[]
  callTool: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<string | ToolResult>
  callBuiltinTool: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<string | ToolResult>
  isBuiltinTool: (name: string) => boolean
  isAutoApprovedTool: (name: string) => boolean
  requestApproval: (request: FlowApprovalRequest) => Promise<FlowApprovalDecision>
  maxToolResultChars: number | (() => number)
  toolTimeoutMs: number | (() => number)
}

export interface ToolFlowRunnerDeps {
  dataDir: string
  getProfile: () => ApiProfile | undefined
  streamChat: (options: StreamChatOptions) => AsyncGenerator<ChatChunk>
  onState: (state: ToolsRunState) => void
  conversations: Pick<ConversationStore, 'get' | 'create' | 'save'>
  emitChat?: (event: ChatEvent) => void
  notifyConversations?: () => void
  input?: { run: (action: InputAction) => Promise<ToolResult> }
  captureScreen?: () => Promise<ToolImage | null>
  /** Captures the screen/window/region an AI or diff node targets. */
  captureTarget?: (target: FlowTarget) => Promise<CapturedTarget>
  /** Waits until it is safe to inject input (e.g. the automation desktop is active). */
  beforeAction?: (isCancelled: () => boolean) => Promise<void>
  tools?: ToolFlowToolDeps
}

const MAX_REPEAT = 100
const MAX_TEXT = 4000
const AI_TIMEOUT_MS = 120_000
const AI_TOOL_MAX_STEPS = 12
const MAX_GRAPH_STEPS = 800
const DEFAULT_WATCH_REGION = { x: 0.25, y: 0.25, width: 0.5, height: 0.4 }

const SKIPPED = Symbol('flow-skipped')

const AI_SYSTEM_PROMPT = [
  '你是 QxAI 的输入框操作助手。',
  '你正在执行一个自动化的“输入框操作”步骤，回复会被直接输入到电脑当前光标位置。',
  '只输出需要输入的文字本身：不要解释、不要加引号、不要使用 Markdown 代码块。',
  '如果当前屏幕内容表明不需要输入任何内容，输出空字符串。'
].join('\n')

const AI_TOOL_SYSTEM_PROMPT = [
  '你是 QxAI 操作流中的 AI 工具节点。',
  '根据用户指令，调用可用的工具完成任务；不要输出与任务无关的解释。',
  '如果不需要调用工具，直接用一句中文说明结果。',
  '工具会自动执行，执行结果会返回给你，必要时可以继续调用其他工具。'
].join('\n')

const AI_JUDGE_SYSTEM_PROMPT = [
  '你是 QxAI 操作流中的 AI 判断节点。',
  '根据任务说明、当前画面和工具返回结果，从给定结果中选择一个最符合的。',
  '只输出一个 JSON 对象，不要输出解释、引号外的文字或 Markdown 代码块：',
  '{"result":"<结果ID>","reason":"<简短理由>"}',
  'result 必须完全等于给定列表中的结果 ID。'
].join('\n')

const AI_TARGET_NOTE = [
  '你看到的截图是本次操作的目标窗口/区域。',
  '调用 agent_click、agent_drag、agent_scroll 时，坐标必须使用相对于这张截图的 0~1 相对坐标（左上 0,0，右下 1,1）。',
  '系统会自动把坐标换算成屏幕绝对位置，不要自己按整个屏幕换算。'
].join('\n')

function resolveNumber(source: number | (() => number)): number {
  return typeof source === 'function' ? source() : source
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n…[结果已截断，原始长度 ${text.length} 字符]`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function nodeLabel(node: UniversalNode): string {
  switch (node.kind) {
    case 'key':
      return `按下 ${node.keys || 'enter'}`
    case 'type':
      return '输入文字'
    case 'mouse':
      return node.mouseAction === 'drag'
        ? `${node.button === 'right' ? '右键' : '左键'}拖动`
        : `${node.button === 'right' ? '右键' : '左键'}${
            node.mouseAction === 'double' ? '双击' : '点击'
          }`
    case 'aiWrite':
      return 'AI 撰写'
    case 'aiJudge':
      return 'AI 判断'
    case 'windowAi':
      return '窗口 AI'
    case 'regionAi':
      return '区域 AI'
    case 'diffWatch':
      return '差异观察'
    case 'parallel':
      return '并行分支'
    default:
      return 'AI 使用工具'
  }
}

function cleanModelText(raw: string): string {
  let text = raw.trim()
  const fenced = /^```[a-zA-Z0-9_-]*\s*([\s\S]*?)\s*```$/.exec(text)
  if (fenced) text = fenced[1].trim()
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith('“') && text.endsWith('”')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim()
  }
  return text.slice(0, MAX_TEXT)
}

async function capturePrimaryScreen(): Promise<ToolImage | null> {
  try {
    const display = screen.getPrimaryDisplay()
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1600, height: 1000 },
      fetchWindowIcons: false
    })
    const source =
      sources.find((item) => item.display_id === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) return null
    return {
      mimeType: 'image/jpeg',
      data: source.thumbnail.toJPEG(82).toString('base64')
    }
  } catch {
    return null
  }
}

interface GraphContext {
  flow: ToolFlow
  round: number
  totalRounds: number
  autoApproved: Set<string>
  shared: { steps: number; started: boolean }
  branch?: string
}

/**
 * Executes saved or ad-hoc input flows without involving the chat runtime.
 * AI-write steps are recorded in the chosen chat conversation, so each run has
 * the same context as a normal chat and leaves its output in the history.
 */
export class ToolFlowRunner {
  private readonly input: { run: (action: InputAction) => Promise<ToolResult> }
  private cancelled = false
  private aborted = false
  private running = false
  private controlLocked = false
  private conflictPolicy: 'queue' | 'abort' | 'skip' | null = null

  constructor(private readonly deps: ToolFlowRunnerDeps) {
    this.input = deps.input ?? new InputController(deps.dataDir)
  }

  isRunning(): boolean {
    return this.running
  }

  cancel(): void {
    this.cancelled = true
    this.aborted = true
  }

  isCancelled(): boolean {
    return this.cancelled || this.aborted
  }

  /** Blocks input/capture until the caller says it is safe. */
  private async gate(): Promise<void> {
    if (this.isCancelled()) return
    await this.deps.beforeAction?.(() => this.isCancelled())
  }

  async run(flow: ToolFlow, repeat: number): Promise<void> {
    if (this.running) throw new Error('已有操作流正在执行')
    const steps = flow.steps.filter((step) => step.kind === 'click' || step.kind === 'ai')
    if (steps.length === 0) throw new Error('请先添加至少一个操作节点')
    const totalRounds = Math.min(MAX_REPEAT, Math.max(1, Math.round(repeat || 1)))
    this.running = true
    this.cancelled = false
    this.aborted = false
    this.controlLocked = false
    this.conflictPolicy = null
    try {
      for (let round = 1; round <= totalRounds; round += 1) {
        for (let index = 0; index < steps.length; index += 1) {
          if (this.cancelled) return
          const step = steps[index]
          const wait = index === 0 ? Math.max(300, step.delayMs) : Math.max(0, step.delayMs)
          if (wait > 0) await this.wait(wait)
          if (this.cancelled) return

          const position = `${Math.round(step.x * 100)}%, ${Math.round(step.y * 100)}%`
          this.deps.onState({
            running: true,
            round,
            totalRounds,
            step: index + 1,
            totalSteps: steps.length,
            label:
              step.kind === 'ai'
                ? `点击 ${position}，让 AI 撰写`
                : `点击 ${position}`
          })
          await this.click(step)
          await sleep(150)
          if (this.cancelled) return

          if (step.kind === 'ai') {
            this.deps.onState({
              running: true,
              round,
              totalRounds,
              step: index + 1,
              totalSteps: steps.length,
              label: 'AI 正在撰写要输入的内容…'
            })
            const text = await this.writeWithAI(
              { prompt: step.prompt, screenshot: step.screenshot },
              flow
            )
            if (this.cancelled) return
            if (text) {
              this.deps.onState({
                running: true,
                round,
                totalRounds,
                step: index + 1,
                totalSteps: steps.length,
                label: '正在输入文字…'
              })
              await this.type(text)
              if (step.pressEnter) {
                await sleep(80)
                await this.pressEnter()
              }
            }
          }
          await sleep(80)
        }
      }
    } finally {
      this.running = false
    }
  }

  /**
   * Executes a universal (node graph) flow.
   *
   * - Nodes without incoming edges start a round.
   * - Cycles are allowed: traversal follows edges, guarded by MAX_GRAPH_STEPS.
   * - AI judge nodes follow only the output port of the chosen result.
   * - Parallel nodes run branch ports concurrently and continue on "done".
   */
  async runGraph(flow: ToolFlow, repeat: number): Promise<void> {
    if (this.running) throw new Error('已有操作流正在执行')
    const nodes = flow.graph?.nodes ?? []
    if (nodes.length === 0) throw new Error('请先添加至少一个节点')
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const outgoing = new Map<string, UniversalEdge[]>()
    const incoming = new Set<string>()
    for (const edge of flow.graph?.edges ?? []) {
      if (!byId.has(edge.from) || !byId.has(edge.to)) continue
      const list = outgoing.get(edge.from) ?? []
      list.push(edge)
      outgoing.set(edge.from, list)
      incoming.add(edge.to)
    }
    const ordered = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x)
    const roots = ordered.filter((node) => !incoming.has(node.id))
    // A fully cyclic graph (every node has an incoming edge) still needs an
    // entry point; start from the top-left node so "倒回" flows can run.
    if (roots.length === 0) roots.push(ordered[0])

    const totalRounds = Math.min(MAX_REPEAT, Math.max(1, Math.round(repeat || 1)))
    const autoApproved = new Set<string>()
    this.running = true
    this.cancelled = false
    this.aborted = false
    this.controlLocked = false
    this.conflictPolicy = null
    try {
      for (let round = 1; round <= totalRounds; round += 1) {
        const ctx: GraphContext = {
          flow,
          round,
          totalRounds,
          autoApproved,
          shared: { steps: 0, started: false }
        }
        for (const root of roots) {
          if (this.cancelled || this.aborted) break
          await this.walk(root, byId, outgoing, ctx)
        }
      }
    } finally {
      this.running = false
      this.controlLocked = false
      this.conflictPolicy = null
    }
  }

  private async walk(
    node: UniversalNode,
    byId: Map<string, UniversalNode>,
    outgoing: Map<string, UniversalEdge[]>,
    ctx: GraphContext
  ): Promise<void> {
    if (this.cancelled || this.aborted) return
    ctx.shared.steps += 1
    if (ctx.shared.steps > MAX_GRAPH_STEPS) {
      throw new Error(`执行步数超过 ${MAX_GRAPH_STEPS}，可能是循环没有出口`)
    }
    const wait = ctx.shared.started
      ? Math.max(0, node.delayMs)
      : Math.max(300, node.delayMs)
    ctx.shared.started = true
    if (wait > 0) await this.wait(wait)
    if (this.cancelled || this.aborted) return

    const prefix = ctx.branch ? `[${ctx.branch}] ` : ''
    const totalSteps = Math.max(byId.size, ctx.shared.steps)
    this.deps.onState({
      running: true,
      round: ctx.round,
      totalRounds: ctx.totalRounds,
      step: ctx.shared.steps,
      totalSteps,
      label: `${prefix}${nodeLabel(node)}`
    })
    const report = (label: string): void => {
      this.deps.onState({
        running: true,
        round: ctx.round,
        totalRounds: ctx.totalRounds,
        step: ctx.shared.steps,
        totalSteps,
        label: `${prefix}${label}`
      })
    }

    const result = await this.executeGraphNode(node, ctx, report)
    if (this.cancelled || this.aborted) return

    const edges = outgoing.get(node.id) ?? []
    if (node.kind === 'parallel') {
      await this.executeParallel(node, edges, byId, outgoing, ctx, report)
      return
    }
    const selected =
      result.port === undefined
        ? edges
        : result.port === 'changed'
          ? // Plain edges are accepted as the change output for hand-made graphs.
            edges.filter((edge) => !edge.port || edge.port === 'changed')
          : edges.filter((edge) => (edge.port ?? '') === result.port)
    for (const edge of selected) {
      if (this.cancelled || this.aborted) return
      const child = byId.get(edge.to)
      if (child) await this.walk(child, byId, outgoing, ctx)
    }
  }

  private async executeParallel(
    node: UniversalNode,
    edges: UniversalEdge[],
    byId: Map<string, UniversalNode>,
    outgoing: Map<string, UniversalEdge[]>,
    ctx: GraphContext,
    report: (label: string) => void
  ): Promise<void> {
    const count = Math.max(2, Math.min(6, Math.round(node.parallelCount ?? 2)))
    const branches: UniversalEdge[][] = Array.from({ length: count }, (_, index) =>
      edges.filter((edge) => edge.port === `b${index}`)
    )
    if (branches.every((branch) => branch.length === 0)) {
      // Flows saved before branch ports existed: treat all plain edges as one branch.
      const legacy = edges.filter((edge) => !edge.port)
      if (legacy.length > 0) branches[0] = legacy
    }
    const active = branches
      .map((list, index) => ({ list, index }))
      .filter((item) => item.list.length > 0)
    if (active.length === 0) return

    const previousPolicy = this.conflictPolicy
    this.conflictPolicy = node.conflictPolicy ?? 'queue'
    report(`并行启动 ${active.length} 个分支…`)
    try {
      const results = await Promise.allSettled(
        active.map(async ({ list, index }) => {
          const branchCtx: GraphContext = { ...ctx, branch: `分支 ${index + 1}` }
          for (const edge of list) {
            if (this.cancelled || this.aborted) return
            const child = byId.get(edge.to)
            if (child) await this.walk(child, byId, outgoing, branchCtx)
          }
        })
      )
      const failure = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected'
      )
      if (failure) {
        this.aborted = true
        throw failure.reason
      }
      for (const edge of edges.filter((item) => item.port === 'done')) {
        if (this.cancelled || this.aborted) return
        const child = byId.get(edge.to)
        if (child) await this.walk(child, byId, outgoing, ctx)
      }
    } finally {
      this.conflictPolicy = previousPolicy
    }
  }

  private async executeGraphNode(
    node: UniversalNode,
    ctx: GraphContext,
    report: (label: string) => void
  ): Promise<{ port?: string }> {
    if (node.kind === 'key') {
      await this.withControl(report, nodeLabel(node), async () => {
        const result = await this.input.run({ type: 'key', keys: node.keys || 'enter' })
        if (result.text.startsWith('输入操作失败')) throw new Error(result.text)
      })
      return {}
    }
    if (node.kind === 'type') {
      if (!node.text) return {}
      await this.withControl(report, '输入文字', async () => {
        report('正在输入文字…')
        await this.type(node.text as string)
        if (node.pressEnter) {
          await this.wait(60)
          await this.pressEnter()
        }
      })
      return {}
    }
    if (node.kind === 'mouse') {
      const from = node.from ?? { x: 0.5, y: 0.5 }
      const button = node.button ?? 'left'
      await this.withControl(report, nodeLabel(node), async () => {
        if (node.mouseAction === 'drag') {
          const to = node.to ?? { x: from.x + 0.1, y: from.y }
          const result = await this.input.run({
            type: 'drag',
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            button,
            durationMs: node.holdMs ?? 500
          })
          if (result.text.startsWith('输入操作失败')) throw new Error(result.text)
        } else {
          const result = await this.input.run({
            type: 'click',
            x: from.x,
            y: from.y,
            button,
            clicks: node.mouseAction === 'double' ? 2 : 1
          })
          if (result.text.startsWith('输入操作失败')) throw new Error(result.text)
        }
      })
      return {}
    }
    if (node.kind === 'aiWrite') {
      report('AI 正在撰写要输入的内容…')
      const text = await this.writeWithAI(
        { prompt: node.prompt, screenshot: node.screenshot },
        ctx.flow
      )
      if (this.cancelled || this.aborted) return {}
      if (text) {
        await this.withControl(report, '输入文字', async () => {
          report('正在输入文字…')
          await this.type(text)
          if (node.pressEnter) {
            await this.wait(80)
            await this.pressEnter()
          }
        })
      }
      return {}
    }
    if (node.kind === 'diffWatch') {
      const port = await this.watchRegion(node, report)
      return port ? { port } : {}
    }
    if (node.kind === 'aiJudge') {
      const results = node.judgeResults ?? []
      if (results.length === 0) throw new Error('请先为 AI 判断节点添加至少一个结果')
      report('AI 正在判断…')
      const target =
        node.screenshot === false
          ? null
          : await this.captureForNode(node, node.target?.mode ?? 'screen', report)
      const targetRequest = this.targetForNode(node, node.target?.mode ?? 'screen')
      const tools = this.toolsForNode(node, true)
      const userText = `【AI 判断】${this.judgePrompt(node.prompt, results)}`
      const finalText = await this.runAiAgent({
        ctx,
        report,
        systemPrompt: AI_JUDGE_SYSTEM_PROMPT,
        userText,
        target,
        targetRequest,
        tools
      })
      const choice = parseJudgeResult(finalText, results)
      report(`AI 判断：${choice.name}`)
      return { port: choice.id }
    }
    if (node.kind === 'windowAi' || node.kind === 'regionAi') {
      report('AI 正在读取目标…')
      const target = await this.captureForNode(
        node,
        node.kind === 'windowAi' ? 'window' : 'region',
        report
      )
      if (!target) throw new Error('无法读取目标画面')
      const targetRequest = this.targetForNode(
        node,
        node.kind === 'windowAi' ? 'window' : 'region'
      )
      const tools = this.toolsForNode(node)
      const prompt = node.prompt?.trim() || '观察目标画面并完成当前任务。'
      const finalText = await this.runAiAgent({
        ctx,
        report,
        systemPrompt: `${AI_TOOL_SYSTEM_PROMPT}\n\n${AI_TARGET_NOTE}`,
        userText: `【AI 操作】${prompt}`,
        target,
        targetRequest,
        tools
      })
      report(`AI 完成：${finalText.slice(0, 48)}`)
      return {}
    }
    report('AI 正在选择工具…')
    const target =
      node.screenshot === false ? null : await this.captureForNode(node, 'screen', report)
    const tools = this.toolsForNode(node)
    const finalText = await this.runAiAgent({
      ctx,
      report,
      systemPrompt: AI_TOOL_SYSTEM_PROMPT,
      userText: `【AI 操作】${node.prompt?.trim() || '完成当前任务。'}`,
      target,
      targetRequest: this.targetForNode(node, 'screen'),
      tools
    })
    report(`AI 完成：${finalText.slice(0, 48)}`)
    return {}
  }

  /**
   * Serializes mouse/keyboard/tool actions between parallel branches.
   * 'queue' waits for the other branch, 'abort' fails the run, 'skip' drops
   * this action and lets the branch continue.
   */
  private async withControl<T>(
    report: (label: string) => void,
    label: string,
    action: () => Promise<T>
  ): Promise<T | typeof SKIPPED> {
    await this.gate()
    if (this.cancelled || this.aborted) return SKIPPED
    if (!this.conflictPolicy) return action()
    if (this.controlLocked) {
      if (this.conflictPolicy === 'abort') {
        throw new Error(`并行冲突：${label} 正在被另一个分支使用`)
      }
      if (this.conflictPolicy === 'skip') {
        report(`并行冲突，已跳过：${label}`)
        return SKIPPED
      }
      while (this.controlLocked && !this.cancelled && !this.aborted) {
        await sleep(30)
      }
    }
    if (this.cancelled || this.aborted) return SKIPPED
    this.controlLocked = true
    try {
      return await action()
    } finally {
      this.controlLocked = false
    }
  }

  private targetForNode(
    node: UniversalNode,
    fallbackMode: 'screen' | 'window' | 'region'
  ): FlowTarget {
    const mode: FlowTarget['mode'] =
      node.kind === 'windowAi'
        ? 'window'
        : node.kind === 'regionAi' || node.kind === 'diffWatch'
          ? 'region'
          : (node.target?.mode ?? fallbackMode)
    return { ...(node.target ?? {}), mode }
  }

  private async captureForNode(
    node: UniversalNode,
    fallbackMode: 'screen' | 'window' | 'region',
    report: (label: string) => void
  ): Promise<CapturedTarget | null> {
    const capture = this.deps.captureTarget
    if (!capture) {
      if (fallbackMode === 'screen') return null
      throw new Error('画面捕捉服务不可用')
    }
    const target = this.targetForNode(node, fallbackMode)
    const label = target.mode === 'window' ? '窗口' : target.mode === 'region' ? '区域' : '屏幕'
    await this.gate()
    if (this.isCancelled()) return null
    report(`正在读取${label}画面…`)
    try {
      return await capture(target)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`读取${label}画面失败：${detail}`)
    }
  }

  private toolsForNode(node: UniversalNode, allowEmpty = false): OpenAITool[] {
    const bridge = this.deps.tools
    if (!bridge) return []
    const allTools = [...bridge.getBuiltinTools(), ...bridge.getTools()]
    const allowedNames = node.toolNames?.length ? new Set(node.toolNames) : null
    const tools = allowedNames
      ? allTools.filter((tool) => allowedNames.has(tool.function.name))
      : allTools
    if (allowedNames && tools.length === 0 && !allowEmpty) {
      throw new Error('所选工具当前不可用，请重新选择')
    }
    return tools
  }

  /** Polls a screen region until its pixels change, then follows "changed". */
  private async watchRegion(
    node: UniversalNode,
    report: (label: string) => void
  ): Promise<string> {
    const capture = this.deps.captureTarget
    if (!capture) throw new Error('差异观察需要画面捕捉服务')
    const region = node.target?.region ?? DEFAULT_WATCH_REGION
    const target: FlowTarget = { mode: 'region', region }
    const pollMs = Math.max(100, Math.min(60_000, Math.round(node.pollMs ?? 800)))
    const threshold = Math.max(0.01, Math.min(100, node.changeThreshold ?? 0.5))
    let baseline: Buffer | null = null
    report('差异观察：正在读取初始画面…')
    while (!this.cancelled && !this.aborted) {
      await this.gate()
      if (this.isCancelled()) return ''
      let frame: CapturedTarget
      try {
        frame = await capture(target)
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        throw new Error(`差异观察读取画面失败：${detail}`)
      }
      if (!frame.bitmap) throw new Error('差异观察无法读取画面像素')
      if (!baseline) {
        baseline = frame.bitmap
        report('差异观察：等待区域发生变化…')
      } else {
        const ratio = changedPixelRatio(baseline, frame.bitmap) * 100
        if (ratio >= threshold) {
          report(`差异观察：检测到变化（${ratio.toFixed(2)}%）`)
          return 'changed'
        }
        report(`差异观察：未变化，继续等待（${ratio.toFixed(2)}% / ${threshold}%）`)
      }
      await this.wait(pollMs)
    }
    return ''
  }

  private judgePrompt(prompt: string | undefined, results: JudgeResult[]): string {
    const lines = [
      `任务：${prompt?.trim() || '根据当前情况判断应该走哪条分支。'}`,
      '可选结果：'
    ]
    for (const result of results) {
      lines.push(
        `- ${result.id}：${result.name}${result.condition.trim() ? ` — ${result.condition.trim()}` : ''}`
      )
    }
    lines.push('请选择最符合的一个结果，只输出指定的 JSON。')
    return lines.join('\n')
  }

  private async wait(ms: number): Promise<void> {
    const end = Date.now() + ms
    while (!this.cancelled && !this.aborted && Date.now() < end) {
      await sleep(Math.min(120, Math.max(10, end - Date.now())))
    }
  }

  private resolveConversation(flow: ToolFlow): Conversation {
    const existing = flow.conversationId
      ? this.deps.conversations.get(flow.conversationId)
      : null
    if (existing) return existing
    const created = this.deps.conversations.create()
    flow.conversationId = created.id
    return created
  }

  private saveConversation(conversation: Conversation): void {
    conversation.updatedAt = Date.now()
    this.deps.conversations.save(conversation)
    this.deps.notifyConversations?.()
  }

  private async click(step: ToolFlowStep): Promise<void> {
    await this.gate()
    if (this.isCancelled()) return
    const result = await this.input.run({ type: 'click', x: step.x, y: step.y })
    if (result.text.startsWith('输入操作失败')) throw new Error(result.text)
  }

  private async type(text: string): Promise<void> {
    await this.gate()
    if (this.isCancelled()) return
    const result = await this.input.run({ type: 'type', text })
    if (result.text.startsWith('输入操作失败')) throw new Error(result.text)
  }

  private async pressEnter(): Promise<void> {
    await this.gate()
    if (this.isCancelled()) return
    const result = await this.input.run({ type: 'key', keys: 'enter' })
    if (result.text.startsWith('输入操作失败')) throw new Error(result.text)
  }

  private async writeWithAI(
    config: { prompt?: string; screenshot?: boolean },
    flow: ToolFlow
  ): Promise<string> {
    const profile = this.deps.getProfile()
    if (!profile || !profile.model.trim() || !profile.baseUrl.trim()) {
      throw new Error('请先在设置中配置可用的模型')
    }
    const prompt = config.prompt?.trim() || '根据当前屏幕内容，写出应该输入到光标位置的文字。'
    const conversation = this.resolveConversation(flow)
    const userText = `【输入框操作】${prompt}`
    const userMessage: ChatMessage = {
      id: randomUUID(),
      role: 'user',
      content: userText,
      createdAt: Date.now()
    }
    if (conversation.messages.length === 0 || conversation.title === '新会话') {
      conversation.title = deriveTitle(prompt)
    }
    conversation.messages.push(userMessage)
    conversation.history.push({ role: 'user', content: userText })
    this.saveConversation(conversation)
    this.deps.emitChat?.({
      type: 'user',
      conversationId: conversation.id,
      message: userMessage
    })

    const assistantId = randomUUID()
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now()
    }
    this.deps.emitChat?.({
      type: 'assistant-start',
      conversationId: conversation.id,
      messageId: assistantId
    })

    const capture = this.deps.captureScreen ?? capturePrimaryScreen
    await this.gate()
    if (this.isCancelled()) return ''
    const image = config.screenshot !== false ? await capture() : null
    const userParts: LLMContentPart[] = [{ type: 'text', text: userText }]
    if (image) {
      userParts.push({
        type: 'image_url',
        image_url: {
          url: `data:${image.mimeType};base64,${image.data}`,
          detail: 'auto'
        }
      })
    }
    const history = conversation.history.slice(0, -1)
    const systemPrompt = [profile.systemPrompt.trim(), AI_SYSTEM_PROMPT]
      .filter(Boolean)
      .join('\n\n')

    let produced = false
    const request = async (withImage: boolean): Promise<string> => {
      const messages: LLMMessage[] = [
        { role: 'system', content: systemPrompt },
        ...history,
        { role: 'user', content: withImage ? userParts : userText }
      ]
      let text = ''
      for await (const chunk of this.deps.streamChat({
        profile,
        messages,
        tools: [],
        reasoningEffort: 'low',
        signal: AbortSignal.timeout(AI_TIMEOUT_MS)
      })) {
        if (this.cancelled) return text
        if (chunk.content) {
          produced = true
          text += chunk.content
          this.deps.emitChat?.({
            type: 'assistant-delta',
            conversationId: conversation.id,
            messageId: assistantId,
            delta: chunk.content
          })
        }
      }
      return text
    }

    let raw = ''
    try {
      try {
        raw = await request(Boolean(image))
      } catch (error) {
        // Some text-only models reject image input outright.
        if (!image || produced) throw error
        raw = await request(false)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      assistantMessage.error = message
      conversation.messages.push(assistantMessage)
      this.saveConversation(conversation)
      this.deps.emitChat?.({
        type: 'assistant-done',
        conversationId: conversation.id,
        message: assistantMessage
      })
      throw error
    }

    if (this.cancelled) {
      assistantMessage.content = '（已停止）'
      assistantMessage.aborted = true
      conversation.messages.push(assistantMessage)
      this.saveConversation(conversation)
      this.deps.emitChat?.({
        type: 'assistant-done',
        conversationId: conversation.id,
        message: assistantMessage
      })
      return ''
    }

    const text = cleanModelText(raw)
    assistantMessage.content = text
    conversation.messages.push(assistantMessage)
    conversation.history.push({ role: 'assistant', content: text })
    this.saveConversation(conversation)
    this.deps.emitChat?.({
      type: 'assistant-done',
      conversationId: conversation.id,
      message: assistantMessage
    })
    return text
  }

  /** Runs an AI node that may call a selected subset of QxAI's tools. */
  private async runAiAgent(params: {
    ctx: GraphContext
    report: (label: string) => void
    systemPrompt: string
    userText: string
    target: CapturedTarget | null
    targetRequest?: FlowTarget
    tools: OpenAITool[]
  }): Promise<string> {
    const bridge = this.deps.tools
    const profile = this.deps.getProfile()
    if (!profile || !profile.model.trim() || !profile.baseUrl.trim()) {
      throw new Error('请先在设置中配置可用的模型')
    }
    const flow = params.ctx.flow
    const conversation = flow.conversationId ? this.resolveConversation(flow) : null
    const titleText = params.userText.replace(/^【[^】]+】/, '').trim()
    let history: LLMMessage[] = []
    const assistantId = randomUUID()
    if (conversation) {
      if (conversation.messages.length === 0 || conversation.title === '新会话') {
        conversation.title = deriveTitle(titleText || 'AI 操作')
      }
      const userMessage: ChatMessage = {
        id: randomUUID(),
        role: 'user',
        content: params.userText,
        createdAt: Date.now()
      }
      conversation.messages.push(userMessage)
      conversation.history.push({ role: 'user', content: params.userText })
      history = conversation.history.slice(0, -1)
      this.saveConversation(conversation)
      this.deps.emitChat?.({
        type: 'user',
        conversationId: conversation.id,
        message: userMessage
      })
      this.deps.emitChat?.({
        type: 'assistant-start',
        conversationId: conversation.id,
        messageId: assistantId
      })
    }

    const systemPrompt = [profile.systemPrompt.trim(), params.systemPrompt]
      .filter(Boolean)
      .join('\n\n')
    const imagePart: LLMContentPart | null = params.target?.image
      ? {
          type: 'image_url',
          image_url: {
            url: `data:${params.target.image.mimeType};base64,${params.target.image.data}`,
            detail: 'auto'
          }
        }
      : null
    let imageAllowed = Boolean(imagePart)
    const userContent = (withImage: boolean): LLMContentPart[] | string =>
      withImage && imagePart ? [{ type: 'text', text: params.userText }, imagePart] : params.userText
    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history,
      { role: 'user', content: userContent(imageAllowed) }
    ]
    const logs: string[] = []
    let finalText = ''

    try {
      for (let step = 0; step < AI_TOOL_MAX_STEPS; step += 1) {
        if (this.cancelled || this.aborted) break
        let text = ''
        let gotAny = false
        let failure: unknown = null
        const toolAcc = new Map<number, { id: string; name: string; args: string }>()
        for (let attempt = 0; attempt < 2; attempt += 1) {
          text = ''
          gotAny = false
          toolAcc.clear()
          try {
            for await (const chunk of this.deps.streamChat({
              profile,
              messages,
              tools: params.tools.length > 0 ? params.tools : undefined,
              reasoningEffort: 'low',
              signal: AbortSignal.timeout(AI_TIMEOUT_MS)
            })) {
              if (this.cancelled || this.aborted) break
              if (chunk.content) {
                text += chunk.content
                gotAny = true
              }
              for (const delta of chunk.toolCallDeltas ?? []) {
                const acc = toolAcc.get(delta.index) ?? { id: '', name: '', args: '' }
                if (delta.id) acc.id = delta.id
                if (delta.name) acc.name = delta.name
                if (delta.argumentsDelta) acc.args += delta.argumentsDelta
                toolAcc.set(delta.index, acc)
                gotAny = true
              }
            }
            failure = null
            break
          } catch (error) {
            failure = error
            // Text-only models can reject image input; retry once without it.
            if (imageAllowed && !gotAny && attempt === 0) {
              imageAllowed = false
              messages[messages.length - 1] = { role: 'user', content: params.userText }
              continue
            }
            break
          }
        }
        if (failure) throw failure
        if (this.cancelled || this.aborted) break

        const calls: LLMToolCall[] = [...toolAcc.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, acc]) => ({
            id: acc.id || `call_${randomUUID()}`,
            type: 'function' as const,
            function: { name: acc.name, arguments: acc.args || '{}' }
          }))
        if (calls.length === 0) {
          finalText = cleanModelText(text)
          break
        }

        messages.push({
          role: 'assistant',
          content: text || null,
          tool_calls: calls
        })
        const images: ToolImage[] = []
        for (const call of calls) {
          if (this.cancelled || this.aborted) break
          const name = call.function.name
          let args: Record<string, unknown>
          try {
            const parsed: unknown = JSON.parse(call.function.arguments || '{}')
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              throw new Error('参数必须是 JSON 对象')
            }
            args = parsed as Record<string, unknown>
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error)
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: `工具参数解析失败：${detail}`
            })
            logs.push(`${toolLabel(name)} ✗`)
            continue
          }
          const mappedArgs = this.mapTargetArgs(name, args, params.target)
          const label = toolLabel(name)
          if (
            params.target &&
            params.target.mode !== 'screen' &&
            (name === 'agent_capture_screen' || name === 'agent_capture_window')
          ) {
            // Keep the model looking at the same target image its coordinates
            // are relative to. Re-capture so it can verify its own actions.
            let image = params.target.image
            if (params.targetRequest && this.deps.captureTarget) {
              try {
                image = (await this.deps.captureTarget(params.targetRequest)).image
              } catch {
                // Fall back to the image captured before the AI started.
              }
            }
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: `已提供目标${params.target.mode === 'window' ? '窗口' : '区域'}截图。坐标仍然相对于这张截图（左上 0,0，右下 1,1）。`
            })
            images.push(image)
            logs.push(`${label} ✓（目标截图）`)
            continue
          }
          params.report(`AI 正在调用 ${label}…`)
          let decision: FlowApprovalDecision = 'allow'
          if (bridge) {
            const auto =
              (bridge.isBuiltinTool(name) && bridge.isAutoApprovedTool(name)) ||
              params.ctx.autoApproved.has(name)
            if (!auto) {
              decision = await bridge.requestApproval({
                id: randomUUID(),
                toolName: name,
                displayName: label,
                args: mappedArgs
              })
              if (decision === 'always') params.ctx.autoApproved.add(name)
            }
          }
          if (decision === 'deny') {
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: '用户拒绝执行该工具。'
            })
            logs.push(`${label}（已拒绝）`)
            continue
          }
          if (!bridge) {
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: '工具服务不可用。'
            })
            logs.push(`${label} ✗`)
            continue
          }
          try {
            const outcome = await this.withControl(params.report, `调用 ${label}`, async () => {
              const timeout = resolveNumber(bridge.toolTimeoutMs)
              const signal = AbortSignal.timeout(timeout)
              const raw = bridge.isBuiltinTool(name)
                ? await bridge.callBuiltinTool(name, mappedArgs, signal)
                : await bridge.callTool(name, mappedArgs, signal)
              return typeof raw === 'string' ? { text: raw } : raw
            })
            if (outcome === SKIPPED) {
              messages.push({
                role: 'tool',
                tool_call_id: call.id,
                content: '并行冲突，该工具调用已跳过。'
              })
              logs.push(`${label}（并行跳过）`)
              continue
            }
            const content = truncateText(
              outcome.text || '（工具未返回内容）',
              resolveNumber(bridge.maxToolResultChars)
            )
            messages.push({ role: 'tool', tool_call_id: call.id, content })
            if (outcome.images?.length) {
              images.push(...outcome.images.filter((image) => image.data).slice(0, 2))
            }
            logs.push(`${label} ✓`)
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error)
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: `工具执行失败：${detail}`
            })
            logs.push(`${label} ✗`)
          }
        }
        if (images.length > 0) {
          const parts: LLMContentPart[] = [
            { type: 'text', text: '以下是工具返回的图片，请查看后继续。' }
          ]
          for (const image of images.slice(0, 3)) {
            parts.push({
              type: 'image_url',
              image_url: {
                url: `data:${image.mimeType};base64,${image.data}`,
                detail: 'auto'
              }
            })
          }
          messages.push({ role: 'user', content: parts })
        }
        if (this.cancelled || this.aborted) break
      }
    } catch (error) {
      if (conversation) {
        const message = error instanceof Error ? error.message : String(error)
        const failed: ChatMessage = {
          id: assistantId,
          role: 'assistant',
          content: '',
          createdAt: Date.now(),
          error: message
        }
        conversation.messages.push(failed)
        this.saveConversation(conversation)
        this.deps.emitChat?.({
          type: 'assistant-done',
          conversationId: conversation.id,
          message: failed
        })
      }
      throw error
    }

    const summary =
      finalText.trim() ||
      (logs.length > 0 ? `已执行：${logs.join('、')}` : 'AI 操作完成。')
    if (conversation) {
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: summary,
        createdAt: Date.now()
      }
      conversation.messages.push(assistantMessage)
      conversation.history.push({ role: 'assistant', content: summary })
      this.saveConversation(conversation)
      this.deps.emitChat?.({
        type: 'assistant-done',
        conversationId: conversation.id,
        message: assistantMessage
      })
    }
    return finalText
  }

  /**
   * Converts coordinates that are relative to a target window/region image
   * into the full-screen 0..1 coordinates used by QxAI's input tools.
   */
  private mapTargetArgs(
    name: string,
    args: Record<string, unknown>,
    target: CapturedTarget | null
  ): Record<string, unknown> {
    if (!target || target.mode === 'screen') return args
    const { rect, screenWidth, screenHeight } = target
    if (screenWidth <= 0 || screenHeight <= 0 || rect.width <= 0 || rect.height <= 0) return args
    const mapped = { ...args }
    const convert = (value: unknown, origin: number, size: number, total: number): number | null => {
      const number = Number(value)
      if (!Number.isFinite(number)) return null
      const relative = Math.min(1, Math.max(0, number))
      return Math.min(1, Math.max(0, (origin + relative * size) / total))
    }
    if (name === 'agent_click') {
      const x = convert(args.x, rect.x, rect.width, screenWidth)
      const y = convert(args.y, rect.y, rect.height, screenHeight)
      if (x !== null) mapped.x = x
      if (y !== null) mapped.y = y
    } else if (name === 'agent_drag') {
      const pairs: [string, number, number][] = [
        ['fromX', rect.x, rect.width],
        ['fromY', rect.y, rect.height],
        ['toX', rect.x, rect.width],
        ['toY', rect.y, rect.height]
      ]
      for (const [key, origin, size] of pairs) {
        const value = convert(args[key], origin, size, key.endsWith('X') ? screenWidth : screenHeight)
        if (value !== null) mapped[key] = value
      }
    } else if (name === 'agent_scroll' && args.x !== undefined && args.y !== undefined) {
      const x = convert(args.x, rect.x, rect.width, screenWidth)
      const y = convert(args.y, rect.y, rect.height, screenHeight)
      if (x !== null) mapped.x = x
      if (y !== null) mapped.y = y
    }
    return mapped
  }
}

function parseJudgeResult(text: string, results: JudgeResult[]): JudgeResult {
  const cleaned = cleanModelText(text)
  let id = ''
  try {
    const parsed: unknown = JSON.parse(cleaned)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const value = (parsed as Record<string, unknown>).result
      if (typeof value === 'string') id = value.trim()
    }
  } catch {
    // Fall through to the regex below for models that wrap the JSON in text.
  }
  if (!id) {
    const match = /"result"\s*:\s*"([^"]+)"/.exec(cleaned)
    if (match) id = match[1].trim()
  }
  const byId = results.find((result) => result.id === id)
  if (byId) return byId
  const byName = results.find((result) => result.name === id || result.name === cleaned.trim())
  if (byName) return byName
  throw new Error(`AI 未返回有效判断结果：${cleaned.slice(0, 120) || '（空）'}`)
}
