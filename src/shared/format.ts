export function deriveTitle(text: string, maxLength = 24): string {
  const collapsed = (text || '').replace(/\s+/g, ' ').trim()
  if (!collapsed) return '新会话'
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength)}…` : collapsed
}

export function formatToolArgs(args: Record<string, unknown>, maxLength = 600): string {
  let text: string
  try {
    text = JSON.stringify(args, null, 2)
  } catch {
    text = String(args)
  }
  if (text === undefined) text = '{}'
  if (text.length > maxLength) return `${text.slice(0, maxLength)}…`
  return text
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const delta = Math.max(0, now - timestamp)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour

  if (delta < minute) return '刚刚'
  if (delta < hour) return `${Math.floor(delta / minute)} 分钟前`
  if (delta < day) return `${Math.floor(delta / hour)} 小时前`
  if (delta < day * 2) return '昨天'
  const date = new Date(timestamp)
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const dayOfMonth = `${date.getDate()}`.padStart(2, '0')
  return `${date.getFullYear()}-${month}-${dayOfMonth}`
}

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined) return ''
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'pending':
      return '等待确认'
    case 'running':
      return '执行中'
    case 'done':
      return '完成'
    case 'denied':
      return '已拒绝'
    case 'error':
      return '失败'
    case 'aborted':
      return '已中止'
    default:
      return status
  }
}
