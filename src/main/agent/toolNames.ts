const MAX_TOOL_NAME_LENGTH = 64

export function sanitizeSegment(value: string): string {
  const cleaned = (value || '').replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_')
  const trimmed = cleaned.replace(/^_+|_+$/g, '')
  return trimmed.length > 0 ? trimmed : 'tool'
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * Build the OpenAI-facing tool name for an MCP tool.
 * Format: mcp__<server>__<tool>; sanitized to [A-Za-z0-9_-] and capped at 64 chars.
 * Long names are truncated and suffixed with a stable hash to stay unique.
 */
export function toNamespacedToolName(serverName: string, toolName: string): string {
  const server = sanitizeSegment(serverName)
  const tool = sanitizeSegment(toolName)
  const name = `mcp__${server}__${tool}`
  if (name.length <= MAX_TOOL_NAME_LENGTH) return name

  const suffix = `__${fnv1a(`${serverName}::${toolName}`)}`
  return `${name.slice(0, MAX_TOOL_NAME_LENGTH - suffix.length)}${suffix}`
}

export function parseNamespacedToolName(
  name: string
): { server: string; tool: string } | null {
  if (!name.startsWith('mcp__')) return null
  const rest = name.slice('mcp__'.length)
  const separator = rest.indexOf('__')
  if (separator <= 0) return null
  return { server: rest.slice(0, separator), tool: rest.slice(separator + 2) }
}
