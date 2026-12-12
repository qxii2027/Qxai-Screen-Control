/**
 * Some OpenAI-compatible providers (notably DeepSeek-compatible gateways) leak
 * their native tool-call markup as plain assistant text instead of returning
 * `tool_calls`. The markup looks like:
 *
 *   <｜｜DSML｜｜ calls>
 *   <｜｜DSML｜｜ invoke name="agent_click">
 *   <｜｜DSML｜｜ parameter name="x" string="false">0.4</｜｜DSML｜｜ parameter>
 *   </｜｜DSML｜｜ invoke>
 *   </｜｜DSML｜｜ calls>
 *
 * This filter removes such blocks from the visible stream and parses them into
 * ordinary tool calls so the runtime can execute them (or refuse them in Say
 * mode). It also accepts ASCII pipe variants (`<||DSML||`).
 */

export interface DsmlCall {
  name: string
  arguments: Record<string, unknown>
}

const MARKER = /<[｜|]+DSML[｜|]+/i
const END_CALLS = /<\/[｜|]+DSML[｜|]+\s*(?:tool[▁_]?calls|calls)\s*>/i
const INVOKE_START =
  /<[｜|]+DSML[｜|]+\s*invoke\s+name\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi
const PARAMETER =
  /<[｜|]+DSML[｜|]+\s*parameter\s+name\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))([^>]*)>([\s\S]*?)<\/[｜|]+DSML[｜|]+\s*parameter\s*>/gi

/** Characters held back so a marker split across chunks is not emitted. */
const LOOKBEHIND = 16

export function parseDsmlCalls(block: string): DsmlCall[] {
  const calls: DsmlCall[] = []
  const starts = [...block.matchAll(INVOKE_START)]
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const name = start[1] || start[2] || start[3] || ''
    if (!name) continue
    const from = (start.index ?? 0) + start[0].length
    const to = index + 1 < starts.length ? (starts[index + 1].index ?? block.length) : block.length
    const segment = block.slice(from, to)
    const args: Record<string, unknown> = {}
    for (const match of segment.matchAll(PARAMETER)) {
      const paramName = match[1] || match[2] || match[3] || ''
      if (!paramName) continue
      const attrs = match[4] ?? ''
      const rawValue = decodeEntities(match[5] ?? '').trim()
      const isString = /string\s*=\s*["']?true["']?/i.test(attrs)
      args[paramName] = isString ? rawValue : parseScalar(rawValue)
    }
    calls.push({ name, arguments: args })
  }
  return calls
}

/** Removes DSML blocks from already-complete text (non-streaming fallback). */
export function stripDsml(text: string): string {
  const calls: DsmlCall[] = []
  return filterText(text, calls)
}

function filterText(input: string, calls: DsmlCall[]): string {
  let output = ''
  let rest = input
  for (;;) {
    const open = MARKER.exec(rest)
    if (!open) break
    output += rest.slice(0, open.index)
    const afterOpen = rest.slice(open.index + open[0].length)
    const close = END_CALLS.exec(afterOpen)
    if (!close) {
      // Unterminated block: drop the remainder rather than show raw markup.
      calls.push(...parseDsmlCalls(afterOpen))
      rest = ''
      break
    }
    const block = afterOpen.slice(0, close.index + close[0].length)
    calls.push(...parseDsmlCalls(block))
    rest = afterOpen.slice(close.index + close[0].length)
  }
  return output + rest
}

export class DsmlFilter {
  private pending = ''
  private block = ''
  private inBlock = false
  private readonly calls: DsmlCall[] = []

  /** Push a stream chunk; returns the visible text that is safe to display. */
  push(chunk: string): string {
    if (!chunk) return ''
    this.pending += chunk
    let output = ''
    for (;;) {
      if (!this.inBlock) {
        const open = MARKER.exec(this.pending)
        if (!open) {
          const keep = Math.min(this.pending.length, LOOKBEHIND)
          output += this.pending.slice(0, this.pending.length - keep)
          this.pending = this.pending.slice(this.pending.length - keep)
          break
        }
        output += this.pending.slice(0, open.index)
        this.pending = this.pending.slice(open.index + open[0].length)
        this.inBlock = true
        this.block = ''
      }
      const combined = this.block + this.pending
      const close = END_CALLS.exec(combined)
      if (!close) {
        this.block = combined
        this.pending = ''
        break
      }
      const block = combined.slice(0, close.index + close[0].length)
      this.pending = combined.slice(close.index + close[0].length)
      this.calls.push(...parseDsmlCalls(block))
      this.block = ''
      this.inBlock = false
    }
    return output
  }

  /** Flush remaining text at end of stream and strip an unterminated block. */
  flush(): string {
    if (this.inBlock) {
      this.calls.push(...parseDsmlCalls(this.block + this.pending))
      this.block = ''
      this.pending = ''
      return ''
    }
    const rest = this.pending
    this.pending = ''
    return rest
  }

  /** Returns and clears tool calls parsed from complete DSML blocks. */
  takeCalls(): DsmlCall[] {
    return this.calls.splice(0, this.calls.length)
  }
}

function parseScalar(value: string): unknown {
  if (!value) return ''
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}
