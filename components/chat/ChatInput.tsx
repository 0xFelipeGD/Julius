'use client'

import { LoaderCircle, Mic, SendHorizontal, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  formatRecordingDuration,
  getAudioFileExtension,
  getMicrophoneErrorMessage,
  getSupportedAudioMimeType,
  MAX_RECORDING_MS,
} from '@/lib/audio/recording'
import type { VoiceTranscriptionResult } from '@/lib/types'

interface ChatInputProps {
  onSend: (message: string) => void
  onTranscribe: (audio: File, durationMs: number) => Promise<VoiceTranscriptionResult>
  disabled?: boolean
}

type VoiceState = 'idle' | 'requesting' | 'recording' | 'transcribing'
type Notice = { tone: 'info' | 'warning' | 'error'; text: string }

export function ChatInput({ onSend, onTranscribe, disabled }: ChatInputProps) {
  const [text, setText] = useState('')
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [notice, setNotice] = useState<Notice | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingStartedAtRef = useRef(0)
  const shouldTranscribeRef = useRef(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  function resizeTextarea() {
    requestAnimationFrame(() => {
      const textarea = textareaRef.current
      if (!textarea) return
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 112)}px`
      textarea.focus()
    })
  }

  function clearRecordingTimers() {
    if (intervalRef.current) clearInterval(intervalRef.current)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    intervalRef.current = null
    timeoutRef.current = null
  }

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      shouldTranscribeRef.current = false
      clearRecordingTimers()
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
      stopStream()
    }
  }, [])

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim() || disabled || voiceState !== 'idle') return
    onSend(text.trim())
    setText('')
    setNotice(null)
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setText(e.target.value)
    const element = e.target
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 112)}px`
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit(e)
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'recording') return
    setVoiceState('transcribing')
    clearRecordingTimers()
    recorder.stop()
  }

  function cancelRecording() {
    shouldTranscribeRef.current = false
    clearRecordingTimers()
    const recorder = recorderRef.current
    if (recorder?.state === 'recording') recorder.stop()
    stopStream()
    recorderRef.current = null
    chunksRef.current = []
    setRecordingSeconds(0)
    setVoiceState('idle')
    setNotice(null)
  }

  async function startRecording() {
    if (disabled || voiceState !== 'idle') return
    setNotice(null)

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice({ tone: 'error', text: 'Voice recording is not supported by this browser.' })
      return
    }

    setVoiceState('requesting')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      streamRef.current = stream

      const mimeType = getSupportedAudioMimeType(MediaRecorder.isTypeSupported.bind(MediaRecorder))
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64_000,
      })

      recorderRef.current = recorder
      chunksRef.current = []
      shouldTranscribeRef.current = true
      recordingStartedAtRef.current = Date.now()

      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      })

      recorder.addEventListener('error', () => {
        shouldTranscribeRef.current = false
        clearRecordingTimers()
        stopStream()
        if (!mountedRef.current) return
        setVoiceState('idle')
        setNotice({ tone: 'error', text: 'The recording stopped unexpectedly. Try again.' })
      })

      recorder.addEventListener('stop', async () => {
        clearRecordingTimers()
        stopStream()
        recorderRef.current = null

        const shouldTranscribe = shouldTranscribeRef.current
        shouldTranscribeRef.current = false
        if (!shouldTranscribe || !mountedRef.current) return

        const durationMs = Math.min(Date.now() - recordingStartedAtRef.current, MAX_RECORDING_MS)
        const chunks = chunksRef.current
        chunksRef.current = []
        const recordingType = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(chunks, { type: recordingType })

        if (blob.size === 0) {
          setVoiceState('idle')
          setNotice({ tone: 'error', text: 'The recording was empty. Try again.' })
          return
        }

        const extension = getAudioFileExtension(recordingType)
        const file = new File([blob], `julius-voice.${extension}`, { type: recordingType })

        try {
          const result = await onTranscribe(file, durationMs)
          if (!mountedRef.current) return
          setText(result.text)
          setNotice({
            tone: result.low_confidence ? 'warning' : 'info',
            text: result.low_confidence
              ? 'Check names and amounts carefully before sending.'
              : 'Transcript ready. Review it before sending.',
          })
          resizeTextarea()
        } catch (error) {
          if (!mountedRef.current) return
          setNotice({
            tone: 'error',
            text: error instanceof Error ? error.message : 'Julius could not transcribe that recording.',
          })
        } finally {
          if (mountedRef.current) {
            setRecordingSeconds(0)
            setVoiceState('idle')
          }
        }
      })

      recorder.start(250)
      setRecordingSeconds(0)
      setVoiceState('recording')
      intervalRef.current = setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000))
      }, 250)
      timeoutRef.current = setTimeout(stopRecording, MAX_RECORDING_MS)
    } catch (error) {
      stopStream()
      setVoiceState('idle')
      setNotice({ tone: 'error', text: getMicrophoneErrorMessage(error) })
    }
  }

  const isWorkingWithVoice = voiceState === 'requesting' || voiceState === 'transcribing'

  return (
    <form
      onSubmit={handleSubmit}
      className="border-t border-julius-border bg-julius-card px-3 py-3"
    >
      {voiceState === 'recording' ? (
        <div className="flex min-h-14 items-center gap-2 rounded-2xl border border-julius-danger/25 bg-julius-danger-soft px-2 py-1.5">
          <button
            type="button"
            onClick={cancelRecording}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-julius-muted transition hover:bg-julius-card hover:text-julius-text active:scale-[0.98]"
            aria-label="Cancel recording"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2 px-1" role="status" aria-live="polite">
            <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-julius-danger" />
            <span className="truncate text-sm font-medium text-julius-text">Recording</span>
            <span className="ml-auto text-sm font-semibold tabular-nums text-julius-danger">
              {formatRecordingDuration(recordingSeconds)}
            </span>
          </div>
          <button
            type="button"
            onClick={stopRecording}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-julius-danger text-julius-on-accent transition active:scale-[0.98]"
            aria-label="Stop and transcribe"
          >
            <Square className="h-4 w-4 fill-current" strokeWidth={2} />
          </button>
        </div>
      ) : (
        <div className="flex min-w-0 items-end gap-2 rounded-2xl border border-julius-border bg-julius-raised px-2 py-1.5 shadow-[0_12px_32px_rgba(56,42,77,0.08)] focus-within:border-julius-accent/45">
          {isWorkingWithVoice ? (
            <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 text-sm text-julius-muted" role="status">
              <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-julius-accent" />
              <span>{voiceState === 'requesting' ? 'Waiting for microphone…' : 'Transcribing…'}</span>
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={text}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              disabled={disabled}
              placeholder="Write to Julius..."
              rows={1}
              className="max-h-28 min-h-11 min-w-0 flex-1 resize-none break-words bg-transparent px-2 py-3 text-sm leading-5 text-julius-text placeholder:text-julius-muted focus:outline-none disabled:opacity-50 [overflow-wrap:anywhere]"
            />
          )}

          {!text.trim() && !isWorkingWithVoice && (
            <button
              type="button"
              onClick={startRecording}
              disabled={disabled}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-julius-accent transition hover:bg-julius-accent-soft active:scale-[0.98] disabled:opacity-35"
              aria-label="Record an expense"
            >
              <Mic className="h-5 w-5" strokeWidth={2} />
            </button>
          )}

          {!!text.trim() && !isWorkingWithVoice && (
            <button
              type="submit"
              disabled={disabled}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-julius-accent text-julius-on-accent transition duration-200 hover:brightness-105 active:scale-[0.98] disabled:opacity-35"
              aria-label="Send"
            >
              <SendHorizontal className="h-5 w-5" strokeWidth={2} />
            </button>
          )}
        </div>
      )}

      {notice && voiceState === 'idle' && (
        <p
          className={`mt-2 px-1 text-xs ${
            notice.tone === 'error'
              ? 'text-julius-danger'
              : notice.tone === 'warning'
                ? 'text-julius-warning'
                : 'text-julius-muted'
          }`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      )}
    </form>
  )
}
