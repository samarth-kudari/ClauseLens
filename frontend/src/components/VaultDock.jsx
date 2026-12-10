import { useEffect, useRef, useState } from 'react'
import {
  Check,
  FileText,
  FolderOpen,
  History,
  Loader2,
  Plus,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'

function DockContent({
  subjects,
  activeSubject,
  onSelectSubject,
  onAddSubject,
  documents,
  isLoadingDocs,
  isUploading,
  uploadProgress,
  deletingFile,
  onUploadFiles,
  onDeleteDocument,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  stats,
  onClose,
  isMobile,
}) {
  const [activeTab, setActiveTab] = useState('vault') // 'vault' | 'briefs'
  const [isAddingWorkspace, setIsAddingWorkspace] = useState(false)
  const [newWorkspaceName, setNewWorkspaceName] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef(null)

  function handleCreateWorkspace(event) {
    event.preventDefault()
    if (onAddSubject(newWorkspaceName)) {
      setIsAddingWorkspace(false)
      setNewWorkspaceName('')
    }
  }

  function handleDrop(event) {
    event.preventDefault()
    setIsDragging(false)
    if (isUploading) return
    if (event.dataTransfer?.files?.length) {
      onUploadFiles(event.dataTransfer.files)
    }
  }

  function handleFileSelect(event) {
    if (event.target.files?.length) {
      onUploadFiles(event.target.files)
      event.target.value = ''
    }
  }

  return (
    <div className="flex h-full flex-col bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      {/* Workspace selector strip */}
      <div className="border-b border-stone-200 px-3.5 py-3 dark:border-stone-800">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Workspaces
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setIsAddingWorkspace((v) => !v)
                setNewWorkspaceName('')
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              New
            </button>
            {isMobile && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close document dock"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200 dark:text-stone-400 dark:hover:bg-stone-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {isAddingWorkspace ? (
          <form onSubmit={handleCreateWorkspace} className="flex items-center gap-1.5">
            <label htmlFor="new-workspace-input" className="visually-hidden">
              New workspace name
            </label>
            <input
              id="new-workspace-input"
              type="text"
              autoFocus
              maxLength={80}
              value={newWorkspaceName}
              onChange={(e) => setNewWorkspaceName(e.target.value)}
              placeholder="e.g. Vendor NDAs"
              className="h-8 min-w-0 flex-1 rounded-lg border border-emerald-500 bg-white px-2.5 text-xs text-stone-900 focus:outline-none dark:bg-stone-900 dark:text-stone-100"
            />
            <button
              type="submit"
              aria-label="Create workspace"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setIsAddingWorkspace(false)}
              aria-label="Cancel workspace creation"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-stone-500 hover:bg-stone-200 dark:border-stone-700 dark:text-stone-400"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </form>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {subjects.map((sub) => {
              const active = sub === activeSubject
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => onSelectSubject(sub)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs dark:border-emerald-600 dark:bg-emerald-600'
                      : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-100 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800'
                  }`}
                >
                  {sub}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Tab switcher: Document Vault vs Saved Briefs */}
      <div className="grid grid-cols-2 gap-1 border-b border-stone-200 bg-stone-100/70 p-1.5 dark:border-stone-800 dark:bg-stone-900/60">
        <button
          type="button"
          onClick={() => setActiveTab('vault')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
            activeTab === 'vault'
              ? 'bg-white text-stone-900 shadow-xs dark:bg-stone-800 dark:text-stone-100'
              : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Vault ({documents.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('briefs')}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${
            activeTab === 'briefs'
              ? 'bg-white text-stone-900 shadow-xs dark:bg-stone-800 dark:text-stone-100'
              : 'text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200'
          }`}
        >
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Briefs ({sessions.length})</span>
        </button>
      </div>

      {activeTab === 'vault' ? (
        <div className="flex min-h-0 flex-1 flex-col p-3.5">
          {/* Inline dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${
              isDragging
                ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-400 dark:bg-emerald-950/40'
                : 'border-stone-300 bg-white dark:border-stone-700 dark:bg-stone-900/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.md,.txt,application/pdf,text/plain,text/markdown"
              multiple
              onChange={handleFileSelect}
              className="visually-hidden"
              id="vault-file-input"
            />
            <UploadCloud
              className="mx-auto h-6 w-6 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
            <p className="mt-1.5 text-xs font-medium text-stone-800 dark:text-stone-200">
              Drop contracts, policies, or manuals
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
              PDF, MD, or TXT up to 20 MB
            </p>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50 dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Indexing…</span>
                </>
              ) : (
                <span>Browse Files</span>
              )}
            </button>

            {isUploading && (
              <div className="mt-3 text-left">
                <progress
                  className="styled-progress h-1.5 w-full"
                  max={100}
                  value={typeof uploadProgress === 'number' && uploadProgress < 100 ? uploadProgress : undefined}
                />
                <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
                  {uploadProgress === 100 ? 'Generating embeddings…' : `Uploading (${uploadProgress ?? 0}%)`}
                </p>
              </div>
            )}
          </div>

          {/* Indexed files list */}
          <div className="mt-4 flex min-h-0 flex-1 flex-col">
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Indexed in {activeSubject}
            </h2>
            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {isLoadingDocs ? (
                <div className="space-y-2">
                  <div className="h-14 animate-pulse rounded-xl bg-stone-200/70 dark:bg-stone-800" />
                  <div className="h-14 animate-pulse rounded-xl bg-stone-200/70 dark:bg-stone-800" />
                </div>
              ) : documents.length === 0 ? (
                <div className="rounded-xl border border-stone-200 bg-white/70 p-4 text-center text-xs text-stone-500 dark:border-stone-800 dark:bg-stone-900/40 dark:text-stone-400">
                  No documents indexed yet. Upload a file above to unlock citations & red-flag checks.
                </div>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.file_name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5 dark:border-stone-800 dark:bg-stone-900"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileText className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-stone-900 dark:text-stone-100">
                          {doc.file_name}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                          {doc.pages_count} page{doc.pages_count === 1 ? '' : 's'} · {doc.chunks_count} chunks
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deletingFile === doc.file_name}
                      onClick={() => onDeleteDocument(doc.file_name)}
                      aria-label={`Remove ${doc.file_name}`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      {deletingFile === doc.file_name ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col p-3.5">
          <button
            type="button"
            onClick={() => {
              onNewChat()
              if (isMobile) onClose()
            }}
            className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Review Brief
          </button>

          <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
            {sessions.length === 0 ? (
              <p className="py-6 text-center text-xs text-stone-500 dark:text-stone-400">
                No saved briefs yet.
              </p>
            ) : (
              sessions.map((sess) => {
                const isActive = sess.id === activeSessionId
                return (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => {
                      onSelectSession(sess.id)
                      if (isMobile) onClose()
                    }}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      isActive
                        ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/40'
                        : 'border-stone-200 bg-white hover:bg-stone-100/70 dark:border-stone-800 dark:bg-stone-900 dark:hover:bg-stone-800/70'
                    }`}
                  >
                    <p className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                      {sess.title || 'New Brief'}
                    </p>
                    <p className="mt-0.5 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                      <span className="truncate">{sess.subject || 'Contracts'}</span>
                      <span>{sess.message_count ?? 0} msgs</span>
                    </p>
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* Credit-Saver Telemetry Footer */}
      <div className="border-t border-stone-200 bg-stone-100/80 px-3.5 py-2.5 text-[11px] text-stone-600 dark:border-stone-800 dark:bg-stone-900/80 dark:text-stone-400">
        <div className="flex items-center justify-between font-medium">
          <span>Credit Saver Telemetry</span>
          <span className="text-emerald-700 dark:text-emerald-400">
            {stats?.calls_saved ?? 0} API calls saved
          </span>
        </div>
        <p className="mt-0.5 text-[10px] opacity-80">
          {stats?.cache_hits ?? 0} cache hits · {stats?.eco_queries ?? 0} Eco runs
        </p>
      </div>
    </div>
  )
}

export default function VaultDock(props) {
  const dialogRef = useRef(null)
  const { isOpen, onClose } = props

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (isOpen && !dialog.open) {
      dialog.showModal()
    } else if (!isOpen && dialog.open) {
      dialog.close()
    }
  }, [isOpen])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handleClose = () => onClose()
    dialog.addEventListener('close', handleClose)
    return () => dialog.removeEventListener('close', handleClose)
  }, [onClose])

  return (
    <>
      {/* Desktop persistent left workbench dock */}
      <aside className="hidden w-80 shrink-0 border-r border-stone-200 lg:block xl:w-88 dark:border-stone-800">
        <DockContent {...props} isMobile={false} />
      </aside>

      {/* Mobile drawer using native <dialog> */}
      <dialog
        ref={dialogRef}
        id="mobile-vault-drawer"
        aria-label="Document vault and brief history"
        closedby="any"
        className="mobile-drawer lg:hidden"
      >
        <div className="mobile-drawer-panel h-full w-80 max-w-[88vw] border-r border-stone-200 shadow-2xl dark:border-stone-800">
          <DockContent {...props} isMobile />
        </div>
      </dialog>
    </>
  )
}
