import { isValidElement, memo, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CheckIcon, CopyIcon } from './icons'
import { useI18n } from '../i18n'

function extractCode(children: ReactNode): { text: string; language: string } {
  let text = ''
  let language = ''
  const visit = (node: ReactNode): void => {
    if (typeof node === 'string') {
      text += node
      return
    }
    if (typeof node === 'number') {
      text += String(node)
      return
    }
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    if (isValidElement(node)) {
      const props = node.props as { className?: string; children?: ReactNode }
      if (typeof props.className === 'string' && props.className.startsWith('language-')) {
        language = props.className.slice('language-'.length)
      }
      visit(props.children)
    }
  }
  visit(children)
  return { text: text.replace(/\n$/, ''), language }
}

function CodeBlock({ children }: { children?: ReactNode }): React.JSX.Element {
  const { t } = useI18n()
  const { text, language } = extractCode(children)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [])

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard access can fail; ignore silently.
    }
  }

  return (
    <div className="md-code-block">
      <div className="md-code-head">
        <span className="md-code-lang">{language || t('代码')}</span>
        <button
          type="button"
          className={`md-code-copy ${copied ? 'copied' : ''}`}
          title={t('复制代码')}
          onClick={() => void copy()}
        >
          {copied ? <CheckIcon width={12} height={12} /> : <CopyIcon width={12} height={12} />}
          <span>{copied ? t('已复制') : t('复制')}</span>
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

export const Markdown = memo(function Markdown({
  content
}: {
  content: string
}): React.JSX.Element {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, node: _node, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
