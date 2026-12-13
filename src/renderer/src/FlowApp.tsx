import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ConversationSummary,
  FlowApprovalRequest,
  FlowWindowInfo,
  JudgeResult,
  ToolCatalogEntry,
  ToolFlow,
  ToolsDonePayload,
  ToolsInitPayload,
  ToolsRunState,
  UniversalEdge,
  UniversalGraph,
  UniversalNode,
  UniversalNodeKind
} from '@shared/types'
import { CloseIcon, PlusIcon, TrashIcon } from './components/icons'
import { t as tr, useI18n } from './i18n'

const HEADER_H = 36
const PORT_ROW = 22
const STRIP_PAD = 6
const CARD_MIN_WIDTH = 240
const CARD_MAX_WIDTH = 560
const CARD_MIN_HEIGHT = 140
const CARD_MAX_HEIGHT = 900
const CARD_BODY_MIN = 72
const MAX_NODES = 100
const MAX_REPEAT = 100
const MAX_JUDGE_RESULTS = 8

const CARD_DEFAULT_SIZE: Record<UniversalNodeKind, { width: number; height: number }> = {
  key: { width: 280, height: 160 },
  type: { width: 300, height: 220 },
  mouse: { width: 300, height: 330 },
  aiWrite: { width: 320, height: 260 },
  aiTool: { width: 340, height: 400 },
  aiJudge: { width: 360, height: 520 },
  windowAi: { width: 360, height: 430 },
  regionAi: { width: 340, height: 340 },
  diffWatch: { width: 320, height: 300 },
  parallel: { width: 300, height: 250 }
}

const NODE_META: Record<UniversalNodeKind, { label: string; hint: string }> = {
  key: { label: '键盘按键', hint: '按下任意按键或组合键' },
  type: { label: '输入文字', hint: '用输入法输入一段文字' },
  mouse: { label: '鼠标操作', hint: '左/右键点击、双击或拖动' },
  aiWrite: { label: 'AI 撰写', hint: '让 AI 生成文字并输入' },
  aiTool: { label: 'AI 工具', hint: '让 AI 调用你指定的工具' },
  aiJudge: { label: 'AI 判断', hint: 'AI 判断后选择一个结果，走对应分支' },
  windowAi: { label: '窗口 AI', hint: '对指定窗口截图并让 AI 操作' },
  regionAi: { label: '区域 AI', hint: '在框选的屏幕区域内让 AI 操作' },
  diffWatch: { label: '差异观察', hint: '区域画面变化后继续，否则一直等待' },
  parallel: { label: '并行分支', hint: '同时执行多个分支，并处理操作冲突' }
}

const AI_NODE_KINDS = new Set<UniversalNodeKind>([
  'aiWrite',
  'aiTool',
  'aiJudge',
  'windowAi',
  'regionAi'
])

const DEFAULT_REGION = { x: 0.25, y: 0.25, width: 0.5, height: 0.4 }

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function defaultNode(kind: UniversalNodeKind, x: number, y: number): UniversalNode {
  const size = CARD_DEFAULT_SIZE[kind]
  const base: UniversalNode = {
    id: uid('node'),
    kind,
    x,
    y,
    width: size.width,
    height: size.height,
    collapsed: false,
    delayMs: 500
  }
  if (kind === 'key') return { ...base, keys: 'enter' }
  if (kind === 'type') return { ...base, text: '', pressEnter: false }
  if (kind === 'mouse') {
    return {
      ...base,
      button: 'left',
      mouseAction: 'click',
      from: { x: 0.5, y: 0.5 },
      to: { x: 0.6, y: 0.6 },
      holdMs: 500
    }
  }
  if (kind === 'aiWrite') {
    return { ...base, prompt: '', screenshot: true, pressEnter: false }
  }
  if (kind === 'aiJudge') {
    return {
      ...base,
      prompt: '',
      screenshot: true,
      toolNames: [],
      target: { mode: 'screen' },
      judgeResults: [
        { id: uid('result'), name: tr('结果 {n}', { n: 1 }), condition: '' },
        { id: uid('result'), name: tr('结果 {n}', { n: 2 }), condition: '' }
      ]
    }
  }
  if (kind === 'windowAi') {
    return {
      ...base,
      prompt: '',
      toolNames: [],
      target: { mode: 'window', windowTitle: '', focus: true }
    }
  }
  if (kind === 'regionAi') {
    return {
      ...base,
      prompt: '',
      toolNames: [],
      target: { mode: 'region', region: { ...DEFAULT_REGION } }
    }
  }
  if (kind === 'diffWatch') {
    return {
      ...base,
      delayMs: 0,
      target: { mode: 'region', region: { ...DEFAULT_REGION } },
      pollMs: 800,
      changeThreshold: 0.5
    }
  }
  if (kind === 'parallel') {
    return { ...base, parallelCount: 2, conflictPolicy: 'queue' }
  }
  return { ...base, prompt: '', toolNames: [], screenshot: false }
}

function outputPorts(node: UniversalNode): { id?: string; label: string }[] {
  if (node.kind === 'aiJudge') {
    return (node.judgeResults ?? []).map((result) => ({
      id: result.id,
      label: result.name
    }))
  }
  if (node.kind === 'parallel') {
    const count = Math.max(2, Math.min(6, node.parallelCount ?? 2))
    const ports: { id?: string; label: string }[] = []
    for (let index = 0; index < count; index += 1) {
      ports.push({ id: `b${index}`, label: tr('分支 {n}', { n: index + 1 }) })
    }
    ports.push({ id: 'done', label: tr('全部完成') })
    return ports
  }
  if (node.kind === 'diffWatch') {
    return [{ id: 'changed', label: tr('发生变化') }]
  }
  return [{ label: tr('输出') }]
}

function cardWidth(node: UniversalNode): number {
  return clamp(
    node.width ?? CARD_DEFAULT_SIZE[node.kind]?.width ?? 300,
    CARD_MIN_WIDTH,
    CARD_MAX_WIDTH
  )
}

function cardStripHeight(node: UniversalNode): number {
  return outputPorts(node).length * PORT_ROW + STRIP_PAD * 2
}

function minCardHeight(node: UniversalNode): number {
  return HEADER_H + cardStripHeight(node) + CARD_BODY_MIN
}

function cardHeight(node: UniversalNode): number {
  if (node.collapsed) return HEADER_H + cardStripHeight(node)
  const natural = node.height ?? CARD_DEFAULT_SIZE[node.kind]?.height ?? 260
  return clamp(Math.max(natural, minCardHeight(node)), CARD_MIN_HEIGHT, CARD_MAX_HEIGHT)
}

/** Vertical center of an output port, in graph units. */
function portY(node: UniversalNode, port?: string): number {
  const ports = outputPorts(node)
  const index = Math.max(
    0,
    ports.findIndex((item) => (item.id ?? '') === (port ?? ''))
  )
  const stripTop = cardHeight(node) - cardStripHeight(node)
  return stripTop + STRIP_PAD + index * PORT_ROW + PORT_ROW / 2
}

