import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolFlowStore, normalizeFlow, normalizeStep } from '../../src/main/tools/flowStore'
import type { ToolFlow } from '../../src/shared/types'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeStore(): { store: ToolFlowStore; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'qxai-tools-'))
  dirs.push(dir)
  const path = join(dir, 'flows.json')
  return { store: new ToolFlowStore(path), path }
}

function makeFlow(overrides: Partial<ToolFlow> = {}): ToolFlow {
  return {
    id: 'flow-1',
    name: '测试流程',
    repeat: 2,
    createdAt: 1,
    updatedAt: 1,
    steps: [
      { id: 'a', kind: 'click', x: 0.25, y: 0.5, delayMs: 500 },
      { id: 'b', kind: 'ai', x: 0.5, y: 0.6, delayMs: 700, prompt: '写点东西', screenshot: true }
    ],
    ...overrides
  }
}

describe('tool flow normalization', () => {
  it('clamps coordinates and fills defaults', () => {
    const step = normalizeStep({
      id: 'x',
      kind: 'ai',
      x: 3,
      y: -1,
      delayMs: 999999,
      prompt: 'p'
    })
    expect(step).toMatchObject({
      id: 'x',
      kind: 'ai',
      x: 1,
      y: 0,
      delayMs: 60000,
      prompt: 'p',
      screenshot: true,
      pressEnter: false
    })
  })

  it('drops invalid steps and caps repeat', () => {
    const flow = normalizeFlow({
      id: 'f',
      name: 'n',
      repeat: 999,
      steps: [null, { kind: 'click', x: 0.2, y: 0.3 }, { kind: 'ai', x: 0.1, y: 0.1 }]
    })
    expect(flow?.repeat).toBe(100)
    expect(flow?.steps).toHaveLength(2)
    expect(flow?.steps[0].kind).toBe('click')
    expect(flow?.steps[1].kind).toBe('ai')
    expect(flow?.kind).toBe('simple')
  })

  it('normalizes universal graphs and drops invalid edges', () => {
    const flow = normalizeFlow({
      id: 'g',
      name: '图',
      kind: 'universal',
      graph: {
        nodes: [
          {
            id: 'a',
            kind: 'key',
            x: 10,
            y: 20,
            delayMs: 500,
            keys: 'ctrl+s',
            width: 9999,
            height: 10,
            collapsed: true
          },
          {
            id: 'b',
            kind: 'mouse',
            x: 300,
            y: 200,
            delayMs: -5,
            button: 'right',
            mouseAction: 'drag',
            from: { x: 0.2, y: 0.3 },
            to: { x: 0.8, y: 0.9 },
            holdMs: 900
          },
          { id: 'c', kind: 'aiTool', x: 1, y: 2, delayMs: 0, toolNames: ['agent_click', 3] }
        ],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'c' },
          { from: 'a', to: 'missing' },
          { from: 'a', to: 'a' },
          { from: 'b', to: 'c' }
        ],
        viewport: { x: 30, y: 40, zoom: 9 }
      }
    })
    expect(flow?.kind).toBe('universal')
    expect(flow?.graph?.nodes).toHaveLength(3)
    expect(flow?.graph?.edges).toHaveLength(2)
    expect(flow?.graph?.viewport).toEqual({ x: 30, y: 40, zoom: 1.8 })
    const mouse = flow?.graph?.nodes.find((node) => node.id === 'b')
    expect(mouse).toMatchObject({
      kind: 'mouse',
      button: 'right',
      mouseAction: 'drag',
      delayMs: 0,
      holdMs: 900,
      from: { x: 0.2, y: 0.3 },
      to: { x: 0.8, y: 0.9 }
    })
    const ai = flow?.graph?.nodes.find((node) => node.id === 'c')
    expect(ai?.toolNames).toEqual(['agent_click'])

    const card = flow?.graph?.nodes.find((node) => node.id === 'a')
    expect(card).toMatchObject({ width: 560, height: 140, collapsed: true })
    expect(ai?.width).toBeUndefined()
    expect(ai?.height).toBeUndefined()
    expect(ai?.collapsed).toBeUndefined()
  })

  it('normalizes judge, window, region, diff and parallel nodes', () => {
    const flow = normalizeFlow({
      id: 'g2',
      name: '新节点',
      kind: 'universal',
      graph: {
        nodes: [
          {
            id: 'judge',
            kind: 'aiJudge',
            x: 0,
            y: 0,
            delayMs: 0,
            prompt: '判断',
            judgeResults: [
              { id: 'yes', name: '是', condition: '满足' },
              { id: 'yes', name: '重复', condition: '重复 id' }
            ],
            target: { mode: 'window', windowTitle: '微信', windowHwnd: 123, focus: false }
          },
          {
            id: 'win',
            kind: 'windowAi',
            x: 0,
            y: 100,
            delayMs: 0,
            prompt: '窗口操作',
            target: { mode: 'screen', windowTitle: '记事本' }
          },
          {
            id: 'region',
            kind: 'regionAi',
            x: 0,
            y: 200,
            delayMs: 0,
            prompt: '区域操作',
            target: { region: { x: 0.9, y: 0.9, width: 0.5, height: 0.5 } }
          },
          {
            id: 'diff',
            kind: 'diffWatch',
            x: 0,
            y: 300,
            delayMs: 0,
            pollMs: 10,
            changeThreshold: 999,
            target: { mode: 'region', region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } }
          },
          {
            id: 'parallel',
            kind: 'parallel',
            x: 0,
            y: 400,
            delayMs: 0,
            parallelCount: 9,
            conflictPolicy: 'unknown'
          }
        ],
        edges: [
          { from: 'judge', to: 'win', port: 'yes' },
          { from: 'parallel', to: 'judge', port: 'b0' },
          { from: 'winner', to: 'judge' }
        ]
      }
    })
    const nodes = flow?.graph?.nodes ?? []
    const judge = nodes.find((node) => node.id === 'judge')
    expect(judge?.judgeResults).toHaveLength(2)
    expect(judge?.judgeResults?.[0].id).toBe('yes')
    expect(judge?.judgeResults?.[1].id).not.toBe('yes')
    expect(judge?.target).toMatchObject({
      mode: 'window',
      windowTitle: '微信',
      windowHwnd: 123,
      focus: false
    })

    expect(nodes.find((node) => node.id === 'win')?.target?.mode).toBe('window')
    const region = nodes.find((node) => node.id === 'region')?.target?.region
    expect(region?.x).toBe(0.9)
    expect(region?.y).toBe(0.9)
    expect(region?.width).toBeCloseTo(0.1)
    expect(region?.height).toBeCloseTo(0.1)
    const diff = nodes.find((node) => node.id === 'diff')
    expect(diff?.pollMs).toBe(250)
    expect(diff?.changeThreshold).toBe(100)
    const parallel = nodes.find((node) => node.id === 'parallel')
    expect(parallel?.parallelCount).toBe(6)
    expect(parallel?.conflictPolicy).toBe('queue')

    const edges = flow?.graph?.edges ?? []
    expect(edges).toHaveLength(2)
    expect(edges.find((edge) => edge.from === 'judge')?.port).toBe('yes')
    expect(edges.find((edge) => edge.from === 'parallel')?.port).toBe('b0')
  })
})

describe('ToolFlowStore', () => {
  it('persists, lists newest first and removes flows', () => {
    const { store, path } = makeStore()
    const first = store.save(makeFlow({ createdAt: 10 }))
    const second = store.save(
      makeFlow({ id: 'flow-2', name: '第二个', createdAt: 20, updatedAt: 20 })
    )
    expect(store.list().map((flow) => flow.id)).toEqual([second.id, first.id])

    const reopened = new ToolFlowStore(path)
    expect(reopened.list()).toHaveLength(2)
    expect(reopened.get(first.id)?.name).toBe('测试流程')

    reopened.remove(first.id)
    expect(reopened.list().map((flow) => flow.id)).toEqual([second.id])
  })

  it('keeps creation time when updating an existing flow', () => {
    const { store } = makeStore()
    const saved = store.save(makeFlow({ createdAt: 123 }))
    const updated = store.save({ ...saved, name: '改名' })
    expect(updated.createdAt).toBe(123)
    expect(updated.name).toBe('改名')
    expect(store.list()).toHaveLength(1)
  })
})
