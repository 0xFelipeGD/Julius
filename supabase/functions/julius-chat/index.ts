import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { buildPrompt, type PromptCategory } from './prompts.ts'
import { normalizeExpenseAmountText } from './normalize.ts'
import { buildResponseSchema, normalizeModelResponse } from './response.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface HistoryItem {
  role: 'user' | 'julius'
  content: string
}

interface RequestBody {
  mensagem: string
  historico?: HistoryItem[]
  timezone?: string
}

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function getLocalParts(timezone: string): { date: string; time: string } {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)

  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return {
    date: `${get('day')}/${get('month')}/${get('year')}`,
    time: `${get('hour')}:${get('minute')}`,
  }
}

async function loadUserCategories(req: Request): Promise<PromptCategory[]> {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    throw new RequestError('Session expired. Please log in again.', 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new RequestError('Julius is not configured correctly.', 500)
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError || !user) {
    throw new RequestError('Session expired. Please log in again.', 401)
  }

  const { data, error } = await supabase
    .from('user_categories')
    .select('id, name, is_fallback, legacy_tag, sort_order')
    .eq('user_id', user.id)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    console.error('Category query failed:', error)
    throw new RequestError('Julius could not load your categories. Try again.', 503)
  }

  if (!data?.length) {
    throw new RequestError('Create at least one category before adding an expense with Julius.', 409)
  }

  return data.map((category) => ({
    id: String(category.id),
    name: String(category.name),
    is_fallback: Boolean(category.is_fallback),
    legacy_tag: category.legacy_tag ? String(category.legacy_tag) : null,
  }))
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  try {
    const body: RequestBody = await req.json()
    const { mensagem, historico = [], timezone = 'Europe/Lisbon' } = body
    const trimmedMessage = mensagem?.trim()

    if (!trimmedMessage) {
      return jsonResponse({
        tipo: 'conversa',
        mensagem_julius: 'Tell me what you spent and I will prepare the transaction.',
      })
    }

    const openaiKey = Deno.env.get('OPENAI_API_KEY')
    if (!openaiKey) throw new Error('OPENAI_API_KEY not configured')

    const effectiveCategories = await loadUserCategories(req)
    const current = getLocalParts(timezone)
    const systemPrompt = `${buildPrompt(effectiveCategories)}\n\nCurrent local date and time: ${current.date} at ${current.time}.`
    const modelMessage = normalizeExpenseAmountText(trimmedMessage)
    const messages: Array<{ role: string; content: string }> = [
      { role: 'system', content: systemPrompt },
    ]

    for (const item of historico.slice(-10)) {
      messages.push({
        role: item.role === 'julius' ? 'assistant' : 'user',
        content: item.content,
      })
    }

    messages.push({
      role: 'user',
      content: `[TODAY IS ${current.date} at ${current.time}] ${modelMessage}`,
    })

    const openaiRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-5.4-mini',
        messages,
        reasoning_effort: 'low',
        max_completion_tokens: 600,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'julius_expense_response',
            strict: true,
            schema: buildResponseSchema(effectiveCategories),
          },
        },
      }),
    })

    if (!openaiRes.ok) {
      const errorBody = await openaiRes.text()
      console.error('OpenAI error:', errorBody)
      throw new RequestError('Julius could not analyse that expense. Try again.', 502)
    }

    const openaiData = await openaiRes.json()
    const rawContent = openaiData.choices?.[0]?.message?.content ?? '{}'

    let parsed: unknown
    try {
      parsed = JSON.parse(rawContent)
    } catch {
      parsed = { tipo: 'conversa', mensagem_julius: rawContent, transacao: null }
    }

    return jsonResponse(normalizeModelResponse(parsed, effectiveCategories))
  } catch (err) {
    console.error('julius-chat error:', err)
    const status = err instanceof RequestError ? err.status : 500
    const message = err instanceof Error ? err.message : 'Julius had a technical issue. Try again.'
    return jsonResponse({ error: message }, status)
  }
})
