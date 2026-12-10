import { useCallback, useEffect, useState } from 'react'

const LANGUAGE_TO_BCP47 = {
  English: 'en-IN',
  Hindi: 'hi-IN',
  Kannada: 'kn-IN',
  Marathi: 'mr-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
}

function detectLocaleFromText(text) {
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN'
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn-IN'
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN'
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN'
  return 'en-IN'
}

function stripMarkdownForSpeech(markdown) {
  return (markdown || '')
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/\[Source:[^\]]+\]/gi, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|]/g, ' ')
    .replace(/\$\$?([^$]+)\$\$?/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

export function useSpeechSynthesis() {
  const [speakingMessageId, setSpeakingMessageId] = useState(null)
  const [voiceNotice, setVoiceNotice] = useState(null) // { messageId, text }
  const [voices, setVoices] = useState(() =>
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis.getVoices()
      : []
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return

    const updateVoices = () => {
      setVoices(window.speechSynthesis.getVoices())
    }
    updateVoices()
    window.speechSynthesis.addEventListener?.('voiceschanged', updateVoices)

    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', updateVoices)
      window.speechSynthesis.cancel()
    }
  }, [])

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
    setSpeakingMessageId(null)
  }, [])

  const toggleSpeak = useCallback(
    (messageId, rawText, language = 'English') => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceNotice({
          messageId,
          text: 'Text-to-speech is not supported in this browser.',
        })
        return
      }

      if (speakingMessageId === messageId) {
        stopSpeaking()
        return
      }

      window.speechSynthesis.cancel()
      const cleanText = stripMarkdownForSpeech(rawText)
      if (!cleanText) return

      const targetLocale =
        LANGUAGE_TO_BCP47[language] || detectLocaleFromText(cleanText)
      const baseLang = targetLocale.split('-')[0].toLowerCase()

      const availableVoices = voices.length ? voices : window.speechSynthesis.getVoices()
      const exactVoice = availableVoices.find(
        (v) => v.lang?.toLowerCase() === targetLocale.toLowerCase()
      )
      const prefixVoice = availableVoices.find((v) =>
        v.lang?.toLowerCase().startsWith(baseLang)
      )
      const chosenVoice = exactVoice || prefixVoice || null

      if (availableVoices.length > 0 && !chosenVoice) {
        setVoiceNotice({
          messageId,
          text: `No ${targetLocale} voice installed in your browser/OS; using default voice.`,
        })
      } else {
        setVoiceNotice(null)
      }

      const utterance = new SpeechSynthesisUtterance(cleanText)
      utterance.lang = targetLocale
      if (chosenVoice) {
        utterance.voice = chosenVoice
      }

      utterance.onend = () => {
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr))
      }
      utterance.onerror = () => {
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr))
      }

      setSpeakingMessageId(messageId)
      window.speechSynthesis.speak(utterance)
    },
    [speakingMessageId, stopSpeaking, voices]
  )

  return {
    speakingMessageId,
    voiceNotice,
    toggleSpeak,
    stopSpeaking,
  }
}
