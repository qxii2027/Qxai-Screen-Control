import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  FlowTarget,
  FlowTargetMode,
  GraphPoint,
  GraphRect,
  JudgeResult,
  ParallelConflictPolicy,
  ToolFlow,
  ToolFlowKind,
  ToolFlowStep,
  UniversalEdge,
  UniversalGraph,
  UniversalNode,
  UniversalNodeKind
} from '@shared/types'

const MAX_STEPS = 60
const MAX_NAME = 80
const MAX_PROMPT = 4000
const MAX_REPEAT = 100
const MAX_NODES = 120
const MAX_EDGES = 320
const MAX_JUDGE_RESULTS = 8
const MAX_PORT = 64

const NODE_KINDS = new Set<UniversalNodeKind>([
  'key',
  'type',
  'mouse',
  'aiWrite',
  'aiTool',
  'aiJudge',
  'windowAi',
  'regionAi',
  'diffWatch',
  'parallel'
])

const TARGET_MODES = new Set<FlowTargetMode>(['screen', 'window', 'region'])
const CONFLICT_POLICIES = new Set<ParallelConflictPolicy>(['queue', 'abort', 'skip'])

const DEFAULT_REGION: GraphRect = { x: 0.25, y: 0.25, width: 0.5, height: 0.4 }

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function normalizePoint(raw: unknown, fallback: GraphPoint): GraphPoint {
  if (!raw || typeof raw !== 'object') return fallback
  const value = raw as Record<string, unknown>
  return {
    x: clampNumber(value.x, 0, 1, fallback.x),
    y: clampNumber(value.y, 0, 1, fallback.y)
  }
}

function normalizeRect(raw: unknown, fallback: GraphRect = DEFAULT_REGION): GraphRect {
  if (!raw || typeof raw !== 'object') return { ...fallback }
  const value = raw as Record<string, unknown>
  const x = clampNumber(value.x, 0, 1, fallback.x)
  const y = clampNumber(value.y, 0, 1, fallback.y)
  const width = clampNumber(value.width, 0.01, 1, fallback.width)
  const height = clampNumber(value.height, 0.01, 1, fallback.height)
  return {
    x,
    y,
    width: Math.min(width, 1 - x),
    height: Math.min(height, 1 - y)
  }
}

function normalizeTarget(raw: unknown, forcedMode?: FlowTargetMode): FlowTarget {
  const value =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>)
  const requested = forcedMode ?? (value.mode as FlowTargetMode)
  const mode: FlowTargetMode = TARGET_MODES.has(requested) ? requested : 'screen'
  const target: FlowTarget = { mode }
  if (mode === 'region') {
    target.region = normalizeRect(value.region)
  }
  if (mode === 'window') {
    target.windowTitle =
      typeof value.windowTitle === 'string' ? value.windowTitle.trim().slice(0, 200) : ''
    const hwnd = Number(value.windowHwnd)
    if (Number.isFinite(hwnd) && hwnd > 0) target.windowHwnd = Math.round(hwnd)
    target.focus = value.focus !== false
  }
  return target
}

function normalizeJudgeResults(raw: unknown): JudgeResult[] {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_JUDGE_RESULTS) : []
  const seen = new Set<string>()
  const results: JudgeResult[] = []
  for (const [index, item] of list.entries()) {
    const value =
      item && typeof item === 'object' ? (item as Record<string, unknown>) : ({} as Record<string, unknown>)
    let id =
      typeof value.id === 'string' && value.id.trim()
        ? value.id.trim().slice(0, MAX_PORT)
        : `result-${index + 1}`
    if (seen.has(id)) id = `${id}-${index + 1}`
    seen.add(id)
    const name =
      typeof value.name === 'string' && value.name.trim()
        ? value.name.trim().slice(0, 40)
        : `结果 ${index + 1}`
    results.push({
      id,
      name,
      condition:
        typeof value.condition === 'string' ? value.condition.slice(0, MAX_PROMPT) : ''
    })
  }
  if (results.length === 0) {
    results.push(
      { id: 'result-1', name: '结果 1', condition: '' },
      { id: 'result-2', name: '结果 2', condition: '' }
    )
  }
  return results
}

