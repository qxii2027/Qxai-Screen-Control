import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const server = new McpServer({ name: 'echo-test', version: '1.0.0' })

server.registerTool(
  'echo',
  {
    title: 'Echo',
    description: 'Echo back the message',
    inputSchema: { message: z.string() }
  },
  async ({ message }) => ({
    content: [{ type: 'text', text: `echo:${message}` }]
  })
)

server.registerTool(
  'fail_tool',
  {
    title: 'Fail',
    description: 'Always fails',
    inputSchema: {}
  },
  async () => ({
    isError: true,
    content: [{ type: 'text', text: 'something broke' }]
  })
)

process.stderr.write('echo server started\n')
await server.connect(new StdioServerTransport())
