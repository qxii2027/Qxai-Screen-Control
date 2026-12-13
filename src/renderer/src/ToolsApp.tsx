import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ConversationSummary,
  ToolFlow,
  ToolFlowStep,
  ToolsDonePayload,
  ToolsInitPayload,
  ToolsRunState
} from '@shared/types'
import { CheckIcon, CloseIcon, TrashIcon } from './components/icons'
import { useI18n } from './i18n'

const DEFAULT_DELAY = 500
const MAX_STEPS = 60
const MAX_REPEAT = 100

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function newId(): string {
  return `step-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function newFlowId(): string {
  return `flow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function formatPosition(step: ToolFlowStep): string {
  return `${Math.round(step.x * 100)}%, ${Math.round(step.y * 100)}%`
}

/** Full-screen Tools editor and runner UI. */
export function ToolsApp(): React.JSX.Element {
  const { t } = useI18n()
  const initialized = useRef(false)
  const localFlowId = useRef(newFlowId())
  const clearTimer = useRef<number | null>(null)
  const statusTimer = useRef<number | null>(null)
  const [steps, setSteps] = useState<ToolFlowStep[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [flowId, setFlowId] = useState('')
  const [flowName, setFlowName] = useState('')
  const [createdAt, setCreatedAt] = useState(Date.now())
  const [repeat, setRepeat] = useState(1)
  const [newDesktop, setNewDesktop] = useState(false)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [targetConversationId, setTargetConversationId] = useState('__new__')
  const [altDown, setAltDown] = useState(false)
  const [running, setRunning] = useState(false)
  const [runState, setRunState] = useState<ToolsRunState | null>(null)
  const [dialog, setDialog] = useState<'none' | 'finish'>('none')
  const [saveChecked, setSaveChecked] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [status, setStatus] = useState('')
  const [notice, setNotice] = useState('')
  const [clearArmed, setClearArmed] = useState(false)

  const selectedStep = steps.find((step) => step.id === selectedId) ?? null

  const refreshConversations = useCallback(async (): Promise<void> => {
    try {
      setConversations(await window.qxai.conversations.list())
    } catch {
      setConversations([])
    }
  }, [])

  useEffect(() => {
    void refreshConversations()
    return window.qxai.conversations.onChanged(() => {
      void refreshConversations()
    })
  }, [refreshConversations])

  const applyInit = useCallback((payload: ToolsInitPayload) => {
    if (initialized.current) return
    initialized.current = true
    if (payload.flow) {
      setSteps(payload.flow.steps)
      setFlowId(payload.flow.id)
      setFlowName(payload.flow.name)
      setCreatedAt(payload.flow.createdAt)
      setRepeat(payload.flow.repeat || 1)
      setNewDesktop(payload.flow.runOnNewDesktop === true)
      setSaveChecked(true)
      setSaveName(payload.flow.name)
      setTargetConversationId(payload.flow.conversationId || '__new__')
    }
    if (payload.mode === 'use') setDialog('finish')
  }, [])

  useEffect(() => {
    const offs = [
      window.qxai.tools.onInit((payload) => applyInit(payload)),
      window.qxai.tools.onAlt((payload) => setAltDown(payload.down)),
      window.qxai.tools.onRunBegin(() => {
        setRunning(true)
        setRunState(null)
        setDialog('none')
        setSelectedId(null)
        setStatus('')
      }),
      window.qxai.tools.onRunState((state) => {
        setRunning(state.running)
        setRunState(state)
      }),
      window.qxai.tools.onDone((payload: ToolsDonePayload) => {
        setRunning(false)
        setRunState(null)
        if (payload.flow) {
          setFlowId(payload.flow.id)
          setFlowName(payload.flow.name)
          setCreatedAt(payload.flow.createdAt)
          setSaveName(payload.flow.name)
          setNewDesktop(payload.flow.runOnNewDesktop === true)
          if (payload.flow.conversationId) {
            setTargetConversationId(payload.flow.conversationId)
          }
        }
        void refreshConversations()
        showStatus(
          payload.ok
            ? t('执行完成（{repeat} 轮）', { repeat })
            : t('执行失败：{error}', { error: payload.error ?? t('未知错误') })
        )
      })
    ]
    void window.qxai.tools.initData().then((payload) => {
      if (payload) applyInit(payload)
    })
    return () => {
      for (const off of offs) off()
    }
  }, [applyInit, repeat, refreshConversations])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    return () => {
      if (clearTimer.current) window.clearTimeout(clearTimer.current)
      if (statusTimer.current) window.clearTimeout(statusTimer.current)
    }
  }, [])

  const showStatus = (text: string): void => {
    setStatus(text)
    if (statusTimer.current) window.clearTimeout(statusTimer.current)
    statusTimer.current = window.setTimeout(() => setStatus(''), 5000)
  }

  // Keep the main process informed about which parts of the transparent window
  // should intercept the mouse. Everything else stays click-through.
  useEffect(() => {
    const send = (): void => {
      if (running) {
        window.qxai.tools.setZones([])
        return
      }
      if (dialog === 'finish') {
        window.qxai.tools.setZones([
          { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
        ])
        return
      }
      const zones: { x: number; y: number; width: number; height: number }[] = []
      const nodes = document.querySelectorAll<HTMLElement>('.tools-node')
      for (const node of nodes) {
        const rect = node.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
          zones.push({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
        }
      }
      for (const selector of ['.tools-toolbar', '.tools-inspector']) {
        const element = document.querySelector<HTMLElement>(selector)
        if (!element) continue
        const rect = element.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
          zones.push({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
        }
      }
      window.qxai.tools.setZones(zones)
    }
    const frame = requestAnimationFrame(send)
    window.addEventListener('resize', send)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', send)
    }
  }, [steps, selectedId, dialog, running, altDown, notice])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (dialog === 'finish') {
        setDialog('none')
        return
      }
      if (selectedId) {
        setSelectedId(null)
        return
      }
      if (!running) void window.qxai.tools.close()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialog, selectedId, running])

  const addStep = (x: number, y: number): void => {
    if (steps.length >= MAX_STEPS) {
      setNotice(t('最多添加 {n} 个操作节点', { n: MAX_STEPS }))
      return
    }
    const step: ToolFlowStep = {
      id: newId(),
      kind: 'click',
      x: clamp(x, 0, 1),
      y: clamp(y, 0, 1),
      delayMs: DEFAULT_DELAY
    }
    setSteps((previous) => [...previous, step])
    setSelectedId(step.id)
    setClearArmed(false)
  }

  const handleRootPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (running || dialog === 'finish') return
    if ((event.target as HTMLElement).closest('.tools-ui')) return
    if (!altDown && !event.altKey) return
    event.preventDefault()
    addStep(
      event.clientX / Math.max(1, window.innerWidth),
      event.clientY / Math.max(1, window.innerHeight)
    )
  }

  const patchStep = (id: string, patch: Partial<ToolFlowStep>): void => {
    setSteps((previous) =>
      previous.map((step) => (step.id === id ? { ...step, ...patch } : step))
    )
  }

  const removeStep = (id: string): void => {
    setSteps((previous) => previous.filter((step) => step.id !== id))
    setSelectedId((current) => (current === id ? null : current))
  }

  const switchKind = (kind: 'click' | 'ai'): void => {
    if (!selectedStep) return
    patchStep(selectedStep.id, {
      kind,
      ...(kind === 'ai'
        ? {
            prompt: selectedStep.prompt ?? '',
            screenshot: selectedStep.screenshot !== false,
            pressEnter: selectedStep.pressEnter === true
          }
        : {})
    })
  }

  const clearSteps = (): void => {
    if (steps.length === 0) return
    if (!clearArmed) {
      setClearArmed(true)
      if (clearTimer.current) window.clearTimeout(clearTimer.current)
      clearTimer.current = window.setTimeout(() => setClearArmed(false), 2600)
      return
    }
    setSteps([])
    setSelectedId(null)
    setClearArmed(false)
    if (clearTimer.current) {
      window.clearTimeout(clearTimer.current)
      clearTimer.current = null
    }
  }

  const buildFlow = (conversationId = targetConversationId): ToolFlow => ({
    id: flowId || localFlowId.current,
    name: flowName || saveName.trim() || t('操作流 {n} 步', { n: steps.length }),
    steps,
    repeat: Math.round(clamp(repeat, 1, MAX_REPEAT)),
    ...(newDesktop ? { runOnNewDesktop: true } : {}),
    ...(conversationId && conversationId !== '__new__' ? { conversationId } : {}),
    createdAt,
    updatedAt: Date.now()
  })

  const openFinish = (): void => {
    if (steps.length === 0) {
      setNotice(t('请先用 Alt+点击添加操作节点'))
      return
    }
    setSelectedId(null)
    setSaveName((current) => current || flowName || t('操作流 {n} 步', { n: steps.length }))
    void refreshConversations()
    setDialog('finish')
  }

  const startRun = async (): Promise<void> => {
    if (steps.length === 0) return
    let conversationId = targetConversationId
    const needsConversation = steps.some((step) => step.kind === 'ai')
    if (needsConversation && (!conversationId || conversationId === '__new__')) {
      try {
        const created = await window.qxai.conversations.create()
        conversationId = created.id
        setTargetConversationId(created.id)
        await refreshConversations()
      } catch {
        setNotice(t('无法创建关联会话'))
        return
      }
    }
    if (!needsConversation) conversationId = '__new__'
    const total = Math.round(clamp(repeat, 1, MAX_REPEAT))
    const payloadFlow = buildFlow(conversationId)
    setNotice('')
    setDialog('none')
    setRunning(true)
    setRunState(null)
    try {
      const result = await window.qxai.tools.run({
        flow: payloadFlow,
        repeat: total,
        save:
          saveChecked && saveName.trim()
            ? { name: saveName.trim() }
            : saveChecked
              ? { name: payloadFlow.name }
              : null
      })
      if (!result.ok) {
        setRunning(false)
        setNotice(result.error ?? t('无法启动操作流'))
        setDialog('finish')
      }
    } catch (error) {
      setRunning(false)
      setNotice(error instanceof Error ? error.message : String(error))
      setDialog('finish')
    }
  }

  return (
    <div
      className={`tools-root ${altDown ? 'alt-active' : ''} ${running ? 'is-running' : ''}`}
      onPointerDown={handleRootPointerDown}
    >
      {!running ? <div className="tools-dim" aria-hidden /> : null}

      {!running ? (
        <div className="tools-top-hint">
          <span className="tools-key">Alt</span>
          <span>{t('按住并点击屏幕上的位置添加操作节点')}</span>
          {altDown ? <span className="tools-alt-live">{t('现在可以点击添加')}</span> : null}
        </div>
      ) : null}

      {!running
        ? steps.map((step, index) => (
            <button
              key={step.id}
              type="button"
              className={`tools-node tools-ui ${selectedId === step.id ? 'selected' : ''} ${
                step.kind === 'ai' ? 'ai' : ''
              }`}
              style={{ left: `${step.x * 100}%`, top: `${step.y * 100}%` }}
              title={t('节点 {n}：{kind}（{pos}）', {
                n: index + 1,
                kind: t(step.kind === 'ai' ? '让 AI 撰写' : '点击'),
                pos: formatPosition(step)
              })}
              onPointerDown={(event) => {
                event.stopPropagation()
                setSelectedId(step.id)
              }}
            >
              <span className="tools-node-index">{index + 1}</span>
              {step.kind === 'ai' ? <span className="tools-node-kind">AI</span> : null}
            </button>
          ))
        : null}

      {!running && selectedStep ? (
        <div className="tools-inspector tools-ui" onPointerDown={(event) => event.stopPropagation()}>
          <div className="tools-inspector-head">
            <div>
              <strong>
                {t('节点 {n}', { n: steps.findIndex((step) => step.id === selectedStep.id) + 1 })}
              </strong>
              <span>{formatPosition(selectedStep)}</span>
            </div>
            <button
              type="button"
              className="icon-button small"
              title={t('关闭')}
              onClick={() => setSelectedId(null)}
            >
              <CloseIcon width={14} height={14} />
            </button>
          </div>

          <div className="tools-segment">
            <button
              type="button"
              className={selectedStep.kind === 'click' ? 'active' : ''}
              onClick={() => switchKind('click')}
            >
              {t('点击')}
            </button>
            <button
              type="button"
              className={selectedStep.kind === 'ai' ? 'active' : ''}
              onClick={() => switchKind('ai')}
            >
              {t('让 AI 撰写')}
            </button>
          </div>

          <label className="tools-field">
            <span>{t('与上一节点的间隔（秒）')}</span>
            <input
              key={`delay-${selectedStep.id}`}
              type="number"
              min={0}
              max={60}
              step={0.1}
              defaultValue={selectedStep.delayMs / 1000}
              onChange={(event) => {
                const seconds = Number(event.target.value)
                if (!Number.isFinite(seconds)) return
                patchStep(selectedStep.id, {
                  delayMs: Math.round(clamp(seconds, 0, 60) * 1000)
                })
              }}
            />
          </label>

          {selectedStep.kind === 'ai' ? (
            <>
              <label className="tools-field">
                <span>{t('提示词')}</span>
                <textarea
                  rows={4}
                  placeholder={t('例如：根据屏幕内容，把搜索框填成今天的天气。')}
                  value={selectedStep.prompt ?? ''}
                  onChange={(event) => patchStep(selectedStep.id, { prompt: event.target.value })}
                />
              </label>
              <label className="tools-check">
                <input
                  type="checkbox"
                  checked={selectedStep.screenshot !== false}
                  onChange={(event) =>
                    patchStep(selectedStep.id, { screenshot: event.target.checked })
                  }
                />
                {t('让 AI 查看当前屏幕')}
              </label>
              <label className="tools-check">
                <input
                  type="checkbox"
                  checked={selectedStep.pressEnter === true}
                  onChange={(event) =>
                    patchStep(selectedStep.id, { pressEnter: event.target.checked })
                  }
                />
                {t('输入后按 Enter')}
              </label>
              <p className="tools-note">
                {t('执行时会把提示词与结果写入「完成」页选择的会话，并使用该会话的历史作为上下文。')}
              </p>
            </>
          ) : (
            <p className="tools-note">
              {t('执行时会直接点击该位置，不调用 AI。')}
            </p>
          )}

          <button
            type="button"
            className="tools-delete"
            onClick={() => removeStep(selectedStep.id)}
          >
            <TrashIcon width={14} height={14} />
            {t('删除节点')}
          </button>
        </div>
      ) : null}

      {!running ? (
        <div className="tools-toolbar tools-ui" onPointerDown={(event) => event.stopPropagation()}>
          <span className="tools-count">
            {steps.length > 0
              ? t('已添加 {n} 个节点', { n: steps.length })
              : t('还没有操作节点')}
          </span>
          <span className="tools-toolbar-tip">{t('点击节点可编辑 · 按住 Alt 继续添加')}</span>
          <div className="tools-toolbar-actions">
            <button
              type="button"
              className="tools-btn"
              disabled={steps.length === 0}
              onClick={clearSteps}
            >
              {clearArmed ? t('确认清空') : t('清空')}
            </button>
            <button type="button" className="tools-btn" onClick={openFinish}>
              <CheckIcon width={14} height={14} />
              {t('完成')}
            </button>
            <button
              type="button"
              className="tools-btn ghost"
              onClick={() => void window.qxai.tools.close()}
            >
              {t('关闭')}
            </button>
          </div>
        </div>
      ) : (
        <div className="tools-running-badge">
          <span className="tools-running-dot" />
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
          </span>
          {runState?.label ? <span className="tools-running-label">{t(runState.label)}</span> : null}
          <span className="tools-running-label">{t('右下角浮条可中断')}</span>
        </div>
      )}

      {dialog === 'finish' ? (
        <div
          className="tools-dialog-backdrop tools-ui"
          onPointerDown={(event) => {
            event.stopPropagation()
            if (event.target === event.currentTarget) setDialog('none')
          }}
        >
          <div className="tools-dialog">
            <div className="tools-dialog-head">
              <div>
                <strong>{t('开始执行')}</strong>
                <span>
                  {t('{n} 个节点', { n: steps.length })}
                  {steps.some((step) => step.kind === 'ai') ? t(' · 包含 AI 撰写') : ''}
                </span>
              </div>
              <button
                type="button"
                className="icon-button small"
                title={t('返回')}
                onClick={() => setDialog('none')}
              >
                <CloseIcon width={14} height={14} />
              </button>
            </div>

            <label className="tools-field">
              <span>{t('重复次数')}</span>
              <input
                type="number"
                min={1}
                max={MAX_REPEAT}
                step={1}
                value={repeat}
                onChange={(event) =>
                  setRepeat(
                    Math.round(clamp(Number(event.target.value) || 1, 1, MAX_REPEAT))
                  )
                }
              />
            </label>

            <label className="tools-check">
              <input
                type="checkbox"
                checked={newDesktop}
                onChange={(event) => setNewDesktop(event.target.checked)}
              />
              {t('后台隔离执行（我换到新桌面）')}
            </label>
            {newDesktop ? (
              <p className="tools-dialog-tip">
                {t('会把您切到「QxAI 工作区」虚拟桌面，操作流留在原桌面继续运行。后台模式不移动鼠标、不抢前台，您可以在新桌面正常工作；右下角浮条可随时切换桌面或中断。')}
              </p>
            ) : null}

            {steps.some((step) => step.kind === 'ai') ? (
              <label className="tools-field">
                <span>{t('关联会话（AI 撰写的上下文）')}</span>
                <select
                  value={targetConversationId}
                  onChange={(event) => setTargetConversationId(event.target.value)}
                >
                  <option value="__new__">{t('新建会话')}</option>
                  {conversations.map((conversation) => (
                    <option key={conversation.id} value={conversation.id}>
                      {conversation.title} ·{' '}
                      {t('{n} 条消息', { n: conversation.messageCount })}
                    </option>
                  ))}
                  {targetConversationId !== '__new__' &&
                  !conversations.some((item) => item.id === targetConversationId) ? (
                    <option value={targetConversationId}>{t('原会话（已删除或为空）')}</option>
                  ) : null}
                </select>
              </label>
            ) : null}

            <label className="tools-check">
              <input
                type="checkbox"
                checked={saveChecked}
                onChange={(event) => setSaveChecked(event.target.checked)}
              />
              {t('保存此操作流')}
            </label>
            {saveChecked ? (
              <label className="tools-field">
                <span>{t('操作流名称')}</span>
                <input
                  type="text"
                  maxLength={80}
                  value={saveName}
                  placeholder={t('操作流 {n} 步', { n: steps.length })}
                  onChange={(event) => setSaveName(event.target.value)}
                />
              </label>
            ) : null}

            <p className="tools-dialog-tip">
              {t('执行时本窗口会暂时隐藏并让出鼠标；完成后自动回到这里，可以继续修改或再次运行。')}
            </p>

            <div className="tools-dialog-actions">
              <button type="button" className="tools-btn ghost" onClick={() => setDialog('none')}>
                {t('返回')}
              </button>
              <button type="button" className="tools-btn primary" onClick={() => void startRun()}>
                {t('开始执行')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {notice ? <div className="tools-toast">{notice}</div> : null}
      {status && !running ? <div className="tools-toast success">{status}</div> : null}
    </div>
  )
}
