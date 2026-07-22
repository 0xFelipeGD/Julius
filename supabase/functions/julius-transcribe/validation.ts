export const MAX_AUDIO_BYTES = 2 * 1024 * 1024
export const MAX_AUDIO_DURATION_MS = 65_000

const SUPPORTED_AUDIO_TYPES = new Set([
  'audio/flac',
  'audio/mp3',
  'audio/mp4',
  'audio/mpeg',
  'audio/mpga',
  'audio/m4a',
  'audio/x-m4a',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
])

interface AudioMetadata {
  size: number
  type: string
}

interface TokenLogprob {
  logprob?: unknown
}

export function validateAudioMetadata(audio: AudioMetadata, durationMs: number): string | null {
  const baseType = audio.type.split(';')[0].toLowerCase()

  if (audio.size <= 0) return 'The recording is empty. Try again.'
  if (audio.size > MAX_AUDIO_BYTES) return 'The recording is too large. Keep it under one minute.'
  if (!SUPPORTED_AUDIO_TYPES.has(baseType)) return 'This audio format is not supported on your device.'
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_AUDIO_DURATION_MS) {
    return 'Keep voice recordings under one minute.'
  }

  return null
}

export function hasLowTranscriptionConfidence(logprobs: TokenLogprob[] | undefined): boolean {
  const scores = (logprobs ?? [])
    .map((item) => typeof item.logprob === 'number' ? item.logprob : Number.NaN)
    .filter(Number.isFinite)

  if (scores.length === 0) return true

  const average = scores.reduce((total, score) => total + score, 0) / scores.length
  const uncertainShare = scores.filter((score) => score < -1).length / scores.length
  return average < -0.5 || uncertainShare > 0.2
}
