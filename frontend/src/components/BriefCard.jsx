import { useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import {
  Check,
  ClipboardCopy,
  Copy,
  FileText,
  Leaf,
  Square,
  Volume2,
  Zap,
} from 'lucide-react'

const MODE_LABELS = {
  qa: 'Clause Q&A',
  red_flags: 'Red Flags',
  summary: 'Plain Brief',
  checklist: 'Action Items',
}

function CodeBlock({ children, ...props }) {
  const preRef = useRef(null)
  const [copyState, setCopyState] = useState('idle')
  const timerRef = useRef(null)

  async function handleCopy() {
    const codeText = preRef.current?.innerText?.trim() || ''
    if (!codeText) return

    clearTimeout(timerRef.current)
    try {
      await navigator.clipboard.writeText(codeText)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
    timerRef.current = setTimeout(() => setCopyState('idle'), 2000)
  }

  return (
    <div className="code-block-wrapper my-3 overflow-hidden rounded-xl border border-stone-700/70 bg-stone-900 text-stone-100">
      <div className="flex items-center justify-end border-b border-stone-800 bg-stone-950/70 px-3 py-1.5">
        <span className="mr-2 text-[11px] font-medium text-emerald-300" role="status">
          {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : ''}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy snippet"
          className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-800 px-2 py-0.5 text-[11px] font-medium text-stone-200 hover:bg-stone-700"
        >
          {copyState === 'copied' ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre ref={preRef} {...props} className="font-mono-code overflow-x-auto p-3.5 text-xs leading-relaxed">
        {children}
      </pre>
    </div>
  )
}

export default function BriefCard({
  message,
  onSourceClick,
  isSpeaking = false,
  voiceNotice = null,
  onToggleSpeak,
}) {
  const [copiedBrief, setCopiedBrief] = useState(false)
  const isUser = message.role === 'user'
  const mode = message.meta?.mode || 'qa'
  const modeLabel = MODE_LABELS[mode] || 'Clause Q&A'

  if (isUser) {
    return (
      <div className="flex flex-col items-end gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
          {modeLabel} Query
        </span>
        <div className="max-w-[88%] rounded-2xl border border-stone-300 bg-stone-900 px-4 py-2.5 text-sm leading-relaxed text-stone-50 shadow-xs sm:max-w-[78%] dark:border-stone-700 dark:bg-stone-800">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    )
  }

  async function handleCopyBrief() {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopiedBrief(true)
      setTimeout(() => setCopiedBrief(false), 1800)
    } catch {
      // Ignore clipboard error
    }
  }

  const borderAccent =
    mode === 'red_flags'
      ? 'border-l-4 border-l-amber-500'
      : mode === 'checklist'
        ? 'border-l-4 border-l-emerald-600'
        : 'border-l-4 border-l-stone-400 dark:border-l-stone-600'

  return (
    <article
      className={`rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5 dark:border-stone-800 dark:bg-stone-900 ${borderAccent}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2.5 dark:border-stone-800">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700 dark:bg-stone-800 dark:text-stone-300">
            {modeLabel}
          </span>
          {message.meta?.cached ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Zap className="h-3 w-3" aria-hidden="true" />
              Cached · 0 credits
            </span>
          ) : message.meta?.eco_mode ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-400">
              <Leaf className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Eco Brief
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyBrief}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-[11px] font-medium text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700"
          >
            {copiedBrief ? (
              <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
            ) : (
              <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{copiedBrief ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleSpeak?.(message)}
            aria-pressed={isSpeaking}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
              isSpeaking
                ? 'border-emerald-600 bg-emerald-700 text-white'
                : 'border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
            }`}
          >
            {isSpeaking ? (
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{isSpeaking ? 'Stop' : 'Listen'}</span>
          </button>
        </div>
      </div>

      <div className="markdown-body text-sm leading-relaxed text-stone-800 dark:text-stone-100">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex, rehypeHighlight]}
          components={{
            pre: CodeBlock,
          }}
        >
          {message.content}
        </ReactMarkdown>
      </div>

      {Array.isArray(message.sources) && message.sources.length > 0 && (
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2.5 dark:border-stone-800">
          <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Citations:
          </span>
          {message.sources.map((src, idx) => (
            <button
              key={`${src.file}-${src.page}-${idx}`}
              type="button"
              onClick={() => onSourceClick?.(src)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
            >
              <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[180px] truncate">{src.file}</span>
              <span className="opacity-75">p.{src.page}</span>
            </button>
          ))}
        </div>
      )}

      {voiceNotice && (
        <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300" role="status">
          {voiceNotice}
        </p>
      )}
    </article>
  )
}
