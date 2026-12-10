import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Download,
  Languages,
  Leaf,
  Moon,
  PanelLeft,
  Scale,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react'

export const LANGUAGES = [
  'English',
  'Hindi',
  'Kannada',
  'Marathi',
  'Tamil',
  'Telugu',
  'Auto-detect',
]

const EXPORT_FORMATS = [
  { id: 'md', label: 'Markdown (.md)' },
  { id: 'txt', label: 'Plain Text (.txt)' },
  { id: 'pdf', label: 'PDF Brief (.pdf)' },
]

export default function TopBar({
  isDockOpen,
  onOpenDock,
  healthStatus,
  activeSubject,
  activeLanguage,
  onSelectLanguage,
  ecoMode,
  onToggleEcoMode,
  stats,
  hasMessages,
  isChatLoading,
  onRequestClear,
  onExport,
  resolvedTheme,
  onToggleTheme,
}) {
  const [isExportOpen, setIsExportOpen] = useState(false)
  const exportRef = useRef(null)

  useEffect(() => {
    if (!isExportOpen) return
    function handleOutside(event) {
      if (exportRef.current && !exportRef.current.contains(event.target)) {
        setIsExportOpen(false)
      }
    }
    function handleEsc(event) {
      if (event.key === 'Escape') {
        setIsExportOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [isExportOpen])

  function handleMenuKeyDown(event) {
    const items = Array.from(exportRef.current?.querySelectorAll('[role="menuitem"]') || [])
    if (!items.length) return
    const idx = items.indexOf(document.activeElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[(idx + 1) % items.length].focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[(idx - 1 + items.length) % items.length].focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0].focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1].focus()
    }
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-stone-200 bg-white/95 px-3 backdrop-blur-sm sm:px-5 dark:border-stone-800 dark:bg-stone-950/95">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenDock}
          aria-label="Open document vault and briefs"
          aria-expanded={isDockOpen}
          aria-controls="mobile-vault-drawer"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-emerald-600 lg:hidden dark:border-stone-800 dark:text-stone-300 dark:hover:bg-stone-900"
        >
          <PanelLeft className="h-4.5 w-4.5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm dark:bg-emerald-600">
            <Scale className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-2">
            <h1 className="font-editorial text-xl tracking-tight text-stone-900 dark:text-stone-100">
              ClauseLens
            </h1>
            <span className="hidden rounded-md border border-stone-200 bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-stone-600 sm:inline-block dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
              {activeSubject}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onToggleEcoMode}
          aria-pressed={ecoMode}
          title={
            ecoMode
              ? 'Eco Mode active: Top-3 chunks, concise output, local titles & cache to save credits'
              : 'Deep Mode active: Top-6 chunks & expanded analysis'
          }
          className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600 ${
            ecoMode
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
          }`}
        >
          {ecoMode ? (
            <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{ecoMode ? 'Eco Saver' : 'Deep Mode'}</span>
          {(stats?.calls_saved > 0 || stats?.cache_hits > 0) && (
            <span className="hidden rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 xl:inline dark:bg-stone-900/90 dark:text-emerald-300">
              {stats.calls_saved} saved
            </span>
          )}
        </button>

        <div className="relative flex items-center">
          <label htmlFor="language-select" className="visually-hidden">
            Response language
          </label>
          <Languages
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-500 dark:text-stone-400"
            aria-hidden="true"
          />
          <select
            id="language-select"
            value={activeLanguage}
            onChange={(e) => onSelectLanguage(e.target.value)}
            className="h-9 max-w-[105px] rounded-xl border border-stone-200 bg-stone-50 pr-2 pl-7 text-xs font-medium text-stone-800 hover:border-stone-300 focus:border-emerald-600 focus:outline-none sm:max-w-[130px] dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onRequestClear}
          disabled={!hasMessages || isChatLoading}
          aria-label="Clear Brief"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Clear</span>
        </button>

        <div ref={exportRef} className="relative">
          <button
            type="button"
            disabled={!hasMessages}
            aria-label="Export brief"
            aria-haspopup="menu"
            aria-expanded={isExportOpen}
            onClick={() => setIsExportOpen((prev) => !prev)}
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Export</span>
            <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
          </button>

          {isExportOpen && (
            <div
              role="menu"
              aria-label="Export brief format"
              onKeyDown={handleMenuKeyDown}
              className="absolute right-0 z-30 mt-1.5 w-44 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl dark:border-stone-800 dark:bg-stone-900"
            >
              {EXPORT_FORMATS.map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsExportOpen(false)
                    onExport(fmt.id)
                  }}
                  className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-xs font-medium text-stone-700 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:bg-emerald-50 focus-visible:outline-none dark:text-stone-200 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <span
          title={
            healthStatus === 'connected'
              ? 'Backend API Connected'
              : healthStatus === 'checking'
                ? 'Connecting to API'
                : 'Backend API Offline'
          }
          className="hidden items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-600 xl:inline-flex dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              healthStatus === 'connected'
                ? 'bg-emerald-500'
                : healthStatus === 'checking'
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
            }`}
            aria-hidden="true"
          />
          {healthStatus === 'connected' ? 'Ready' : healthStatus === 'checking' ? 'Syncing' : 'Offline'}
        </span>
      </div>
    </header>
  )
}