function nodeSummary(node: UniversalNode): string[] {
  if (node.kind === 'key') return [tr('按键：{key}', { key: node.keys || 'enter' })]
  if (node.kind === 'type') return [node.text ? node.text.slice(0, 90) : tr('（空文字）')]
  if (node.kind === 'mouse') {
    const action =
      node.mouseAction === 'drag'
        ? tr('拖动')
        : node.mouseAction === 'double'
          ? tr('双击')
          : tr('点击')
    const button = node.button === 'right' ? tr('右键') : tr('左键')
    const from = node.from ?? { x: 0.5, y: 0.5 }
    const to = node.to ?? from
    return [
      tr('{button}{action} · {x}%, {y}%', {
        button,
        action,
        x: Math.round(from.x * 100),
        y: Math.round(from.y * 100)
      }),
      ...(node.mouseAction === 'drag'
        ? [
            tr('到 {x}%, {y}% · {ms}ms', {
              x: Math.round(to.x * 100),
              y: Math.round(to.y * 100),
              ms: node.holdMs ?? 500
            })
          ]
        : [])
    ]
  }
  if (node.kind === 'aiWrite') {
    return [node.prompt?.trim() || tr('根据屏幕内容撰写文字')]
  }
  if (node.kind === 'aiJudge') {
    const results = node.judgeResults ?? []
    return [
      node.prompt?.trim() || tr('让 AI 判断应该走哪条分支'),
      tr('{n} 个结果：{names}', {
        n: results.length,
        names: results.map((result) => result.name).join(' / ')
      }),
      node.target?.mode === 'window'
        ? tr('窗口：{title}', { title: node.target.windowTitle || tr('未选择') })
        : node.target?.mode === 'region'
          ? tr('查看选定区域')
          : tr('查看整个屏幕')
    ]
  }
  if (node.kind === 'windowAi') {
    return [
      node.prompt?.trim() || tr('对窗口执行 AI 操作'),
      tr('窗口：{title}', { title: node.target?.windowTitle || tr('未选择') }),
      node.toolNames?.length
        ? tr('指定 {n} 个工具', { n: node.toolNames.length })
        : tr('使用全部工具')
    ]
  }
  if (node.kind === 'regionAi') {
    const region = node.target?.region ?? DEFAULT_REGION
    return [
      node.prompt?.trim() || tr('在区域中执行 AI 操作'),
      tr('区域：{x}%, {y}% · {w}% × {h}%', {
        x: Math.round(region.x * 100),
        y: Math.round(region.y * 100),
        w: Math.round(region.width * 100),
        h: Math.round(region.height * 100)
      }),
      node.toolNames?.length
        ? tr('指定 {n} 个工具', { n: node.toolNames.length })
        : tr('使用全部工具')
    ]
  }
  if (node.kind === 'diffWatch') {
    const region = node.target?.region ?? DEFAULT_REGION
    return [
      tr('区域：{x}%, {y}% · {w}% × {h}%', {
        x: Math.round(region.x * 100),
        y: Math.round(region.y * 100),
        w: Math.round(region.width * 100),
        h: Math.round(region.height * 100)
      }),
      tr('每 {s} 秒检查 · 变化阈值 {t}%', {
        s: ((node.pollMs ?? 800) / 1000).toFixed(1),
        t: node.changeThreshold ?? 0.5
      }),
      tr('变化后继续，未变化一直等待')
    ]
  }
  if (node.kind === 'parallel') {
    const policy =
      node.conflictPolicy === 'abort'
        ? tr('冲突时中断')
        : node.conflictPolicy === 'skip'
          ? tr('冲突时跳过')
          : tr('冲突时排队')
    return [tr('{n} 个并行分支', { n: node.parallelCount ?? 2 }), policy]
  }
  return [
    node.prompt?.trim() || tr('完成当前任务'),
    node.toolNames?.length
      ? tr('指定 {n} 个工具', { n: node.toolNames.length })
      : tr('使用全部工具')
  ]
}

function nodeLabel(node: UniversalNode): string {
  return tr(NODE_META[node.kind]?.label ?? '节点')
}

function keyTokenFromEvent(event: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return null
  const symbols: Record<string, string> = {
    '+': 'plus',
    '-': 'minus',
    '=': 'equal',
    ',': 'comma',
    '.': 'period',
    '/': 'slash',
    '\\': 'backslash',
    ';': 'semicolon',
    "'": 'quote',
    '`': 'backtick',
    '[': 'leftbracket',
    ']': 'rightbracket'
  }
  const map: Record<string, string> = {
    ' ': 'space',
    Escape: 'esc',
    Enter: 'enter',
    Tab: 'tab',
    Backspace: 'backspace',
    Delete: 'delete',
    Insert: 'insert',
    Home: 'home',
    End: 'end',
    PageUp: 'pageup',
    PageDown: 'pagedown',
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    PrintScreen: 'printscreen',
    CapsLock: 'capslock',
    NumLock: 'numlock',
    ScrollLock: 'scrolllock',
    Pause: 'pause',
    ContextMenu: 'apps',
    MediaPlayPause: 'mediaplaypause',
    MediaTrackNext: 'medianext',
    MediaTrackPrevious: 'mediaprev',
    MediaStop: 'mediastop',
    VolumeUp: 'volumeup',
    VolumeDown: 'volumedown',
    VolumeMute: 'mute',
    BrowserBack: 'browserback',
    BrowserForward: 'browserforward',
    BrowserRefresh: 'browserrefresh',
    BrowserStop: 'browserstop',
    BrowserSearch: 'browsersearch',
    BrowserFavorites: 'browserfavorites',
    BrowserHome: 'browserhome',
    LaunchMail: 'launchmail',
    Sleep: 'sleep'
  }
  if (/^F\d{1,2}$/.test(event.key)) return event.key.toLowerCase()
  if (map[event.key]) return map[event.key]
  if (symbols[event.key]) return symbols[event.key]
  if (event.key.length === 1) return event.key.toLowerCase()
  return event.key.toLowerCase()
}

function comboFromEvent(event: KeyboardEvent): string {
  const token = keyTokenFromEvent(event)
  if (!token) return ''
  const parts: string[] = []
  if (event.ctrlKey) parts.push('ctrl')
  if (event.altKey) parts.push('alt')
  if (event.shiftKey) parts.push('shift')
  if (event.metaKey) parts.push('win')
  parts.push(token)
  return parts.join('+')
}

