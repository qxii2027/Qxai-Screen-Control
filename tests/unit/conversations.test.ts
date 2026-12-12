import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConversationStore, deriveTitle } from '../../src/main/storage/conversations'
import type { Conversation } from '../../src/shared/types'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'qxai-conv-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('deriveTitle', () => {
  it('collapses whitespace and truncates', () => {
    expect(deriveTitle('  hello   world  ')).toBe('hello world')
    expect(deriveTitle('a'.repeat(40))).toBe(`${'a'.repeat(24)}…`)
  })

  it('falls back for empty text', () => {
    expect(deriveTitle('   ')).toBe('新会话')
  })
})

describe('ConversationStore', () => {
  it('creates and loads a conversation', () => {
    const store = new ConversationStore(tempDir())
    const created = store.create()
    expect(created.id).toBeTruthy()
    expect(store.get(created.id)?.title).toBe('新会话')
    // Empty conversations stay in memory and are not listed or persisted.
    expect(store.list()).toHaveLength(0)
    created.messages.push({ id: 'm1', role: 'user', content: 'hi', createdAt: Date.now() })
    store.save(created)
    expect(store.list()).toHaveLength(1)
  })

  it('lists newest first', () => {
    const store = new ConversationStore(tempDir())
    const first = store.create('first')
    const second = store.create('second')
    first.messages.push({ id: 'm1', role: 'user', content: '1', createdAt: Date.now() })
    second.messages.push({ id: 'm2', role: 'user', content: '2', createdAt: Date.now() })
    first.updatedAt = Date.now() + 1000
    store.save(first)
    second.updatedAt = Date.now()
    store.save(second)
    expect(store.list().map((c) => c.title)[0]).toBe('first')
  })

  it('renames and removes', () => {
    const store = new ConversationStore(tempDir())
    const created = store.create()
    store.rename(created.id, '重命名')
    expect(store.get(created.id)?.title).toBe('重命名')
    store.remove(created.id)
    expect(store.get(created.id)).toBeNull()
  })

  it('persists messages and history', () => {
    const dir = tempDir()
    const store = new ConversationStore(dir)
    const c = store.create()
    c.messages.push({ id: 'm1', role: 'user', content: '你好', createdAt: Date.now() })
    c.history.push({ role: 'user', content: '你好' })
    store.save(c)

    const reloaded = new ConversationStore(dir).get(c.id) as Conversation
    expect(reloaded.messages).toHaveLength(1)
    expect(reloaded.history).toEqual([{ role: 'user', content: '你好' }])
  })

  it('ignores corrupt files', () => {
    const dir = tempDir()
    const store = new ConversationStore(dir)
    const c = store.create()
    writeFileSync(join(dir, `${c.id}.json`), '{ broken')
    expect(store.list()).toHaveLength(0)
  })

  it('rejects path traversal ids', () => {
    const store = new ConversationStore(tempDir())
    expect(store.get('../../evil')).toBeNull()
    expect(() => store.remove('../../evil')).not.toThrow()
  })

  it('round-trips a saved conversation through disk', () => {
    const dir = tempDir()
    const store = new ConversationStore(dir)
    const c = store.create()
    c.history.push({ role: 'user', content: 'hi' })
    c.messages.push({ id: 'a', role: 'user', content: 'hi', createdAt: 1 })
    store.save(c)
    const raw = readFileSync(join(dir, `${c.id}.json`), 'utf8')
    expect(JSON.parse(raw).id).toBe(c.id)
  })
})
