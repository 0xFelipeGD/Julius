import type { PromptCategory } from './prompts.ts'

interface ModelTransaction {
  valor?: unknown
  category_id?: unknown
  descricao?: unknown
  dia?: unknown
  hora?: unknown
}

export interface JuliusResponse {
  tipo: 'registo' | 'conversa'
  mensagem_julius: string
  transacao?: {
    valor: number
    category_id: string
    category_name: string
    descricao: string
    dia: string
    hora: string
  }
}

export function buildResponseSchema(categories: PromptCategory[]): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['tipo', 'mensagem_julius', 'transacao'],
    properties: {
      tipo: { type: 'string', enum: ['registo', 'conversa'] },
      mensagem_julius: { type: 'string' },
      transacao: {
        anyOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['valor', 'category_id', 'descricao', 'dia', 'hora'],
            properties: {
              valor: { type: 'number' },
              category_id: { type: 'string', enum: categories.map((category) => category.id) },
              descricao: { type: 'string' },
              dia: { type: 'string' },
              hora: { type: 'string' },
            },
          },
          { type: 'null' },
        ],
      },
    },
  }
}

export function normalizeModelResponse(
  value: unknown,
  categories: PromptCategory[],
): JuliusResponse {
  const parsed = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const message = typeof parsed.mensagem_julius === 'string' && parsed.mensagem_julius.trim()
    ? parsed.mensagem_julius.trim()
    : 'Julius could not read that cleanly. Try again.'

  if (parsed.tipo !== 'registo' || !parsed.transacao || typeof parsed.transacao !== 'object') {
    return { tipo: 'conversa', mensagem_julius: message }
  }

  const transaction = parsed.transacao as ModelTransaction
  const categoryId = typeof transaction.category_id === 'string' ? transaction.category_id : ''
  const category = categories.find((candidate) => candidate.id === categoryId)
  const amount = typeof transaction.valor === 'number' ? transaction.valor : Number(transaction.valor)
  const description = typeof transaction.descricao === 'string' ? transaction.descricao.trim() : ''
  const date = typeof transaction.dia === 'string' ? transaction.dia.trim() : ''
  const time = typeof transaction.hora === 'string' ? transaction.hora.trim() : ''

  if (
    !category ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !description ||
    !/^\d{2}\/\d{2}\/\d{4}$/.test(date) ||
    !/^\d{2}:\d{2}$/.test(time)
  ) {
    return {
      tipo: 'conversa',
      mensagem_julius: 'I could not match that expense safely. Please rephrase it with the amount.',
    }
  }

  return {
    tipo: 'registo',
    mensagem_julius: message,
    transacao: {
      valor: Math.round((amount + Number.EPSILON) * 100) / 100,
      category_id: category.id,
      category_name: category.name,
      descricao: description.slice(0, 50),
      dia: date,
      hora: time,
    },
  }
}