function normalizeUniversalNode(raw: unknown): UniversalNode | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const kind = NODE_KINDS.has(value.kind as UniversalNodeKind)
    ? (value.kind as UniversalNodeKind)
    : 'key'
  const base: UniversalNode = {
    id: typeof value.id === 'string' && value.id ? value.id : randomUUID(),
    kind,
    x: Math.round(clampNumber(value.x, -50_000, 50_000, 80)),
    y: Math.round(clampNumber(value.y, -50_000, 50_000, 120)),
    delayMs: Math.round(clampNumber(value.delayMs, 0, 60_000, 500))
  }
  if (Number.isFinite(Number(value.width)) && Number(value.width) > 0) {
    base.width = Math.round(clampNumber(value.width, 240, 560, 300))
  }
  if (Number.isFinite(Number(value.height)) && Number(value.height) > 0) {
    base.height = Math.round(clampNumber(value.height, 140, 900, 260))
  }
  if (value.collapsed === true) base.collapsed = true
  if (kind === 'key') {
    base.keys = typeof value.keys === 'string' ? value.keys.slice(0, 120) : 'enter'
  } else if (kind === 'type') {
    base.text = typeof value.text === 'string' ? value.text.slice(0, MAX_PROMPT) : ''
    base.pressEnter = value.pressEnter === true
  } else if (kind === 'mouse') {
    base.button = value.button === 'right' ? 'right' : 'left'
    base.mouseAction =
      value.mouseAction === 'double' || value.mouseAction === 'drag'
        ? value.mouseAction
        : 'click'
    base.from = normalizePoint(value.from, { x: 0.5, y: 0.5 })
    base.to = normalizePoint(value.to, { x: 0.6, y: 0.6 })
    base.holdMs = Math.round(clampNumber(value.holdMs, 0, 30_000, 500))
  } else if (kind === 'aiWrite') {
    base.prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, MAX_PROMPT) : ''
    base.screenshot = value.screenshot !== false
    base.pressEnter = value.pressEnter === true
  } else if (kind === 'parallel') {
    base.parallelCount = Math.round(clampNumber(value.parallelCount, 2, 6, 2))
    base.conflictPolicy = CONFLICT_POLICIES.has(value.conflictPolicy as ParallelConflictPolicy)
      ? (value.conflictPolicy as ParallelConflictPolicy)
      : 'queue'
  } else if (kind === 'diffWatch') {
    base.target = normalizeTarget(
      {
        mode: 'region',
        region: (value.target as Record<string, unknown> | undefined)?.region ?? value.region
      },
      'region'
    )
    base.pollMs = Math.round(clampNumber(value.pollMs, 250, 60_000, 800))
    base.changeThreshold = clampNumber(value.changeThreshold, 0.05, 100, 0.5)
  } else if (kind === 'aiJudge') {
    base.prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, MAX_PROMPT) : ''
    base.screenshot = value.screenshot !== false
    base.toolNames = normalizeToolNames(value.toolNames)
    base.judgeResults = normalizeJudgeResults(value.judgeResults)
    base.target = normalizeTarget(value.target)
  } else if (kind === 'windowAi') {
    base.prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, MAX_PROMPT) : ''
    base.toolNames = normalizeToolNames(value.toolNames)
    base.target = normalizeTarget(value.target, 'window')
  } else if (kind === 'regionAi') {
    base.prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, MAX_PROMPT) : ''
    base.toolNames = normalizeToolNames(value.toolNames)
    base.target = normalizeTarget(value.target, 'region')
  } else {
    base.prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, MAX_PROMPT) : ''
    base.screenshot = value.screenshot === true
    base.toolNames = normalizeToolNames(value.toolNames)
  }
  return base
}

function normalizeToolNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .map((item) => item.slice(0, 160))
    .slice(0, 50)
}

