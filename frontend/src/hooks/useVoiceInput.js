import { useCallback, useEffect, useRef, useState } from 'react'
import { transcribeAudio } from '../api'

const SPEECH_LANG_MAP = {
  English: 'en-IN',
  Hindi: 'hi-IN',
  Kannada: 'kn-IN',
  Marathi: 'mr-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
}

export function useVoiceInput({ language = 'English', onTranscript, addToast }) {
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [usingFallback, setUsingFallback] = useState(false)

  const mediaRecorderRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const recognitionRef = useRef(null)
  const isHoldingRef = useRef(false)

  const cleanupStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
  }, [])

  const startWebSpeechFallback = useCallback(
    (reasonMessage) => {
      const SpeechRecognition =
        window.SpeechRecognition || window.webkitSpeechRecognition
      if (!SpeechRecognition) {
        addToast({
          type: 'error',
          title: 'Voice input unavailable',
          message:
            reasonMessage ||
            'Neither microphone recording nor browser Web Speech API is supported here.',
        })
        setIsRecording(false)
        isHoldingRef.current = false
        return
      }

      setUsingFallback(true)
      const recognition = new SpeechRecognition()
      recognition.lang = SPEECH_LANG_MAP[language] || 'en-IN'
      recognition.interimResults = false
      recognition.maxAlternatives = 1

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim()
        if (transcript) {
          onTranscript(transcript)
        }
      }

      recognition.onerror = (event) => {
        setIsRecording(false)
        isHoldingRef.current = false
        if (event.error !== 'aborted' && event.error !== 'no-speech') {
          addToast({
            type: 'error',
            title: 'Speech recognition failed',
            message: `Browser speech fallback error: ${event.error}`,
          })
        }
      }

      recognition.onend = () => {
        setIsRecording(false)
        recognitionRef.current = null
      }

      recognitionRef.current = recognition
      try {
        recognition.start()
        setIsRecording(true)
        if (reasonMessage) {
          addToast({
            type: 'info',
            title: 'Using Web Speech fallback',
            message: reasonMessage,
            duration: 4500,
          })
        }
      } catch (err) {
        setIsRecording(false)
        isHoldingRef.current = false
        addToast({
          type: 'error',
          title: 'Speech recognition error',
          message: err.message,
        })
      }
    },
    [addToast, language, onTranscript]
  )

  const startRecording = useCallback(async () => {
    if (isRecording || isTranscribing) return
    isHoldingRef.current = true

    if (usingFallback || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      startWebSpeechFallback(
        usingFallback ? null : 'MediaRecorder unavailable — using browser Web Speech API.'
      )
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!isHoldingRef.current) {
        for (const t of stream.getTracks()) t.stop()
        return
      }

      streamRef.current = stream
      chunksRef.current = []

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : ''

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      mediaRecorderRef.current = recorder

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }

      recorder.onstop = async () => {
        cleanupStream()
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        })
        chunksRef.current = []
        mediaRecorderRef.current = null

        if (blob.size < 100) {
          return
        }

        setIsTranscribing(true)
        try {
          const data = await transcribeAudio(blob, language)
          if (data?.text) {
            onTranscript(data.text)
          } else {
            addToast({
              type: 'info',
              title: 'No speech detected',
              message: 'Try holding the mic button slightly longer while speaking.',
              duration: 3500,
            })
          }
        } catch (err) {
          setUsingFallback(true)
          addToast({
            type: 'warning',
            title: 'Groq Whisper unavailable',
            message: `${err.message} Switched to browser Web Speech fallback for your next voice press.`,
            duration: 6000,
          })
        } finally {
          setIsTranscribing(false)
        }
      }

      recorder.start()
      setIsRecording(true)
    } catch (err) {
      cleanupStream()
      const msg =
        err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError'
          ? 'Microphone permission denied — trying browser Web Speech API fallback.'
          : 'Could not start microphone recorder — trying browser Web Speech API fallback.'
      startWebSpeechFallback(msg)
    }
  }, [
    addToast,
    cleanupStream,
    isRecording,
    isTranscribing,
    language,
    onTranscript,
    startWebSpeechFallback,
    usingFallback,
  ])

  const stopRecording = useCallback(() => {
    isHoldingRef.current = false
    setIsRecording(false)

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // Ignore already-stopped recognition
      }
    }
  }, [])

  useEffect(() => {
    return () => {
      cleanupStream()
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }, [cleanupStream])

  return {
    isRecording,
    isTranscribing,
    usingFallback,
    startRecording,
    stopRecording,
  }
}
