import { describe, expect, it } from 'vitest'
import {
  formatRecordingDuration,
  getAudioFileExtension,
  getSupportedAudioMimeType,
} from '@/lib/audio/recording'

describe('voice recording helpers', () => {
  it('uses the first recording format supported by the browser', () => {
    expect(getSupportedAudioMimeType((type) => type === 'audio/mp4')).toBe('audio/mp4')
    expect(getSupportedAudioMimeType(() => false)).toBeUndefined()
  })

  it('maps browser mime types to accepted audio extensions', () => {
    expect(getAudioFileExtension('audio/webm;codecs=opus')).toBe('webm')
    expect(getAudioFileExtension('audio/mp4')).toBe('m4a')
    expect(getAudioFileExtension('audio/ogg;codecs=opus')).toBe('ogg')
  })

  it('formats the one-minute recording timer', () => {
    expect(formatRecordingDuration(0)).toBe('0:00')
    expect(formatRecordingDuration(9)).toBe('0:09')
    expect(formatRecordingDuration(60)).toBe('1:00')
  })
})
