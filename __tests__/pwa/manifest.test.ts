import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface JuliusManifest {
  id?: string
  scope?: string
  start_url?: string
  display?: string
  icons?: Array<{ sizes?: string; purpose?: string }>
}

const manifest = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/manifest.json'), 'utf8')
) as JuliusManifest

describe('PWA manifest', () => {
  it('keeps a stable identity and covers every authenticated route', () => {
    expect(manifest.id).toBe('/chat')
    expect(manifest.scope).toBe('/')
    expect(manifest.start_url).toBe('/chat')
  })

  it('launches as a standalone app with installable icons', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
        expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
        expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
      ])
    )
  })
})
