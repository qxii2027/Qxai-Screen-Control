import { createServer } from 'node:http'

const PORT = 8787

function sendEvent(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

let toolRound = 0

function toolCallTurn(res) {
  const useConfig = toolRound % 2 === 1
  const toolName = useConfig
    ? 'mcp__desktop-commander__get_config'
    : 'mcp__desktop-commander__list_directory'
  const toolArgs = useConfig ? '{}' : '{"path":"."}'
  toolRound += 1

  const chunks = [
    { choices: [{ delta: { role: 'assistant', content: '我先查一下 desktop-commander 的配置。' } }] },
    {
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: 'call_mock_1',
                type: 'function',
                function: { name: toolName, arguments: '' }
              }
            ]
          }
        }
      ]
    },
    {
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, function: { arguments: toolArgs } }]
          }
        }
      ]
    },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }
  ]

  let index = 0
  const timer = setInterval(() => {
    if (index >= chunks.length) {
      clearInterval(timer)
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }
    sendEvent(res, chunks[index])
    index += 1
  }, 60)
}

function finalTurn(res, toolResult) {
  const text = `配置已读取。工具返回的内容摘要：${String(toolResult).replace(/\s+/g, ' ').slice(0, 120)}`
  const chunks = [
    { choices: [{ delta: { content: '配置已经拿到了。' } }] },
    { choices: [{ delta: { content: text } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }] }
  ]
  let index = 0
  const timer = setInterval(() => {
    if (index >= chunks.length) {
      clearInterval(timer)
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }
    sendEvent(res, chunks[index])
    index += 1
  }, 60)
}

const server = createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.startsWith('/v1/chat/completions')) {
    res.writeHead(404)
    res.end('not found')
    return
  }

  let body = ''
  req.on('data', (chunk) => {
    body += chunk
  })
  req.on('end', () => {
    let parsed
    try {
      parsed = JSON.parse(body)
    } catch {
      res.writeHead(400)
      res.end('bad json')
      return
    }

    const messages = parsed.messages ?? []
    const lastMessage = messages.at(-1)
    const toolCount = Array.isArray(parsed.tools) ? parsed.tools.length : 0
    console.log(
      JSON.stringify({
        stream: parsed.stream,
        messages: messages.length,
        tools: toolCount,
        lastRole: messages.at(-1)?.role,
        systemPreview: (messages.find((m) => m.role === 'system')?.content ?? '').slice(0, 600)
      })
    )

    if (parsed.stream === false) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'pong' } }] })
      )
      return
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })

    if (lastMessage?.role === 'tool') {
      finalTurn(res, lastMessage.content)
    } else {
      toolCallTurn(res)
    }
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock openai listening on http://127.0.0.1:${PORT}/v1`)
})
