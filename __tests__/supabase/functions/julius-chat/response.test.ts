import { describe, expect, it } from 'vitest'
import {
  buildResponseSchema,
  normalizeModelResponse,
} from '@/supabase/functions/julius-chat/response'

const categories = [
  { id: 'coffee-id', name: 'Cafés' },
  { id: 'other-id', name: 'Outros', is_fallback: true },
]

describe('Julius structured response', () => {
  it('restricts the schema to the authenticated category ids', () => {
    const schema = buildResponseSchema(categories) as {
      properties: { transacao: { anyOf: Array<{ properties?: { category_id?: { enum: string[] } } }> } }
    }

    expect(schema.properties.transacao.anyOf[0].properties?.category_id?.enum)
      .toEqual(['coffee-id', 'other-id'])
  })

  it('derives the exact category name on the server', () => {
    expect(normalizeModelResponse({
      tipo: 'registo',
      mensagem_julius: 'Coffee noted.',
      transacao: {
        valor: 2.5,
        category_id: 'coffee-id',
        descricao: 'Coffee',
        dia: '22/07/2026',
        hora: '09:30',
      },
    }, categories)).toEqual({
      tipo: 'registo',
      mensagem_julius: 'Coffee noted.',
      transacao: {
        valor: 2.5,
        category_id: 'coffee-id',
        category_name: 'Cafés',
        descricao: 'Coffee',
        dia: '22/07/2026',
        hora: '09:30',
      },
    })
  })

  it('rejects invented category ids instead of silently using a fallback', () => {
    const result = normalizeModelResponse({
      tipo: 'registo',
      mensagem_julius: 'Done.',
      transacao: {
        valor: 20,
        category_id: 'invented-id',
        descricao: 'Supermarket',
        dia: '22/07/2026',
        hora: '09:30',
      },
    }, categories)

    expect(result.tipo).toBe('conversa')
    expect(result.transacao).toBeUndefined()
  })
})
