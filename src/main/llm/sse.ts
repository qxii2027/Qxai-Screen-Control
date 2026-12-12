export interface SSEMessage {
  event?: string
  data: string
}

/**
 * Incremental Server-Sent Events decoder.
 *
 * Feed raw body chunks into `push()`; complete SSE messages are returned.
 * A persistent TextDecoder is used so multi-byte characters split across
 * chunks are decoded correctly.
 */
export class SSEDecoder {
  private readonly decoder = new TextDecoder('utf-8')
  private buffer = ''
  private dataLines: string[] = []
  private eventName: string | undefined

  push(chunk: Uint8Array): SSEMessage[] {
    this.buffer += this.decoder.decode(chunk, { stream: true })
    return this.drainLines()
  }

  flush(): SSEMessage[] {
    const messages = this.drainLines()
    if (this.buffer.length > 0) {
      const line = this.buffer
      this.buffer = ''
      this.consumeLine(line, messages)
    }
    const last = this.dispatch()
    if (last) messages.push(last)
    return messages
  }

  private drainLines(): SSEMessage[] {
    const messages: SSEMessage[] = []
    let newlineIndex = this.buffer.indexOf('\n')
    while (newlineIndex !== -1) {
      const rawLine = this.buffer.slice(0, newlineIndex)
      this.buffer = this.buffer.slice(newlineIndex + 1)
      this.consumeLine(rawLine, messages)
      newlineIndex = this.buffer.indexOf('\n')
    }
    return messages
  }

  private consumeLine(rawLine: string, messages: SSEMessage[]): void {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine

    if (line === '') {
      const message = this.dispatch()
      if (message) messages.push(message)
      return
    }

    if (line.startsWith(':')) return

    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)

    if (field === 'data') {
      this.dataLines.push(value)
    } else if (field === 'event') {
      this.eventName = value
    }
  }

  private dispatch(): SSEMessage | null {
    if (this.dataLines.length === 0) {
      this.eventName = undefined
      return null
    }
    const message: SSEMessage = {
      event: this.eventName,
      data: this.dataLines.join('\n')
    }
    this.dataLines = []
    this.eventName = undefined
    return message
  }
}
