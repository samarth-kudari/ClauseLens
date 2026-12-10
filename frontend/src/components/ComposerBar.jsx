import { useEffect, useState } from 'react'
import { ArrowUp, Loader2, Mic, Square } from 'lucide-react'
import { useVoiceInput } from '../hooks/useVoiceInput'

const MODE_LABELS = {
  qa: 'Clause Q&A',
  red_flags: 'Red Flags',
  summary: 'Plain Brief',
  checklist: 'Action Items',
}

export default function ComposerBar({
  onSend,
  isLoading,
  language,
  activeMode,
  ecoMode,
  addToast,
}) {
  const [value, setValue] = useState('')

  const { isRecording, isTranscribing, startRecording, stopRecording } = useVoiceInput({
    language,
    onTranscript: (transcript) => {
      setValue((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript))
    },
    addToast,
  })

  useEffect(() => {
    if (!isRecording) return
    const handlePointerEnd = () => stopRecording()
    window.addEventListener('pointerup', handlePointerEnd)
    window.addEventListener('pointercancel', handlePointerEnd)
    return () => {
      window.removeEventListener('pointerup', handlePointerEnd)
      window.removeEventListener('pointercancel', handlePointerEnd)
    }
  }, [isRecording, stopRecording])

  function handleSubmit(event) {
    event.preventDefault()
    const trimmed = value.trim()
    if (!trimmed || isLoading) return
    onSend(trimmed)
    setValue('')
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSubmit(event)
    }
  }

  function handleMicKeyDown(event) {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      if (isRecording) {
        stopRecording()
      } else {
        startRecording()
      }
    }
  }

  return (
    <div className="shrink-0 px-4 pt-2 pb-4 sm:px-8">
      <div className="mx-auto max-w-3xl">
        {(isRecording || isTranscribing) && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 flex items-center gap-2 text-xs font-medium"
          >
            {isRecording ? (
              <>
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" aria-hidden="true" />
                <span className="text-rose-600 dark:text-rose-400">
                  Listening… Release mic to transcribe
                </span>
              </>
            ) : (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span className="text-stone-600 dark:text-stone-300">Transcribing speech…</span>
              </>
            )}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-stone-300 bg-white p-2 shadow-md focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20 dark:border-stone-700 dark:bg-stone-900"
        >
          <label htmlFor="brief-input" className="visually-hidden">
            Ask a question about your uploaded documents
          </label>
          <textarea
            id="brief-input"
            rows={2}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about a clause, penalty, deadline, or hold the mic to speak..."
            className="max-h-36 w-full resize-none bg-transparent px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none dark:text-stone-100 dark:placeholder:text-stone-500"
          />

          <div className="mt-1 flex items-center justify-between gap-2 border-t border-stone-100 px-1.5 pt-2 dark:border-stone-800">
            <div className="flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="rounded-md bg-stone-100 px-2 py-0.5 font-semibold text-stone-700 dark:bg-stone-800 dark:text-stone-300">
                {MODE_LABELS[activeMode] || 'Clause Q&A'}
              </span>
              <span>{ecoMode ? 'Eco (3 chunks)' : 'Deep (6 chunks)'}</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onPointerDown={() => startRecording()}
                onKeyDown={handleMicKeyDown}
                disabled={isLoading || isTranscribing}
                aria-pressed={isRecording}
                aria-label={isRecording ? 'Release to stop recording' : 'Hold to record voice query'}
                title="Hold to speak (or press Space/Enter)"
                className={`inline-flex h-9 w-9 touch-none items-center justify-center rounded-xl border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  isRecording
                    ? 'animate-pulse border-rose-500 bg-rose-600 text-white'
                    : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : isRecording ? (
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="submit"
                disabled={!value.trim() || isLoading}
                aria-label="Analyze document"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <span>Analyze</span>
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