/** ComfyUI-like node graph editor for the universal workflow tool. */
export function FlowApp(): React.JSX.Element {
  const { t } = useI18n()
  const initialized = useRef(false)
  const localFlowId = useRef(uid('flow'))
  const viewportRef = useRef({ x: 0, y: 0, zoom: 1 })
  const dragRef = useRef<{
    id: string
    startClientX: number
    startClientY: number
    startX: number
    startY: number
  } | null>(null)
  const panRef = useRef<{
    startClientX: number
    startClientY: number
    startX: number
    startY: number
    moved: boolean
  } | null>(null)
  const linkRef = useRef<{ from: string; port?: string; x: number; y: number } | null>(null)
  const resizeRef = useRef<{
    id: string
    startClientX: number
    startClientY: number
    width: number
    height: number
  } | null>(null)
  const regionStart = useRef<{ x: number; y: number } | null>(null)
  const statusTimer = useRef<number | null>(null)

  const [nodes, setNodes] = useState<UniversalNode[]>([])
  const [edges, setEdges] = useState<UniversalEdge[]>([])
  const [viewport, setViewport] = useState({ x: 0, y: 0, zoom: 1 })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editMode, setEditMode] = useState(true)
  const [running, setRunning] = useState(false)
  const [runState, setRunState] = useState<ToolsRunState | null>(null)
  const [flowId, setFlowId] = useState('')
  const [flowName, setFlowName] = useState('')
  const [createdAt, setCreatedAt] = useState(Date.now())
  const [repeat, setRepeat] = useState(1)
  const [newDesktop, setNewDesktop] = useState(false)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [conversationId, setConversationId] = useState('__new__')
  const [dialog, setDialog] = useState(false)
  const [saveChecked, setSaveChecked] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [catalog, setCatalog] = useState<ToolCatalogEntry[]>([])
  const [toolSearch, setToolSearch] = useState('')
  const [approval, setApproval] = useState<FlowApprovalRequest | null>(null)
  const [picking, setPicking] = useState<{ nodeId: string; field: 'from' | 'to' } | null>(null)
  const [regionPicking, setRegionPicking] = useState<string | null>(null)
  const [regionBox, setRegionBox] = useState<{
    x: number
    y: number
    width: number
    height: number
  } | null>(null)
  const [windows, setWindows] = useState<FlowWindowInfo[]>([])
  const [linkActive, setLinkActive] = useState(false)
  const [linkPoint, setLinkPoint] = useState<{ x: number; y: number } | null>(null)
  const [recordingKeys, setRecordingKeys] = useState(false)
  const [notice, setNotice] = useState('')
  const [status, setStatus] = useState('')

  const selectedNode = nodes.find((node) => node.id === selectedId) ?? null
  const hasAiNode = nodes.some((node) => AI_NODE_KINDS.has(node.kind))

  useEffect(() => {
    viewportRef.current = viewport
  }, [viewport])

  const loadConversations = useCallback(async (): Promise<void> => {
    try {
      setConversations(await window.qxai.conversations.list())
    } catch {
      setConversations([])
    }
  }, [])

  const loadWindows = useCallback(async (): Promise<void> => {
    try {
      setWindows(await window.qxai.flow.windows())
    } catch {
      setWindows([])
    }
  }, [])

  useEffect(() => {
    void loadConversations()
    return window.qxai.conversations.onChanged(() => {
      void loadConversations()
    })
  }, [loadConversations])

  useEffect(() => {
    void window.qxai.flow.catalog().then(setCatalog).catch(() => setCatalog([]))
  }, [])

  useEffect(() => {
    if (!selectedNode || !AI_NODE_KINDS.has(selectedNode.kind)) return
    void window.qxai.flow.catalog().then(setCatalog).catch(() => undefined)
    void loadWindows()
  }, [selectedId, selectedNode?.kind, loadWindows])

  const applyInit = useCallback((payload: ToolsInitPayload) => {
    if (initialized.current) return
    initialized.current = true
    const graph = payload.flow?.graph
    setNodes(graph?.nodes ?? [])
    setEdges(graph?.edges ?? [])
    if (graph?.viewport) setViewport(graph.viewport)
    if (payload.flow) {
      setFlowId(payload.flow.id)
      setFlowName(payload.flow.name)
      setCreatedAt(payload.flow.createdAt)
      setRepeat(payload.flow.repeat || 1)
      setNewDesktop(payload.flow.runOnNewDesktop === true)
      setConversationId(payload.flow.conversationId || '__new__')
      setSaveChecked(true)
      setSaveName(payload.flow.name)
    }
    if (payload.mode === 'use' && (graph?.nodes.length ?? 0) > 0) {
      setDialog(true)
    }
  }, [])

  useEffect(() => {
    const offs = [
      window.qxai.flow.onInit((payload) => applyInit(payload)),
      window.qxai.flow.onMode((payload) => {
        setEditMode(payload.edit)
        if (!payload.edit) {
          setSelectedId(null)
          setPicking(null)
          setRegionPicking(null)
          setRegionBox(null)
          regionStart.current = null
        }
      }),
      window.qxai.flow.onRunBegin(() => {
        setRunning(true)
        setRunState(null)
        setDialog(false)
        setApproval(null)
        setStatus('')
        setPicking(null)
        setRegionPicking(null)
        setRegionBox(null)
        regionStart.current = null
        setSelectedId(null)
      }),
      window.qxai.flow.onRunState((state) => {
        setRunning(state.running)
        setRunState(state)
      }),
      window.qxai.flow.onDone((payload: ToolsDonePayload) => {
        setRunning(false)
        setRunState(null)
        setApproval(null)
        if (payload.flow) {
          setFlowId(payload.flow.id)
          setFlowName(payload.flow.name)
          setCreatedAt(payload.flow.createdAt)
          setSaveName(payload.flow.name)
          setNewDesktop(payload.flow.runOnNewDesktop === true)
          if (payload.flow.conversationId) setConversationId(payload.flow.conversationId)
        }
        void loadConversations()
        setStatus(
          payload.ok
            ? t('执行完成（{repeat} 轮）', { repeat })
            : t('执行失败：{error}', { error: payload.error ?? t('未知错误') })
        )
      }),
      window.qxai.flow.onApproval((request) => setApproval(request))
    ]
    void window.qxai.flow.initData().then((payload) => {
      if (payload) applyInit(payload)
    })
    return () => {
      for (const off of offs) off()
    }
  }, [applyInit, loadConversations, repeat])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''), 5000)
    return () => window.clearTimeout(timer)
  }, [status])

  useEffect(() => {
    return () => {
      if (statusTimer.current) window.clearTimeout(statusTimer.current)
    }
  }, [])

  const report = (text: string): void => setNotice(text)

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const current = viewportRef.current
    return {
      x: (clientX - current.x) / current.zoom,
      y: (clientY - current.y) / current.zoom
    }
  }

  const addNode = (kind: UniversalNodeKind): void => {
    if (nodes.length >= MAX_NODES) {
      report(t('最多添加 {n} 个节点', { n: MAX_NODES }))
      return
    }
    const offset = (nodes.length % 8) * 26
    const size = CARD_DEFAULT_SIZE[kind]
    const x = (window.innerWidth / 2 - viewport.x) / viewport.zoom - size.width / 2 + offset
    const y = (window.innerHeight / 2 - viewport.y) / viewport.zoom - 70 + offset
    const node = defaultNode(kind, Math.round(x), Math.round(y))
    setNodes((previous) => [...previous, node])
    setSelectedId(node.id)
  }

  const patchNode = (id: string, patch: Partial<UniversalNode>): void => {
    setNodes((previous) =>
      previous.map((node) => (node.id === id ? { ...node, ...patch } : node))
    )
  }

  const removeNode = (id: string): void => {
    setNodes((previous) => previous.filter((node) => node.id !== id))
    setEdges((previous) => previous.filter((edge) => edge.from !== id && edge.to !== id))
    setSelectedId((current) => (current === id ? null : current))
  }

  const connectNodes = (from: string, to: string, port?: string): void => {
    if (from === to) return
    // Cycles are allowed on purpose ("倒回" loops); the runner stops runaway
    // loops with a step limit. A node may also receive several edges (joins).
    setEdges((previous) => {
      if (
        previous.some(
          (edge) =>
            edge.from === from && edge.to === to && (edge.port ?? '') === (port ?? '')
        )
      ) {
        return previous
      }
      return [...previous, { id: uid('edge'), from, to, ...(port ? { port } : {}) }]
    })
  }

  const startLink = (event: React.PointerEvent, from: string, port?: string): void => {
    if (!editMode || running) return
    event.stopPropagation()
    event.preventDefault()
    const point = screenToWorld(event.clientX, event.clientY)
    linkRef.current = { from, port, x: point.x, y: point.y }
    setLinkPoint(point)
    setLinkActive(true)
  }

  useEffect(() => {
    if (!linkActive) return
    const onMove = (event: PointerEvent): void => {
      const current = linkRef.current
      if (!current) return
      const point = screenToWorld(event.clientX, event.clientY)
      current.x = point.x
      current.y = point.y
      setLinkPoint(point)
    }
    const onUp = (event: PointerEvent): void => {
      const current = linkRef.current
      linkRef.current = null
      setLinkActive(false)
      setLinkPoint(null)
      if (!current) return
      const element = document.elementFromPoint(event.clientX, event.clientY)
      const target = element?.closest<HTMLElement>('.flow-node')
      const targetId = target?.dataset.nodeId
      if (targetId) connectNodes(current.from, targetId, current.port)
      else setNotice('')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    // connectNodes uses edges; re-register when edges change is acceptable.
  }, [linkActive, edges])

  const startNodeDrag = (event: React.PointerEvent<HTMLDivElement>, node: UniversalNode): void => {
    if (!editMode || running) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      id: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: node.x,
      startY: node.y
    }
    setSelectedId(node.id)
  }

  const moveNodeDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag) return
    const zoom = viewportRef.current.zoom
    const x = drag.startX + (event.clientX - drag.startClientX) / zoom
    const y = drag.startY + (event.clientY - drag.startClientY) / zoom
    setNodes((previous) =>
      previous.map((node) =>
        node.id === drag.id ? { ...node, x: Math.round(x), y: Math.round(y) } : node
      )
    )
  }

  const endNodeDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragRef.current) return
    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore.
    }
  }

  const startResize = (
    event: React.PointerEvent<HTMLSpanElement>,
    node: UniversalNode
  ): void => {
    if (!editMode || running) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    resizeRef.current = {
      id: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      width: cardWidth(node),
      height: cardHeight(node)
    }
    setSelectedId(node.id)
  }

  const moveResize = (event: React.PointerEvent<HTMLSpanElement>): void => {
    const resize = resizeRef.current
    if (!resize) return
    const zoom = viewportRef.current.zoom
    setNodes((previous) =>
      previous.map((node) => {
        if (node.id !== resize.id) return node
        const width = clamp(
          resize.width + (event.clientX - resize.startClientX) / zoom,
          CARD_MIN_WIDTH,
          CARD_MAX_WIDTH
        )
        const height = clamp(
          resize.height + (event.clientY - resize.startClientY) / zoom,
          minCardHeight(node),
          CARD_MAX_HEIGHT
        )
        return { ...node, width: Math.round(width), height: Math.round(height) }
      })
    )
  }

  const endResize = (event: React.PointerEvent<HTMLSpanElement>): void => {
    if (!resizeRef.current) return
    resizeRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore.
    }
  }

  const handleRootPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (running) return
    if ((event.target as HTMLElement).closest('.flow-ui, .flow-node')) return
    if (event.button !== 0) return
    if (!editMode) return
    panRef.current = {
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: viewport.x,
      startY: viewport.y,
      moved: false
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedId(null)
  }

  const handleRootPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current
    if (!pan) return
    const dx = event.clientX - pan.startClientX
    const dy = event.clientY - pan.startClientY
    if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true
    setViewport((previous) => ({ ...previous, x: pan.startX + dx, y: pan.startY + dy }))
  }

  const handleRootPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!panRef.current) return
    panRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore.
    }
  }

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>): void => {
    if (!editMode || running) return
    if ((event.target as HTMLElement).closest('.flow-toolbar')) return
    event.preventDefault()
    const current = viewportRef.current
    const factor = event.deltaY < 0 ? 1.1 : 0.9
    const zoom = clamp(current.zoom * factor, 0.4, 1.8)
    const worldX = (event.clientX - current.x) / current.zoom
    const worldY = (event.clientY - current.y) / current.zoom
    setViewport({
      x: event.clientX - worldX * zoom,
      y: event.clientY - worldY * zoom,
      zoom
    })
  }

  const handlePick = (clientX: number, clientY: number): void => {
    if (!picking) return
    const point = {
      x: clamp(clientX / Math.max(1, window.innerWidth), 0, 1),
      y: clamp(clientY / Math.max(1, window.innerHeight), 0, 1)
    }
    patchNode(picking.nodeId, { [picking.field]: point })
    setPicking(null)
  }

  const boxBetween = (
    start: { x: number; y: number },
    end: { x: number; y: number }
  ): { x: number; y: number; width: number; height: number } => ({
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y)
  })

  const commitRegion = (nodeId: string, box: { x: number; y: number; width: number; height: number }): void => {
    const node = nodes.find((item) => item.id === nodeId)
    if (!node || box.width < 8 || box.height < 8) return
    const width = Math.max(1, window.innerWidth)
    const height = Math.max(1, window.innerHeight)
    const region = {
      x: clamp(box.x / width, 0, 0.99),
      y: clamp(box.y / height, 0, 0.99),
      width: clamp(box.width / width, 0.01, 1),
      height: clamp(box.height / height, 0.01, 1)
    }
    region.width = Math.min(region.width, 1 - region.x)
    region.height = Math.min(region.height, 1 - region.y)
    patchNode(nodeId, {
      target: {
        ...(node.target ?? { mode: 'region' }),
        mode: 'region',
        region
      }
    })
  }

  const patchTarget = (
    node: UniversalNode,
    patch: Partial<NonNullable<UniversalNode['target']>>
  ): void => {
    patchNode(node.id, {
      target: {
        mode: node.target?.mode ?? 'screen',
        ...node.target,
        ...patch
      }
    })
  }

  const updateJudgeResult = (
    node: UniversalNode,
    resultId: string,
    patch: Partial<JudgeResult>
  ): void => {
    patchNode(node.id, {
      judgeResults: (node.judgeResults ?? []).map((result) =>
        result.id === resultId ? { ...result, ...patch } : result
      )
    })
  }

  const addJudgeResult = (node: UniversalNode): void => {
    const results = node.judgeResults ?? []
    if (results.length >= MAX_JUDGE_RESULTS) {
      report(t('最多添加 {n} 个结果', { n: MAX_JUDGE_RESULTS }))
      return
    }
    patchNode(node.id, {
      judgeResults: [
        ...results,
        { id: uid('result'), name: tr('结果 {n}', { n: results.length + 1 }), condition: '' }
      ]
    })
  }

  const removeJudgeResult = (node: UniversalNode, resultId: string): void => {
    patchNode(node.id, {
      judgeResults: (node.judgeResults ?? []).filter((result) => result.id !== resultId)
    })
    setEdges((previous) =>
      previous.filter((edge) => !(edge.from === node.id && edge.port === resultId))
    )
  }

  const setJudgeResultCount = (node: UniversalNode, value: number): void => {
    const count = Math.round(clamp(value, 1, MAX_JUDGE_RESULTS))
    const current = node.judgeResults ?? []
    if (count === current.length) return
    if (count > current.length) {
      const next = [...current]
      while (next.length < count) {
        next.push({ id: uid('result'), name: tr('结果 {n}', { n: next.length + 1 }), condition: '' })
      }
      patchNode(node.id, { judgeResults: next })
      return
    }
    const removed = new Set(current.slice(count).map((result) => result.id))
    patchNode(node.id, { judgeResults: current.slice(0, count) })
    setEdges((previous) =>
      previous.filter(
        (edge) => !(edge.from === node.id && edge.port && removed.has(edge.port))
      )
    )
  }

  const patchParallelCount = (node: UniversalNode, value: number): void => {
    const count = Math.round(clamp(value, 2, 6))
    const allowed = new Set(
      Array.from({ length: count }, (_, index) => `b${index}`).concat('done')
    )
    patchNode(node.id, { parallelCount: count })
    setEdges((previous) =>
      previous.filter(
        (edge) => edge.from !== node.id || !edge.port || allowed.has(edge.port)
      )
    )
  }

  useEffect(() => {
    if (!recordingKeys) return
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        setRecordingKeys(false)
        return
      }
      const combo = comboFromEvent(event)
      if (!combo) return
      if (selectedId) patchNode(selectedId, { keys: combo })
      setRecordingKeys(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recordingKeys, selectedId])

  useEffect(() => {
    if (!recordingKeys) return
    void window.qxai.flow.suspendAlt(true)
    return () => {
      void window.qxai.flow.suspendAlt(false)
    }
  }, [recordingKeys])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (recordingKeys) return
      if (event.key === 'Escape') {
        if (picking) {
          setPicking(null)
          return
        }
        if (regionPicking) {
          setRegionPicking(null)
          setRegionBox(null)
          regionStart.current = null
          return
        }
        if (dialog) {
          setDialog(false)
          return
        }
        if (linkActive) {
          setLinkActive(false)
          setLinkPoint(null)
          linkRef.current = null
          return
        }
        if (selectedId) {
          setSelectedId(null)
          return
        }
        void window.qxai.flow.close()
        return
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        const target = event.target as HTMLElement | null
        if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
        event.preventDefault()
        removeNode(selectedId)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialog, picking, regionPicking, linkActive, selectedId, recordingKeys])

  const buildFlow = (conversation: string): ToolFlow => ({
    id: flowId || localFlowId.current,
    name: flowName || saveName.trim() || t('全能操作流 {n} 节点', { n: nodes.length }),
    kind: 'universal',
    steps: [],
    graph: { nodes, edges, viewport } satisfies UniversalGraph,
    repeat: Math.round(clamp(repeat, 1, MAX_REPEAT)),
    ...(newDesktop ? { runOnNewDesktop: true } : {}),
    ...(conversation && conversation !== '__new__' ? { conversationId: conversation } : {}),
    createdAt,
    updatedAt: Date.now()
  })

  const openRun = (): void => {
    if (nodes.length === 0) {
      report(t('请先添加至少一个节点'))
      return
    }
    setSelectedId(null)
    setSaveName((current) => current || flowName || t('全能操作流 {n} 节点', { n: nodes.length }))
    void loadConversations()
    setDialog(true)
  }

  const startRun = async (): Promise<void> => {
    if (nodes.length === 0) return
    let targetConversation = conversationId
    if (hasAiNode && (!targetConversation || targetConversation === '__new__')) {
      try {
        const created = await window.qxai.conversations.create()
        targetConversation = created.id
        setConversationId(created.id)
        await loadConversations()
      } catch {
        report(t('无法创建关联会话'))
        return
      }
    }
    const total = Math.round(clamp(repeat, 1, MAX_REPEAT))
    const flow = buildFlow(hasAiNode ? targetConversation : '__new__')
    setDialog(false)
    setRunning(true)
    setRunState(null)
    try {
      const result = await window.qxai.flow.run({
        flow,
        repeat: total,
        save:
          saveChecked && saveName.trim()
            ? { name: saveName.trim() }
            : saveChecked
              ? { name: flow.name }
              : null
      })
      if (!result.ok) {
        setRunning(false)
        report(result.error ?? t('无法启动操作流'))
        setDialog(true)
      }
    } catch (error) {
      setRunning(false)
      report(error instanceof Error ? error.message : String(error))
      setDialog(true)
    }
  }

  const switchMode = (): void => {
    void window.qxai.flow.setMode(!editMode)
  }

  const filteredCatalog = toolSearch.trim()
    ? catalog.filter(
        (entry) =>
          entry.chinese.includes(toolSearch.trim()) ||
          entry.name.toLowerCase().includes(toolSearch.trim().toLowerCase())
      )
    : catalog

  const renderToolPicker = (node: UniversalNode): React.JSX.Element => (
    <div className="flow-field">
      <span>
        {t('指定工具')}
        <small className="flow-hint">
          {node.toolNames?.length
            ? t(' · 已选 {n} 个', { n: node.toolNames.length })
            : t(' · 不选则提供全部工具')}
        </small>
      </span>
      <input
        value={toolSearch}
        placeholder={t('搜索工具名称')}
        onChange={(event) => setToolSearch(event.target.value)}
      />
      <div className="flow-tool-list">
        {filteredCatalog.length === 0 ? (
          <span className="flow-hint">{t('没有匹配的工具')}</span>
        ) : (
          filteredCatalog.map((entry) => {
            const checked = node.toolNames?.includes(entry.name) ?? false
            return (
              <label className="flow-tool-item" key={entry.name} title={entry.description}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => {
                    const current = new Set(node.toolNames ?? [])
                    if (event.target.checked) current.add(entry.name)
                    else current.delete(entry.name)
                    patchNode(node.id, { toolNames: [...current] })
                  }}
                />
                <span className="flow-tool-copy">
                  <span className="flow-tool-name">{entry.chinese}</span>
                  <span className="flow-tool-id">{entry.name}</span>
                </span>
              </label>
            )
          })
        )}
      </div>
    </div>
  )

  const renderWindowPicker = (node: UniversalNode): React.JSX.Element => (
    <div className="flow-field">
      <span>{t('目标窗口')}</span>
      <select
        value={node.target?.windowHwnd ? String(node.target.windowHwnd) : ''}
        onChange={(event) => {
          const hwnd = Number(event.target.value)
          const window = windows.find((item) => item.hwnd === hwnd)
          patchTarget(node, {
            mode: 'window',
            windowTitle: window?.title ?? node.target?.windowTitle ?? '',
            windowHwnd: window?.hwnd,
            focus: true
          })
        }}
      >
        <option value="">{t('选择窗口…')}</option>
        {windows.map((window) => (
          <option key={`${window.hwnd}-${window.title}`} value={window.hwnd}>
            {window.title || t('（无标题）')} · {window.processName}
          </option>
        ))}
        {node.target?.windowHwnd &&
        !windows.some((window) => window.hwnd === node.target?.windowHwnd) ? (
          <option value={node.target.windowHwnd}>
            {t('原窗口（当前未找到）：{title}', {
              title: node.target.windowTitle || node.target.windowHwnd
            })}
          </option>
        ) : null}
      </select>
      <input
        value={node.target?.windowTitle ?? ''}
        placeholder={t('或输入窗口标题片段')}
        onChange={(event) =>
          patchTarget(node, {
            mode: 'window',
            windowTitle: event.target.value,
            windowHwnd: undefined
          })
        }
      />
      <div className="flow-card-actions">
        <button type="button" className="flow-btn" onClick={() => void loadWindows()}>
          {t('刷新窗口列表')}
        </button>
        <label className="flow-check">
          <input
            type="checkbox"
            checked={node.target?.focus !== false}
            onChange={(event) => patchTarget(node, { focus: event.target.checked })}
          />
          {t('操作前聚焦')}
        </label>
      </div>
      <small className="flow-hint">
        {t('窗口句柄优先；窗口重启导致句柄失效时，会按标题片段重新查找。')}
      </small>
    </div>
  )

  const renderRegionField = (node: UniversalNode): React.JSX.Element => {
    const region = node.target?.region ?? DEFAULT_REGION
    return (
      <div className="flow-field">
        <span>
          {t('屏幕区域：{x}%, {y}% · {w}% × {h}%', {
            x: Math.round(region.x * 100),
            y: Math.round(region.y * 100),
            w: Math.round(region.width * 100),
            h: Math.round(region.height * 100)
          })}
        </span>
        <button
          type="button"
          className="flow-btn wide"
          onClick={() => {
            setRegionBox(null)
            setRegionPicking(node.id)
          }}
        >
          {t('在屏幕上框选区域')}
        </button>
        <small className="flow-hint">
          {t('拖动框选局部屏幕；Esc 取消。选中卡片时区域会显示在屏幕上。')}
        </small>
      </div>
    )
  }

  const renderTargetScope = (node: UniversalNode): React.JSX.Element => (
    <>
      <div className="flow-field">
        <span>{t('操作范围')}</span>
        <div className="flow-segment">
          {(
            [
              ['screen', '整个屏幕'],
              ['window', '指定窗口'],
              ['region', '局部区域']
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={(node.target?.mode ?? 'screen') === mode ? 'active' : ''}
              onClick={() =>
                patchTarget(node, {
                  mode,
                  ...(mode === 'region' && !node.target?.region
                    ? { region: { ...DEFAULT_REGION } }
                    : {})
                })
              }
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {(node.target?.mode ?? 'screen') === 'window' ? renderWindowPicker(node) : null}
      {node.target?.mode === 'region' ? renderRegionField(node) : null}
    </>
  )

  const renderPrompt = (node: UniversalNode, label: string, placeholder: string): React.JSX.Element => (
    <label className="flow-field">
      <span>{label}</span>
      <textarea
        rows={3}
        value={node.prompt ?? ''}
        placeholder={placeholder}
        onChange={(event) => patchNode(node.id, { prompt: event.target.value })}
      />
    </label>
  )

  const renderCardBody = (node: UniversalNode): React.JSX.Element => {
    const mouseFrom = node.from ?? { x: 0.5, y: 0.5 }
    const mouseTo = node.to ?? mouseFrom
    return (
      <div className="flow-card-body" onWheel={(event) => event.stopPropagation()}>
        <label className="flow-field">
          <span>{t('等待（秒）')}</span>
          <input
            key={`delay-${node.id}`}
            type="number"
            min={0}
            max={60}
            step={0.1}
            defaultValue={node.delayMs / 1000}
            onChange={(event) => {
              if (event.target.value === '') return
              const seconds = Number(event.target.value)
              if (!Number.isFinite(seconds)) return
              patchNode(node.id, {
                delayMs: Math.round(clamp(seconds, 0, 60) * 1000)
              })
            }}
          />
        </label>

        {node.kind === 'key' ? (
          <div className="flow-field">
            <span>{t('按键 / 组合键')}</span>
            <div className="flow-inline">
              <input
                value={node.keys ?? ''}
                placeholder={t('例如 ctrl+shift+s、f5、enter')}
                onChange={(event) => patchNode(node.id, { keys: event.target.value })}
              />
              <button type="button" className="flow-btn" onClick={() => setRecordingKeys(true)}>
                {recordingKeys ? t('按下按键…') : t('录制')}
              </button>
            </div>
            <small className="flow-hint">
              {t('支持全部键位与 ctrl / alt / shift / win 组合；录制时按 Esc 取消。')}
            </small>
          </div>
        ) : null}

        {node.kind === 'type' ? (
          <>
            <label className="flow-field">
              <span>{t('输入文字（支持中文）')}</span>
              <textarea
                rows={4}
                value={node.text ?? ''}
                placeholder={t('要输入到当前光标位置的文字')}
                onChange={(event) => patchNode(node.id, { text: event.target.value })}
              />
            </label>
            <label className="flow-check">
              <input
                type="checkbox"
                checked={node.pressEnter === true}
                onChange={(event) => patchNode(node.id, { pressEnter: event.target.checked })}
              />
              {t('输入后按 Enter')}
            </label>
          </>
        ) : null}

        {node.kind === 'mouse' ? (
          <>
            <div className="flow-field">
              <span>{t('操作')}</span>
              <div className="flow-segment">
                {(
                  [
                    ['click', '点击'],
                    ['double', '双击'],
                    ['drag', '拖动']
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={node.mouseAction === value ? 'active' : ''}
                    onClick={() => patchNode(node.id, { mouseAction: value })}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flow-field">
              <span>{t('鼠标按键')}</span>
              <div className="flow-segment">
                <button
                  type="button"
                  className={node.button !== 'right' ? 'active' : ''}
                  onClick={() => patchNode(node.id, { button: 'left' })}
                >
                  {t('左键')}
                </button>
                <button
                  type="button"
                  className={node.button === 'right' ? 'active' : ''}
                  onClick={() => patchNode(node.id, { button: 'right' })}
                >
                  {t('右键')}
                </button>
              </div>
            </div>
            <div className="flow-field">
              <span>
                {t('起点：{x}%, {y}%', {
                  x: Math.round(mouseFrom.x * 100),
                  y: Math.round(mouseFrom.y * 100)
                })}
              </span>
              <button
                type="button"
                className="flow-btn wide"
                onClick={() => setPicking({ nodeId: node.id, field: 'from' })}
              >
                {t('在屏幕上取点')}
              </button>
            </div>
            {node.mouseAction === 'drag' ? (
              <>
                <div className="flow-field">
                  <span>
                    {t('终点：{x}%, {y}%', {
                      x: Math.round(mouseTo.x * 100),
                      y: Math.round(mouseTo.y * 100)
                    })}
                  </span>
                  <button
                    type="button"
                    className="flow-btn wide"
                    onClick={() => setPicking({ nodeId: node.id, field: 'to' })}
                  >
                    {t('在屏幕上取点')}
                  </button>
                </div>
                <label className="flow-field">
                  <span>{t('拖动时长（毫秒）')}</span>
                  <input
                    key={`hold-${node.id}`}
                    type="number"
                    min={40}
                    max={30000}
                    step={50}
                    defaultValue={node.holdMs ?? 500}
                    onChange={(event) => {
                      if (event.target.value === '') return
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) {
                        patchNode(node.id, {
                          holdMs: Math.round(clamp(value, 40, 30000))
                        })
                      }
                    }}
                  />
                </label>
              </>
            ) : null}
            <small className="flow-hint">
              {t('选中这张卡片时，屏幕上的{target}会以主题色标记出来。', {
                target: t(node.mouseAction === 'drag' ? '起点与终点' : '点击位置')
              })}
            </small>
          </>
        ) : null}

        {node.kind === 'aiWrite' ? (
          <>
            <label className="flow-field">
              <span>{t('提示词')}</span>
              <textarea
                rows={4}
                value={node.prompt ?? ''}
                placeholder={t('告诉 AI 要写什么，例如：根据屏幕内容填写搜索框')}
                onChange={(event) => patchNode(node.id, { prompt: event.target.value })}
              />
            </label>
            <label className="flow-check">
              <input
                type="checkbox"
                checked={node.screenshot !== false}
                onChange={(event) => patchNode(node.id, { screenshot: event.target.checked })}
              />
              {t('让 AI 查看当前屏幕')}
            </label>
            <label className="flow-check">
              <input
                type="checkbox"
                checked={node.pressEnter === true}
                onChange={(event) => patchNode(node.id, { pressEnter: event.target.checked })}
              />
              {t('输入后按 Enter')}
            </label>
          </>
        ) : null}

        {node.kind === 'aiTool' ? (
          <>
            {renderPrompt(
              node,
              t('任务提示词'),
              t('告诉 AI 要完成什么，例如：打开记事本并写入今天的日期')
            )}
            <label className="flow-check">
              <input
                type="checkbox"
                checked={node.screenshot === true}
                onChange={(event) => patchNode(node.id, { screenshot: event.target.checked })}
              />
              {t('让 AI 先查看当前屏幕')}
            </label>
            {renderToolPicker(node)}
          </>
        ) : null}

        {node.kind === 'aiJudge' ? (
          <>
            {renderPrompt(
              node,
              t('判断任务'),
              t('告诉 AI 它要根据什么信息做判断，例如：查看聊天记录，判断对方是否发来了新消息')
            )}
            {renderTargetScope(node)}
            <label className="flow-check">
              <input
                type="checkbox"
                checked={node.screenshot !== false}
                onChange={(event) => patchNode(node.id, { screenshot: event.target.checked })}
              />
              {t('让 AI 查看目标画面')}
            </label>
            {renderToolPicker(node)}
            <div className="flow-field">
              <span>{t('判断结果 · 每个结果对应卡片底部的输出端口')}</span>
              <label className="flow-field">
                <span>{t('结果数量（1–{max}）', { max: MAX_JUDGE_RESULTS })}</span>
                <input
                  key={`judge-count-${node.id}`}
                  type="number"
                  min={1}
                  max={MAX_JUDGE_RESULTS}
                  step={1}
                  value={node.judgeResults?.length ?? 2}
                  onChange={(event) => setJudgeResultCount(node, Number(event.target.value))}
                />
              </label>
              <div className="flow-judge-list">
                {(node.judgeResults ?? []).map((result, index) => (
                  <div className="flow-judge-item" key={result.id}>
                    <div className="flow-inline">
                      <input
                        value={result.name}
                        placeholder={t('结果 {n}', { n: index + 1 })}
                        onChange={(event) =>
                          updateJudgeResult(node, result.id, { name: event.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="flow-btn"
                        onClick={() => removeJudgeResult(node, result.id)}
                      >
                        {t('删除')}
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={result.condition}
                      placeholder={t('什么时候输出这个结果')}
                      onChange={(event) =>
                        updateJudgeResult(node, result.id, { condition: event.target.value })
                      }
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="flow-btn wide"
                disabled={(node.judgeResults?.length ?? 0) >= MAX_JUDGE_RESULTS}
                onClick={() => addJudgeResult(node)}
              >
                {t('添加结果')}
              </button>
              <small className="flow-hint">
                {t('从卡片底部对应的圆点拖出连线，接到不同分支。')}
              </small>
            </div>
          </>
        ) : null}

        {node.kind === 'windowAi' ? (
          <>
            {renderPrompt(
              node,
              t('任务提示词'),
              t('告诉 AI 在这个窗口里完成什么，例如：阅读当前页面并点击登录按钮')
            )}
            {renderWindowPicker(node)}
            {renderToolPicker(node)}
            <small className="flow-hint">
              {t('AI 截图和点击坐标都以这个窗口为基准，系统会自动换算到屏幕位置。')}
            </small>
          </>
        ) : null}

        {node.kind === 'regionAi' ? (
          <>
            {renderPrompt(
              node,
              t('任务提示词'),
              t('告诉 AI 在这个区域内完成什么，例如：识别区域里的数字并点击确认')
            )}
            {renderRegionField(node)}
            {renderToolPicker(node)}
            <small className="flow-hint">
              {t('AI 只会看到并操作所选区域；坐标以区域截图左上角为 0,0。')}
            </small>
          </>
        ) : null}

        {node.kind === 'diffWatch' ? (
          <>
            {renderRegionField(node)}
            <label className="flow-field">
              <span>{t('检查间隔（秒）')}</span>
              <input
                key={`poll-${node.id}`}
                type="number"
                min={0.25}
                max={60}
                step={0.25}
                defaultValue={(node.pollMs ?? 800) / 1000}
                onChange={(event) => {
                  if (event.target.value === '') return
                  const seconds = Number(event.target.value)
                  if (Number.isFinite(seconds)) {
                    patchNode(node.id, {
                      pollMs: Math.round(clamp(seconds, 0.25, 60) * 1000)
                    })
                  }
                }}
              />
            </label>
            <label className="flow-field">
              <span>{t('变化阈值（百分比）')}</span>
              <input
                key={`threshold-${node.id}`}
                type="number"
                min={0.05}
                max={100}
                step={0.05}
                defaultValue={node.changeThreshold ?? 0.5}
                onChange={(event) => {
                  if (event.target.value === '') return
                  const value = Number(event.target.value)
                  if (Number.isFinite(value)) {
                    patchNode(node.id, {
                      changeThreshold: clamp(value, 0.05, 100)
                    })
                  }
                }}
              />
              <small className="flow-hint">
                {t('区域内变化像素超过这个比例才算“发生变化”；数值越小越敏感。')}
              </small>
            </label>
            <small className="flow-hint">
              {t('检测到变化后从“发生变化”端口继续；没有变化就一直等待，直到停止流程。')}
            </small>
          </>
        ) : null}

        {node.kind === 'parallel' ? (
          <>
            <label className="flow-field">
              <span>{t('并行分支数量')}</span>
              <input
                key={`parallel-${node.id}`}
                type="number"
                min={2}
                max={6}
                step={1}
                defaultValue={node.parallelCount ?? 2}
                onChange={(event) => {
                  if (event.target.value === '') return
                  const value = Number(event.target.value)
                  if (Number.isFinite(value)) patchParallelCount(node, value)
                }}
              />
            </label>
            <label className="flow-field">
              <span>{t('鼠标 / 键盘冲突处理')}</span>
              <select
                value={node.conflictPolicy ?? 'queue'}
                onChange={(event) =>
                  patchNode(node.id, {
                    conflictPolicy: event.target.value as UniversalNode['conflictPolicy']
                  })
                }
              >
                <option value="queue">{t('排队执行（推荐）')}</option>
                <option value="abort">{t('冲突时中断流程')}</option>
                <option value="skip">{t('冲突时跳过该操作')}</option>
              </select>
            </label>
            <small className="flow-hint">
              {t('每个分支端口拖出一条分支，分支会同时执行；全部分支完成后从“全部完成”端口继续。鼠标、键盘和 AI 工具调用会按上面的方式避免互相争抢。')}
            </small>
          </>
        ) : null}
      </div>
    )
  }

  const approvalModal = approval ? (
    <div className="flow-dialog-backdrop flow-ui" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flow-dialog">
        <div className="flow-dialog-head">
          <div>
            <strong>{t('需要确认工具调用')}</strong>
            <span>{approval.displayName}</span>
          </div>
        </div>
        <pre className="flow-approval-args">
          {JSON.stringify(approval.args, null, 2).slice(0, 1600)}
        </pre>
        <div className="flow-dialog-actions">
          <button
            type="button"
            className="flow-btn danger"
            onClick={() => {
              void window.qxai.flow.respondApproval(approval.id, 'deny')
              setApproval((current) => (current?.id === approval.id ? null : current))
            }}
          >
            {t('拒绝')}
          </button>
          <button
            type="button"
            className="flow-btn"
            onClick={() => {
              void window.qxai.flow.respondApproval(approval.id, 'always')
              setApproval((current) => (current?.id === approval.id ? null : current))
            }}
          >
            {t('本流程全部允许')}
          </button>
          <button
            type="button"
            className="flow-btn primary"
            onClick={() => {
              void window.qxai.flow.respondApproval(approval.id, 'allow')
              setApproval((current) => (current?.id === approval.id ? null : current))
            }}
          >
            {t('允许')}
          </button>
        </div>
      </div>
    </div>
  ) : null

  if (running) {
    return (
      <div className="flow-root is-running">
        <div className="flow-running-badge">
          <span className="flow-running-dot" />
          <span>
            {t('执行中')}
            {runState
              ? t(' · 第 {round}/{rounds} 轮 · 步骤 {step}/{steps}', {
                  round: runState.round,
                  rounds: runState.totalRounds,
                  step: runState.step,
                  steps: runState.totalSteps
                })
              : ''}
            {t(' · 右下角浮条可中断')}
          </span>
          {runState?.label ? <span className="flow-running-label">{runState.label}</span> : null}
        </div>
        {approvalModal}
      </div>
    )
  }

  return (
    <div
      className={`flow-root ${editMode ? 'is-editing' : 'is-normal'}`}
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={handleRootPointerUp}
      onWheel={handleWheel}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="flow-dim" aria-hidden />

      <div className={`flow-mode-pill ${editMode ? 'editing' : ''}`}>
        {editMode ? (
          <>
            <span className="flow-mode-dot" />
            {t('编辑操作流 · 按 Alt 切到正常操作')}
          </>
        ) : (
          <>{t('正常操作 · 按 Alt 编辑操作流')}</>
        )}
      </div>

      {editMode ? (
        <div className="flow-palette flow-ui" onPointerDown={(event) => event.stopPropagation()}>
          <span className="flow-palette-title">{t('添加节点')}</span>
          {(Object.keys(NODE_META) as UniversalNodeKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              className="flow-palette-btn"
              title={t(NODE_META[kind].hint)}
              onClick={() => addNode(kind)}
            >
              <PlusIcon width={12} height={12} />
              {t(NODE_META[kind].label)}
            </button>
          ))}
        </div>
      ) : null}

      <div
        className="flow-world"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`
        }}
      >
        <svg className="flow-edges" aria-hidden>
          {edges.map((edge) => {
            const from = nodes.find((node) => node.id === edge.from)
            const to = nodes.find((node) => node.id === edge.to)
            if (!from || !to) return null
            const x1 = from.x + cardWidth(from)
            const y1 = from.y + portY(from, edge.port)
            const x2 = to.x
            const y2 = to.y + HEADER_H / 2
            const d = `M ${x1} ${y1} C ${x1 + 80} ${y1}, ${x2 - 80} ${y2}, ${x2} ${y2}`
            return (
              <g key={edge.id}>
                <path
                  className="flow-edge-hit"
                  d={d}
                  onPointerDown={(event) => {
                    event.stopPropagation()
                    setEdges((previous) => previous.filter((item) => item.id !== edge.id))
                  }}
                />
                <path className="flow-edge" d={d} />
              </g>
            )
          })}
          {linkActive && linkPoint && linkRef.current ? (
            (() => {
              const from = nodes.find((node) => node.id === linkRef.current?.from)
              if (!from) return null
              const x1 = from.x + cardWidth(from)
              const y1 = from.y + portY(from, linkRef.current?.port)
              const d = `M ${x1} ${y1} C ${x1 + 80} ${y1}, ${linkPoint.x - 80} ${linkPoint.y}, ${linkPoint.x} ${linkPoint.y}`
              return <path className="flow-edge draft" d={d} />
            })()
          ) : null}
        </svg>

        {nodes.map((node) => {
          const ports = outputPorts(node)
          const width = cardWidth(node)
          const height = cardHeight(node)
          return (
            <div
              key={node.id}
              className={`flow-node flow-card ${selectedId === node.id ? 'selected' : ''} ${
                node.collapsed ? 'collapsed' : ''
              } kind-${node.kind}`}
              data-node-id={node.id}
              style={{ left: node.x, top: node.y, width, height }}
              onPointerDown={() => setSelectedId(node.id)}
              onWheel={(event) => event.stopPropagation()}
            >
              <div
                className="flow-card-head"
                title={t('拖动卡片 · 双击折叠/展开')}
                onPointerDown={(event) => startNodeDrag(event, node)}
                onPointerMove={moveNodeDrag}
                onPointerUp={endNodeDrag}
                onPointerCancel={endNodeDrag}
                onDoubleClick={(event) => {
                  event.stopPropagation()
                  patchNode(node.id, { collapsed: !node.collapsed })
                }}
              >
                <button
                  type="button"
                  className="flow-card-collapse"
                  title={node.collapsed ? t('展开卡片') : t('折叠卡片')}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    patchNode(node.id, { collapsed: !node.collapsed })
                  }}
                >
                  {node.collapsed ? '▸' : '▾'}
                </button>
                <span className="flow-node-kind">{nodeLabel(node)}</span>
                {node.collapsed ? (
                  <span className="flow-card-sub">{nodeSummary(node)[0]}</span>
                ) : null}
                <button
                  type="button"
                  className="flow-node-remove"
                  title={t('删除节点')}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    removeNode(node.id)
                  }}
                >
                  <TrashIcon width={12} height={12} />
                </button>
              </div>
              {node.collapsed ? null : renderCardBody(node)}
              <div className="flow-card-ports" style={{ height: cardStripHeight(node) }}>
                {ports.map((port, index) => (
                  <div className="flow-card-port-row" key={port.id ?? `out-${index}`}>
                    <span className="flow-card-port-label">{port.label}</span>
                    <span
                      className="flow-port output"
                      title={t('输出：{label} · 拖到下一个节点建立连线', { label: port.label })}
                      onPointerDown={(event) => startLink(event, node.id, port.id)}
                    />
                  </div>
                ))}
              </div>
              <span
                className="flow-port input"
                style={{ top: HEADER_H / 2 - 7 }}
                title={t('输入：从上一个节点的输出拖到这里')}
                onPointerDown={(event) => event.stopPropagation()}
              />
              {node.collapsed ? null : (
                <span
                  className="flow-card-resize"
                  title={t('拖动调整卡片大小')}
                  onPointerDown={(event) => startResize(event, node)}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  onPointerCancel={endResize}
                />
              )}
            </div>
          )
        })}
      </div>

      {editMode && !dialog && !picking && !regionPicking && selectedNode ? (
        (() => {
          const screenWidth = Math.max(1, window.innerWidth)
          const screenHeight = Math.max(1, window.innerHeight)
          const region = selectedNode.target?.region
          const showRegion =
            !!region &&
            (selectedNode.kind === 'regionAi' ||
              selectedNode.kind === 'diffWatch' ||
              (selectedNode.kind === 'aiJudge' && selectedNode.target?.mode === 'region'))
          const showPoints = selectedNode.kind === 'mouse'
          if (!showRegion && !showPoints) return null
          const from = selectedNode.from ?? { x: 0.5, y: 0.5 }
          const to = selectedNode.to ?? from
          const pointLabel =
            selectedNode.mouseAction === 'drag'
              ? t('起点')
              : selectedNode.mouseAction === 'double'
                ? t('双击位置')
                : t('点击位置')
          return (
            <div className="flow-marker-layer">
              {showRegion && region ? (
                <div
                  className="flow-marker-region"
                  style={{
                    left: region.x * screenWidth,
                    top: region.y * screenHeight,
                    width: region.width * screenWidth,
                    height: region.height * screenHeight
                  }}
                >
                  <span className="flow-marker-label">
                    {t('{name} · 操作区域', { name: nodeLabel(selectedNode) })}
                  </span>
                  <span className="flow-marker-size">
                    {Math.round(region.width * 100)}% × {Math.round(region.height * 100)}%
                  </span>
                </div>
              ) : null}
              {showPoints ? (
                <>
                  {selectedNode.mouseAction === 'drag' ? (
                    <svg
                      className="flow-marker-lines"
                      width={screenWidth}
                      height={screenHeight}
                      viewBox={'0 0 ' + screenWidth + ' ' + screenHeight}
                    >
                      <line
                        x1={from.x * screenWidth}
                        y1={from.y * screenHeight}
                        x2={to.x * screenWidth}
                        y2={to.y * screenHeight}
                      />
                    </svg>
                  ) : null}
                  <div
                    className={`flow-marker-point ${from.x > 0.82 ? 'flip' : ''}`}
                    style={{ left: from.x * screenWidth, top: from.y * screenHeight }}
                  >
                    <span className="flow-marker-point-dot" />
                    <span className="flow-marker-point-label">
                      {pointLabel} · {Math.round(from.x * 100)}%, {Math.round(from.y * 100)}%
                    </span>
                  </div>
                  {selectedNode.mouseAction === 'drag' ? (
                    <div
                      className={`flow-marker-point ${to.x > 0.82 ? 'flip' : ''}`}
                      style={{ left: to.x * screenWidth, top: to.y * screenHeight }}
                    >
                      <span className="flow-marker-point-dot" />
                      <span className="flow-marker-point-label">
                        {t('终点 · {x}%, {y}%', {
                          x: Math.round(to.x * 100),
                          y: Math.round(to.y * 100)
                        })}
                      </span>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          )
        })()
      ) : null}

      {editMode ? (
        <div className="flow-toolbar flow-ui" onPointerDown={(event) => event.stopPropagation()}>
          <span className="flow-toolbar-name">
            {t('{name} · {n} 个节点', {
              name: flowName || t('未命名全能操作流'),
              n: nodes.length
            })}
          </span>
          <div className="flow-toolbar-actions">
            <button type="button" className="flow-btn" onClick={switchMode}>
              {t('正常操作')}
            </button>
            <button
              type="button"
              className="flow-btn primary"
              disabled={nodes.length === 0}
              onClick={openRun}
            >
              {t('运行')}
            </button>
            <button
              type="button"
              className="flow-btn ghost"
              onClick={() => void window.qxai.flow.close()}
            >
              {t('关闭')}
            </button>
          </div>
        </div>
      ) : null}

      {picking ? (
        <div
          className="flow-picking"
          onPointerDown={(event) => {
            event.stopPropagation()
            handlePick(event.clientX, event.clientY)
          }}
        >
          <div className="flow-picking-hint">
            {t('点击屏幕上要操作的位置 · Esc 取消')}
          </div>
        </div>
      ) : null}

      {regionPicking ? (
        <div
          className="flow-picking flow-region-picking"
          onPointerDown={(event) => {
            event.stopPropagation()
            regionStart.current = { x: event.clientX, y: event.clientY }
            setRegionBox({ x: event.clientX, y: event.clientY, width: 0, height: 0 })
          }}
          onPointerMove={(event) => {
            const start = regionStart.current
            if (!start) return
            setRegionBox(boxBetween(start, { x: event.clientX, y: event.clientY }))
          }}
          onPointerUp={(event) => {
            const start = regionStart.current
            regionStart.current = null
            if (!start) return
            const box = boxBetween(start, { x: event.clientX, y: event.clientY })
            setRegionBox(null)
            if (box.width < 8 || box.height < 8) return
            commitRegion(regionPicking, box)
            setRegionPicking(null)
          }}
          onPointerCancel={() => {
            regionStart.current = null
            setRegionBox(null)
          }}
        >
          <div className="flow-picking-hint">{t('拖动框选屏幕区域 · Esc 取消')}</div>
          {regionBox ? (
            <div
              className="flow-region-box"
              style={{
                left: regionBox.x,
                top: regionBox.y,
                width: regionBox.width,
                height: regionBox.height
              }}
            />
          ) : null}
        </div>
      ) : null}

      {dialog ? (
        <div
          className="flow-dialog-backdrop flow-ui"
          onPointerDown={(event) => {
            event.stopPropagation()
            if (event.target === event.currentTarget) setDialog(false)
          }}
        >
          <div className="flow-dialog">
            <div className="flow-dialog-head">
              <div>
                <strong>{t('运行全能操作流')}</strong>
                <span>
                  {t('{n} 个节点', { n: nodes.length })}
                  {hasAiNode ? t(' · 包含 AI 节点') : ''}
                </span>
              </div>
              <button
                type="button"
                className="icon-button small"
                title={t('返回')}
                onClick={() => setDialog(false)}
              >
                <CloseIcon width={14} height={14} />
              </button>
            </div>

            <label className="flow-field">
              <span>{t('重复次数')}</span>
              <input
                type="number"
                min={1}
                max={MAX_REPEAT}
                step={1}
                value={repeat}
                onChange={(event) =>
                  setRepeat(Math.round(clamp(Number(event.target.value) || 1, 1, MAX_REPEAT)))
                }
              />
            </label>

            <label className="flow-check">
              <input
                type="checkbox"
                checked={newDesktop}
                onChange={(event) => setNewDesktop(event.target.checked)}
              />
              {t('后台隔离执行（我换到新桌面）')}
            </label>
            {newDesktop ? (
              <p className="flow-hint">
                {t('会把您切到「QxAI 工作区」虚拟桌面，操作流留在原桌面继续运行。后台模式不移动鼠标、不抢前台，您可以在新桌面正常工作；右下角浮条可随时切换桌面或中断。')}
              </p>
            ) : null}

            {hasAiNode ? (
              <label className="flow-field">
                <span>{t('关联会话（AI 节点上下文）')}</span>
                <select
                  value={conversationId}
                  onChange={(event) => setConversationId(event.target.value)}
                >
                  <option value="__new__">{t('新建会话')}</option>
                  {conversations.map((conversation) => (
                    <option key={conversation.id} value={conversation.id}>
                      {conversation.title} ·{' '}
                      {t('{n} 条消息', { n: conversation.messageCount })}
                    </option>
                  ))}
                  {conversationId !== '__new__' &&
                  !conversations.some((item) => item.id === conversationId) ? (
                    <option value={conversationId}>{t('原会话（已删除或为空）')}</option>
                  ) : null}
                </select>
              </label>
            ) : null}

            <label className="flow-check">
              <input
                type="checkbox"
                checked={saveChecked}
                onChange={(event) => setSaveChecked(event.target.checked)}
              />
              {t('保存此操作流')}
            </label>
            {saveChecked ? (
              <label className="flow-field">
                <span>{t('操作流名称')}</span>
                <input
                  type="text"
                  maxLength={80}
                  value={saveName}
                  placeholder={t('全能操作流 {n} 节点', { n: nodes.length })}
                  onChange={(event) => setSaveName(event.target.value)}
                />
              </label>
            ) : null}

            <p className="flow-hint">
              {t('执行时窗口会让出鼠标；完成后自动回到编辑器。按 Alt 可以在编辑和正常操作之间切换。连线可以连成循环（倒回），AI 判断节点按选中的结果端口走不同分支；差异观察会在区域变化前一直等待。')}
            </p>

            <div className="flow-dialog-actions">
              <button type="button" className="flow-btn ghost" onClick={() => setDialog(false)}>
                {t('返回')}
              </button>
              <button type="button" className="flow-btn primary" onClick={() => void startRun()}>
                {t('开始执行')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {approvalModal}

      {notice ? <div className="flow-toast">{notice}</div> : null}
      {status ? <div className="flow-toast success">{status}</div> : null}
    </div>
  )
}
