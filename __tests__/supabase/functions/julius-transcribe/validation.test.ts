import { describe, expect, it } from 'vitest'
import {
  hasLowTranscriptionConfidence,
  validateAudioMetadata,
} from '@/supabase/functions/julius-transcribe/validation'

describe('voice transcription validation', () => {
  it('accepts supported browser audio within the recording limit', () => {
    expect(validateAudioMetadata(
      { size: 480_000, type: 'audio/webm;codecs=opus' },
      59_000,
    )).toBeNull()
  })

  it('rejects empty, oversized, unsupported, and overlong recordings', () => {
    expect(validateAudioMetadata({ size: 0, type: 'audio/webm' }, 1_000)).toContain('empty')
    expect(validateAudioMetadata({ size: 3_000_000, type: 'audio/webm' }, 60_000)).toContain('too large')
    expect(validateAudioMetadata({ size: 100, type: 'audio/aac' }, 1_000)).toContain('not supported')
    expect(validateAudioMetadata({ size: 100, type: 'audio/webm' }, 70_000)).toContain('under one minute')
  })

  it('flags missing or weak token confidence for careful review', () => {
    expect(hasLowTranscriptionConfidence(undefined)).toBe(true)
    expect(hasLowTranscriptionConfidence([{ logprob: -0.05 }, { logprob: -0.1 }])).toBe(false)
    expect(hasLowTranscriptionConfidence([{ logprob: -0.2 }, { logprob: -1.4 }])).toBe(true)
  })
})
