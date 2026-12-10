import { useCallback, useState } from 'react'
import TopBar from './components/TopBar'
import VaultDock from './components/VaultDock'
import BriefStream from './components/BriefStream'
import ComposerBar from './components/ComposerBar'
import ConfirmDialog from './components/ConfirmDialog'
import ToastContainer from './components/ToastContainer'
import { useHealth } from './hooks/useHealth'
import { useToasts } from './hooks/useToasts'
import { useDocuments } from './hooks/useDocuments'
import { useChat } from './hooks/useChat'
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis'
import { useTheme } from './hooks/useTheme'

export default function App() {
  const [isDockOpen, setIsDockOpen] = useState(false)
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false)
  const [activeLanguage, setActiveLanguage] = useState('English')
  const [activeMode, setActiveMode] = useState('qa')
  const [ecoMode, setEcoMode] = useState(true)

  const healthStatus = useHealth()
  const { resolvedTheme, toggleTheme } = useTheme()
  const { toasts, addToast, dismissToast } = useToasts()
  const {
    subjects,
    activeSubject,
    setActiveSubject,
    addSubject,
    documents,
    isLoadingDocs,
    isUploading,
    uploadProgress,
    deletingFile,
    uploadFiles,
    removeDocument,
  } = useDocuments(addToast)

  const handleSessionLoaded = useCallback(
    (thread) => {
      if (thread?.subject) {
        addSubject(thread.subject)
        setActiveSubject(thread.subject)
      }
      if (thread?.language) {
        setActiveLanguage(thread.language)
      }
    },
    [addSubject, setActiveSubject]
  )

  const {
    sessions,
    sessionId,
    messages,
    isLoading,
    stats,
    startNewChat,
    selectSession,
    sendMessage,
    clearCurrentChat,
    exportCurrentChat,
    updateCurrentSessionLanguage,
  } = useChat(addToast, { onSessionLoaded: handleSessionLoaded })

  const { speakingMessageId, voiceNotice, toggleSpeak, stopSpeaking } = useSpeechSynthesis()

  function handleSend(text, overrideMode) {
    sendMessage(text, activeSubject, activeLanguage, overrideMode || activeMode, ecoMode)
  }

  function handleNewChat() {
    stopSpeaking()
    startNewChat(activeSubject, activeLanguage)
  }

  function handleSelectLanguage(lang) {
    setActiveLanguage(lang)
    updateCurrentSessionLanguage(lang)
  }

  function handleSourceClick(src) {
    setIsDockOpen(true)
    addToast({
      type: 'info',
      title: `Source: ${src.file}`,
      message: `Cited from Page ${src.page} in ${activeSubject}.`,
      duration: 4000,
    })
  }

  async function handleConfirmClear() {
    setIsClearConfirmOpen(false)
    stopSpeaking()
    await clearCurrentChat()
  }

  function handleToggleSpeak(msg) {
    toggleSpeak(msg.id, msg.content, activeLanguage)
  }

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <TopBar
        isDockOpen={isDockOpen}
        onOpenDock={() => setIsDockOpen(true)}
        healthStatus={healthStatus}
        activeSubject={activeSubject}
        activeLanguage={activeLanguage}
        onSelectLanguage={handleSelectLanguage}
        ecoMode={ecoMode}
        onToggleEcoMode={() => setEcoMode((prev) => !prev)}
        stats={stats}
        hasMessages={messages.length > 0}
        isChatLoading={isLoading}
        onRequestClear={() => setIsClearConfirmOpen(true)}
        onExport={exportCurrentChat}
        resolvedTheme={resolvedTheme}
        onToggleTheme={toggleTheme}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <VaultDock
          isOpen={isDockOpen}
          onClose={() => setIsDockOpen(false)}
          subjects={subjects}
          activeSubject={activeSubject}
          onSelectSubject={setActiveSubject}
          onAddSubject={addSubject}
          documents={documents}
          isLoadingDocs={isLoadingDocs}
          isUploading={isUploading}
          uploadProgress={uploadProgress}
          deletingFile={deletingFile}
          onUploadFiles={uploadFiles}
          onDeleteDocument={removeDocument}
          sessions={sessions}
          activeSessionId={sessionId}
          onSelectSession={selectSession}
          onNewChat={handleNewChat}
          stats={stats}
        />

        <div className="flex min-w-0 flex-1 flex-col bg-stone-50 dark:bg-stone-950">
          <BriefStream
            messages={messages}
            isLoading={isLoading}
            activeSubject={activeSubject}
            documentCount={documents.length}
            activeMode={activeMode}
            onSelectMode={setActiveMode}
            onOpenDock={() => setIsDockOpen(true)}
            onSelectPrompt={handleSend}
            onSourceClick={handleSourceClick}
            speakingMessageId={speakingMessageId}
            voiceNotice={voiceNotice}
            onToggleSpeak={handleToggleSpeak}
          />
          <ComposerBar
            onSend={handleSend}
            isLoading={isLoading}
            language={activeLanguage}
            activeMode={activeMode}
            ecoMode={ecoMode}
            addToast={addToast}
          />
        </div>
      </div>

      <ConfirmDialog
        isOpen={isClearConfirmOpen}
        title="Clear Brief"
        message="This will delete all entries in this brief and reset its memory. Continue?"
        confirmLabel="Clear Brief"
        cancelLabel="Cancel"
        onConfirm={handleConfirmClear}
        onCancel={() => setIsClearConfirmOpen(false)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
