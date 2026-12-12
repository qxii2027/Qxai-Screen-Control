const VERSION_SUFFIX = /\/v\d+(?:[a-z]+\d*)?$/i
const COMPLETIONS_SUFFIX = /\/chat\/completions$/i

/**
 * Normalize a user supplied API base URL.
 *
 * - trims whitespace and trailing slashes
 * - removes a trailing `/chat/completions`
 * - appends `/v1` when no version segment is present
 */
export function normalizeApiBase(baseUrl: string): string {
  let url = (baseUrl || '').trim().replace(/\/+$/, '')
  if (!url) return ''
  url = url.replace(COMPLETIONS_SUFFIX, '')
  if (!VERSION_SUFFIX.test(url)) url += '/v1'
  return url
}

export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const url = (baseUrl || '').trim().replace(/\/+$/, '')
  if (!url) return ''
  if (COMPLETIONS_SUFFIX.test(url)) return url
  return `${normalizeApiBase(url)}/chat/completions`
}
