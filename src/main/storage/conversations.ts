import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Conversation, ConversationSummary } from '@shared/types'
import { deriveTitle } from '@shared/format'

export { deriveTitle }

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

function isConversation(value: unknown): value is Conversation {
  const c = value as Partial<Conversation>
  return (
    typeof c?.id === 'string' &&
    typeof c.title === 'string' &&
    typeof c.createdAt === 'number' &&
    typeof c.updatedAt === 'number' &&
    Array.isArray(c.messages) &&
    Array.isArray(c.history)
  )
}

export class ConversationStore {
  private readonly dir: string
  /** New, still-empty conversations live here until their first message. */
  private readonly drafts = new Map<string, Conversation>()

  constructor(dir: string) {
    this.dir = dir
    mkdirSync(dir, { recursive: true })
  }

  list(): ConversationSummary[] {
    let files: string[] = []
    try {
      files = readdirSync(this.dir).filter((name) => name.endsWith('.json'))
    } catch {
      return []
    }

    const summaries: ConversationSummary[] = []
    for (const file of files) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(join(this.dir, file), 'utf8'))
        if (!isConversation(parsed)) continue
        if (parsed.messages.length === 0) continue
        summaries.push({
          id: parsed.id,
          title: parsed.title,
          createdAt: parsed.createdAt,
          updatedAt: parsed.updatedAt,
          messageCount: parsed.messages.length
        })
      } catch {
        // Ignore corrupt conversation files.
      }
    }
    return summaries.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  get(id: string): Conversation | null {
    if (!ID_PATTERN.test(id)) return null
    const draft = this.drafts.get(id)
    if (draft) return draft
    const path = this.pathFor(id)
    if (!existsSync(path)) return null
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
      if (!isConversation(parsed)) return null
      return parsed
    } catch {
      return null
    }
  }

  create(title = '新会话'): Conversation {
    const now = Date.now()
    const conversation: Conversation = {
      id: randomUUID(),
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
      history: []
    }
    this.drafts.set(conversation.id, conversation)
    return conversation
  }

  save(conversation: Conversation): void {
    if (!ID_PATTERN.test(conversation.id)) return
    if (conversation.messages.length === 0) {
      this.drafts.set(conversation.id, conversation)
      rmSync(this.pathFor(conversation.id), { force: true })
      return
    }
    this.drafts.delete(conversation.id)
    mkdirSync(this.dir, { recursive: true })
    const path = this.pathFor(conversation.id)
    const tmp = `${path}.tmp`
    writeFileSync(tmp, JSON.stringify(conversation, null, 2), 'utf8')
    renameSync(tmp, path)
  }

  rename(id: string, title: string): void {
    const conversation = this.get(id)
    if (!conversation) return
    conversation.title = title.trim() || '新会话'
    conversation.updatedAt = Date.now()
    this.save(conversation)
  }

  remove(id: string): void {
    if (!ID_PATTERN.test(id)) return
    this.drafts.delete(id)
    rmSync(this.pathFor(id), { force: true })
  }

  private pathFor(id: string): string {
    return join(this.dir, `${id}.json`)
  }
}
