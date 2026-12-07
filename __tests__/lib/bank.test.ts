import { describe, expect, it } from 'vitest'
import { defaultGroceryCategory } from '@/lib/bank'
import type { Category } from '@/lib/types'

const cat = (name: string, extra: Partial<Category> = {}): Category => ({
  id: name,
  user_id: 'u',
  name,
  normalized_name: name.toLowerCase(),
  color: '#000',
  icon: 'x',
  sort_order: 0,
  is_fallback: false,
  ...extra,
})

describe('defaultGroceryCategory', () => {
  it('prefers a supermarket category over the legacy food tag', () => {
    const categories = [cat('Fast Food', { legacy_tag: 'Alimentacao' }), cat('Supermarket'), cat('Other', { is_fallback: true })]
    expect(defaultGroceryCategory(categories)?.name).toBe('Supermarket')
  })

  it('falls back to food, then the fallback category', () => {
    expect(defaultGroceryCategory([cat('Food', { legacy_tag: 'Alimentacao' }), cat('Other', { is_fallback: true })])?.name).toBe('Food')
    expect(defaultGroceryCategory([cat('Transport'), cat('Other', { is_fallback: true })])?.name).toBe('Other')
  })
})
