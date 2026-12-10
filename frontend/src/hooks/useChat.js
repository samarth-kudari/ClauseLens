import { useCallback, useEffect, useState } from 'react'
import {
  clearSessionMessages,
  createSession,
  exportSessionFile,
  fetchSessions,
  fetchSessionThread,
  fetchStats,
  sendChatMessage,
  updateSessionPreferences,
} from '../api'

function createLocalId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `brief_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export function useChat(addToast, { onSessionLoaded } = {}) {
  const [sessions, setSessions] = useState([])
  const [sessionId, setSessionId] = useState(createLocalId)
  const [messages, setMessages] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingSessions, setIsLoadingSessions] = useState(false)
  const [stats, setStats] = useState({
    cache_hits: 0,
    eco_queries: 0,
    deep_queries: 0,
    calls_saved: 0,
  })

  const refreshSessions = useCallback(async (signal) => {
    setIsLoadingSessions(true)
    try {
      const data = await fetchSessions(signal)
      setSessions(data?.sessions || [])
    } catch (err) {
      if (err.name !== 'AbortError') {
        // Ignore transient boot error
      }
    } finally {
      setIsLoadingSessions(false)
    }
  }, [])

  const refreshStats = useCallback(async (signal) => {
    try {
      const data = await fetchStats(signal)
      if (data?.stats) {
        setStats(data.stats)
      }
    } catch {
      // Ignore transient error
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    refreshSessions(controller.signal)
    refreshStats(controller.signal)
    return () => controller.abort()
  }, [refreshSessions, refreshStats])

  const startNewChat = useCallback(
    async (subject = 'Contracts', language = 'English') => {
      try {
        const created = await createSession({ subject, language, title: 'New Brief' })
        setSessionId(created.id)
        setMessages([])
        setSessions((prev) => [created, ...prev.filter((s) => s.id !== created.id)])
        return created
      } catch (err) {
        const localId = createLocalId()
        setSessionId(localId)
        setMessages([])
        addToast({
          type: 'error',
          title: 'Could not create saved brief',
          message: err.message,
        })
        return null
      }
    },
    [addToast]
  )

  const selectSession = useCallback(
    async (id) => {
      if (!id || isLoading) return
      try {
        const thread = await fetchSessionThread(id)
        setSessionId(thread.id)
        setMessages(
          (thread.messages || []).map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            sources: m.sources || [],
            meta: m.meta || {},
          }))
        )
        onSessionLoaded?.(thread)
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Could not load brief',
          message: err.message,
        })
      }
    },
    [addToast, isLoading, onSessionLoaded]
  )

  const sendMessage = useCallback(
    async (text, subject, language = 'English', mode = 'qa', ecoMode = true) => {
      const trimmed = text.trim()
      if (!trimmed || isLoading) return

      const userMsg = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: trimmed,
        sources: [],
        meta: { mode },
      }

      setMessages((prev) => [...prev, userMsg])
      setIsLoading(true)

      try {
        const data = await sendChatMessage({
          sessionId,
          message: trimmed,
          subject,
          language,
          mode,
          ecoMode,
        })

        const assistantMsg = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: data.answer,
          sources: Array.isArray(data.sources) ? data.sources : [],
          meta: {
            mode: data.mode || mode,
            eco_mode: Boolean(data.eco_mode),
            cached: Boolean(data.cached),
          },
        }
        setMessages((prev) => [...prev, assistantMsg])
        if (data?.stats) {
          setStats(data.stats)
        }
        await refreshSessions()
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Analysis error',
          message: err.message,
        })
      } finally {
        setIsLoading(false)
      }
    },
    [addToast, isLoading, refreshSessions, sessionId]
  )

  const clearCurrentChat = useCallback(async () => {
    try {
      await clearSessionMessages(sessionId)
      setMessages([])
      await refreshSessions()
      addToast({
        type: 'success',
        title: 'Brief cleared',
        message: 'Entries cleared and thread memory reset.',
      })
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Clear failed',
        message: err.message,
      })
    }
  }, [addToast, refreshSessions, sessionId])

  const exportCurrentChat = useCallback(
    async (format) => {
      try {
        const filename = await exportSessionFile(sessionId, format)
        addToast({
          type: 'success',
          title: 'Brief exported',
          message: `Downloaded ${filename}`,
        })
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Export failed',
          message: err.message,
        })
      }
    },
    [addToast, sessionId]
  )

  const updateCurrentSessionLanguage = useCallback(
    async (language) => {
      const existsInDb = sessions.some((s) => s.id === sessionId)
      if (!existsInDb) return
      try {
        await updateSessionPreferences(sessionId, { language })
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, language } : s))
        )
      } catch {
        // Non-blocking
      }
    },
    [sessionId, sessions]
  )

  return {
    sessions,
    sessionId,
    setSessionId,
    messages,
    setMessages,
    isLoading,
    isLoadingSessions,
    stats,
    refreshSessions,
    startNewChat,
    selectSession,
    sendMessage,
    clearCurrentChat,
    exportCurrentChat,
    updateCurrentSessionLanguage,
  }
}
