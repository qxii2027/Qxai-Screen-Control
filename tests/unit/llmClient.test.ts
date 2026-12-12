import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LLMError, streamChatCompletion, testProfile } from '../../src/main/llm/client'
import type { ApiProfile } from '../../src/shared/types'

const servers: Server[] = []

function profileFor(port: number): ApiProfile {
  return {
    id: 'p',
    name: 'test',
    baseUrl: `http://127.0.0.1:${port}/v1`,
    model: 'test-model',
    apiKey: 'sk-test',
    temperature: 0.2,
    systemPrompt: 'system',
    maxSteps: 5
  }
}

async function startServer(
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void
): Promise<number> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

function sseBody(chunks: string[], done = true): string {
  return chunks.map((c) => `data: ${c}\n\n`).join('') + (done ? 'data: [DONE]\n\n' : '')
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections()
          server.close(() => resolve())
        })
    )
  )
})

describe('streamChatCompletion', () => {
  it('streams content deltas', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(
        sseBody([
          JSON.stringify({ choices: [{ delta: { content: '你' } }] }),
          JSON.stringify({ choices: [{ delta: { content: '好' }, finish_reason: 'stop' }] })
        ])
      )
      res.end()
    })

    const parts: string[] = []
    for await (const chunk of streamChatCompletion({
      profile: profileFor(port),
      messages: [{ role: 'user', content: 'hi' }]
    })) {
      if (chunk.content) parts.push(chunk.content)
    }
    expect(parts.join('')).toBe('你好')
  })

  it('reassembles tool call deltas', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(
        sseBody([
          JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'mcp__x__y', arguments: '' }
                    }
                  ]
                }
              }
            ]
          }),
          JSON.stringify({
            choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"a":' } }] } }]
          }),
          JSON.stringify({
            choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '1}' } }] } }]
          })
        ])
      )
      res.end()
    })

    const names: string[] = []
    let args = ''
    for await (const chunk of streamChatCompletion({
      profile: profileFor(port),
      messages: [{ role: 'user', content: 'hi' }]
    })) {
      for (const delta of chunk.toolCallDeltas ?? []) {
        if (delta.name) names.push(delta.name)
        if (delta.argumentsDelta) args += delta.argumentsDelta
      }
    }
    expect(names).toEqual(['mcp__x__y'])
    expect(args).toBe('{"a":1}')
  })

  it('throws LLMError with status on failure', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'invalid api key' } }))
    })

    await expect(async () => {
      for await (const _ of streamChatCompletion({
        profile: profileFor(port),
        messages: [{ role: 'user', content: 'hi' }]
      })) {
        // drain
      }
    }).rejects.toMatchObject({ status: 401 })
  })

  it('retries without reasoning_effort when the server rejects it', async () => {
    const bodies: Record<string, unknown>[] = []
    const port = await startServer((req, res) => {
      let raw = ''
      req.on('data', (chunk) => {
        raw += chunk
      })
      req.on('end', () => {
        const parsed = JSON.parse(raw || '{}') as Record<string, unknown>
        bodies.push(parsed)
        if (parsed.reasoning_effort) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              error: { message: 'Unsupported parameter: reasoning_effort' }
            })
          )
          return
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write(
          sseBody([JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })])
        )
        res.end()
      })
    })

    const parts: string[] = []
    for await (const chunk of streamChatCompletion({
      profile: profileFor(port),
      messages: [{ role: 'user', content: 'hi' }],
      reasoningEffort: 'high'
    })) {
      if (chunk.content) parts.push(chunk.content)
    }
    expect(parts.join('')).toBe('ok')
    expect(bodies).toHaveLength(2)
    expect(bodies[0]?.reasoning_effort).toBe('high')
    expect(bodies[1]?.reasoning_effort).toBeUndefined()
  })

  it('stops when aborted', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(sseBody([JSON.stringify({ choices: [{ delta: { content: 'first' } }] })], false))
      // Keep the connection open; the abort should terminate iteration.
    })

    const controller = new AbortController()
    const parts: string[] = []
    for await (const chunk of streamChatCompletion({
      profile: profileFor(port),
      messages: [{ role: 'user', content: 'hi' }],
      signal: controller.signal
    })) {
      if (chunk.content) parts.push(chunk.content)
      controller.abort()
    }
    expect(parts.join('')).toBe('first')
  })
})

describe('testProfile', () => {
  it('reports success with the model reply', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'pong' } }]
        })
      )
    })

    const result = await testProfile(profileFor(port))
    expect(result.ok).toBe(true)
    expect(result.message).toContain('pong')
  })

  it('reports failures with the status code', async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'forbidden' } }))
    })

    const result = await testProfile(profileFor(port))
    expect(result.ok).toBe(false)
    expect(result.message).toContain('403')
  })

  it('rejects an empty model early', async () => {
    const profile = { ...profileFor(1), model: '' }
    const result = await testProfile(profile)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('模型')
  })
})

// Ensure LLMError is exported with an status field for consumers.
const _errorTypeCheck: typeof LLMError = LLMError
void _errorTypeCheck
