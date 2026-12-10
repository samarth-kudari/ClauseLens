import { useEffect, useRef } from 'react'
import { AlertOctagon, CheckSquare, FileSearch, FileUp, ShieldCheck } from 'lucide-react'
import BriefCard from './BriefCard'

const LENSES = [
  {
    id: 'qa',
    label: 'Clause Q&A',
    icon: FileSearch,
    prompt: 'What is the notice period, deposit refund timeline, and late fee?',
  },
  {
    id: 'red_flags',
    label: 'Red Flags',
    icon: AlertOctagon,
    prompt: 'Audit this document for hidden fees, auto-renewal traps, and one-sided penalties.',
  },
  {
    id: 'summary',
    label: 'Plain Brief',
    icon: ShieldCheck,
    prompt: 'Summarize the key terms, amounts, and obligations in plain everyday language.',
  },
  {
    id: 'checklist',
    label: 'Action Items',
    icon: CheckSquare,
    prompt: 'List every deadline, required notice, and action item I must complete.',
  },
]

function LoadingBriefSkeleton() {
  return (
    <div
      role="status"
      aria-label="ClauseLens is analyzing your documents"
      className="rounded-2xl border border-stone-200 border-l-4 border-l-emerald-600 bg-white p-5 shadow-xs dark:border-stone-800 dark:bg-stone-900"
    >
      <div className="mb-3 h-4 w-32 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
      <div className="space-y-2.5">
        <div className="h-3 w-full animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
        <div className="h-3 w-11/12 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
        <div className="h-3 w-3/4 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
      </div>
    </div>
  )
}

export default function BriefStream({
  messages,
  isLoading,
  activeSubject,
  documentCount,
  activeMode,
  onSelectMode,
  onOpenDock,
  onSelectPrompt,
  onSourceClick,
  speakingMessageId,
  voiceNotice,
  onToggleSpeak,
}) {
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Lens Strip */}
      <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-stone-200 bg-stone-100/60 px-4 py-2 dark:border-stone-800 dark:bg-stone-900/40">
        <span className="mr-1 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
          Lens:
        </span>
        {LENSES.map((lens) => {
          const Icon = lens.icon
          const active = activeMode === lens.id
          return (
            <button
              key={lens.id}
              type="button"
              onClick={() => onSelectMode(lens.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs dark:border-emerald-600 dark:bg-emerald-600'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{lens.label}</span>
            </button>
          )
        })}
      </div>

      {messages.length === 0 && !isLoading ? (
        <main className="flex-1 overflow-y-auto px-4 py-8 sm:px-8">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center">
            <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-xs sm:p-8 dark:border-stone-800 dark:bg-stone-900">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
                Credit-Smart Document Intelligence
              </p>
              <h2 className="font-editorial mt-1.5 text-3xl tracking-tight text-stone-900 sm:text-4xl dark:text-stone-100">
                Inspect every clause before you sign.
              </h2>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-stone-600 dark:text-stone-400">
                Workspace <strong className="text-stone-900 dark:text-stone-200">{activeSubject}</strong>{' '}
                currently holds <strong>{documentCount}</strong> indexed document
                {documentCount === 1 ? '' : 's'}. Eco Saver is enabled by default—cached queries use{' '}
                <strong>0 API credits</strong>.
              </p>

              {documentCount === 0 && (
                <button
                  type="button"
                  onClick={onOpenDock}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 lg:hidden dark:bg-emerald-600"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  Open Document Vault to Upload
                </button>
              )}

              <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {LENSES.map((lens) => {
                  const Icon = lens.icon
                  return (
                    <button
                      key={lens.id}
                      type="button"
                      onClick={() => {
                        onSelectMode(lens.id)
                        onSelectPrompt(lens.prompt, lens.id)
                      }}
                      className="group rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5 text-left transition-colors hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-stone-800 dark:bg-stone-950/60 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900 dark:text-stone-100">
                        <Icon
                          className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        <span>Run {lens.label}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
                        {lens.prompt}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </main>
      ) : (
        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-5">
            {messages.map((msg) => (
              <BriefCard
                key={msg.id}
                message={msg}
                onSourceClick={onSourceClick}
                isSpeaking={speakingMessageId === msg.id}
                voiceNotice={voiceNotice?.messageId === msg.id ? voiceNotice.text : null}
                onToggleSpeak={onToggleSpeak}
              />
            ))}
            {isLoading && <LoadingBriefSkeleton />}
            <div ref={bottomRef} />
          </div>
        </main>
      )}
    </div>
  )
}