function normalizeGraph(raw: unknown): UniversalGraph | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const value = raw as Record<string, unknown>
  const nodes = Array.isArray(value.nodes)
    ? value.nodes
        .slice(0, MAX_NODES)
        .map(normalizeUniversalNode)
        .filter((node): node is UniversalNode => node !== null)
    : []
  const ids = new Set(nodes.map((node) => node.id))
  const edges: UniversalEdge[] = []
  const seen = new Set<string>()
  if (Array.isArray(value.edges)) {
    for (const item of value.edges.slice(0, MAX_EDGES)) {
      if (!item || typeof item !== 'object') continue
      const edge = item as Record<string, unknown>
      const from = typeof edge.from === 'string' ? edge.from : ''
      const to = typeof edge.to === 'string' ? edge.to : ''
      if (!ids.has(from) || !ids.has(to) || from === to) continue
      const port =
        typeof edge.port === 'string' && edge.port.trim()
          ? edge.port.trim().slice(0, MAX_PORT)
          : undefined
      const key = `${from}->${to}->${port ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({
        id: typeof edge.id === 'string' && edge.id ? edge.id : randomUUID(),
        from,
        to,
        ...(port ? { port } : {})
      })
    }
  }
  const rawViewport =
    value.viewport && typeof value.viewport === 'object'
      ? (value.viewport as Record<string, unknown>)
      : null
  return {
    nodes,
    edges,
    ...(rawViewport
      ? {
          viewport: {
            x: Math.round(clampNumber(rawViewport.x, -100_000, 100_000, 0)),
            y: Math.round(clampNumber(rawViewport.y, -100_000, 100_000, 0)),
            zoom: clampNumber(rawViewport.zoom, 0.4, 1.8, 1)
          }
        }
      : {})
  }
}

function normalizeStep(raw: unknown): ToolFlowStep | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const kind = value.kind === 'ai' ? 'ai' : 'click'
  const prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, MAX_PROMPT) : ''
  return {
    id: typeof value.id === 'string' && value.id ? value.id : randomUUID(),
    kind,
    x: clampNumber(value.x, 0, 1, 0.5),
    y: clampNumber(value.y, 0, 1, 0.5),
    delayMs: Math.round(clampNumber(value.delayMs, 0, 60_000, 500)),
    ...(kind === 'ai'
      ? {
          prompt,
          screenshot: value.screenshot !== false,
          pressEnter: value.pressEnter === true
        }
      : {})
  }
}

function normalizeFlow(raw: unknown, index = 0): ToolFlow | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const steps = Array.isArray(value.steps)
    ? value.steps
        .slice(0, MAX_STEPS)
        .map(normalizeStep)
        .filter((step): step is ToolFlowStep => step !== null)
    : []
  const now = Date.now()
  const name =
    typeof value.name === 'string' && value.name.trim()
      ? value.name.trim().slice(0, MAX_NAME)
      : `操作流 ${index + 1}`
  const kind: ToolFlowKind =
    value.kind === 'universal' || (!value.kind && value.graph) ? 'universal' : 'simple'
  const graph = kind === 'universal' ? normalizeGraph(value.graph) : undefined
  return {
    id: typeof value.id === 'string' && value.id ? value.id : randomUUID(),
    name,
    kind,
    steps,
    ...(graph ? { graph } : {}),
    repeat: Math.round(clampNumber(value.repeat, 1, MAX_REPEAT, 1)),
    ...(value.runOnNewDesktop === true ? { runOnNewDesktop: true } : {}),
    ...(typeof value.conversationId === 'string' && value.conversationId
      ? { conversationId: value.conversationId }
      : {}),
    createdAt:
      typeof value.createdAt === 'number' && Number.isFinite(value.createdAt)
        ? value.createdAt
        : now,
    updatedAt:
      typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt)
        ? value.updatedAt
        : now
  }
}

/** Persists saved input-flow tools under the app's user-data directory. */
export class ToolFlowStore {
  private flows: ToolFlow[] | null = null

  constructor(private readonly path: string) {}

  list(): ToolFlow[] {
    return this.load()
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  get(id: string): ToolFlow | null {
    return this.load().find((flow) => flow.id === id) ?? null
  }

  save(flow: ToolFlow): ToolFlow {
    const flows = this.load()
    const normalized = normalizeFlow(flow)
    if (!normalized) throw new Error('操作流格式不正确')
    const index = flows.findIndex((item) => item.id === normalized.id)
    const now = Date.now()
    const newest = flows.reduce((max, item) => Math.max(max, item.updatedAt), 0)
    const updatedAt = Math.max(now, newest + 1)
    const next: ToolFlow = {
      ...normalized,
      name: normalized.name || `操作流 ${flows.length + 1}`,
      createdAt: index >= 0 ? flows[index].createdAt : normalized.createdAt || now,
      updatedAt
    }
    if (index >= 0) flows[index] = next
    else flows.push(next)
    this.persist(flows)
    return next
  }

  remove(id: string): void {
    const flows = this.load().filter((flow) => flow.id !== id)
    this.persist(flows)
  }

  private load(): ToolFlow[] {
    if (this.flows) return this.flows
    if (!existsSync(this.path)) {
      this.flows = []
      return this.flows
    }
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as {
        flows?: unknown
      }
      const raw = Array.isArray(parsed.flows) ? parsed.flows : []
      this.flows = raw
        .map((flow, index) => normalizeFlow(flow, index))
        .filter((flow): flow is ToolFlow => flow !== null)
    } catch {
      this.flows = []
    }
    return this.flows
  }

  private persist(flows: ToolFlow[]): void {
    this.flows = flows
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const temp = `${this.path}.tmp`
      writeFileSync(temp, JSON.stringify({ version: 1, flows }, null, 2), 'utf8')
      renameSync(temp, this.path)
    } catch {
      // Saving is best-effort; the in-memory list still works for this session.
    }
  }
}

export { normalizeFlow, normalizeStep }
