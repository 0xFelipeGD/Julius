export const MAX_RECORDING_MS = 60_000

const MIME_TYPE_PREFERENCES = [
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/webm',
  'audio/ogg;codecs=opus',
]

export function getSupportedAudioMimeType(
  isTypeSupported: (mimeType: string) => boolean,
): string | undefined {
  return MIME_TYPE_PREFERENCES.find((mimeType) => isTypeSupported(mimeType))
}

export function getAudioFileExtension(mimeType: string): string {
  const baseType = mimeType.split(';')[0].toLowerCase()
  if (baseType === 'audio/mp4') return 'm4a'
  if (baseType === 'audio/ogg') return 'ogg'
  if (baseType === 'audio/wav') return 'wav'
  return 'webm'
}

export function formatRecordingDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safeSeconds / 60)
  const seconds = safeSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function getMicrophoneErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return 'Microphone access was blocked. Allow it in your browser settings and try again.'
    }
    if (error.name === 'NotFoundError') {
      return 'No microphone was found on this device.'
    }
  }

  return 'Julius could not start the microphone. Try again.'
}
