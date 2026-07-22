import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { hasLowTranscriptionConfidence, validateAudioMetadata } from './validation.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type AcceptedLanguage = 'pt' | 'en' | 'neutral'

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

async function requireUser(req: Request): Promise<void> {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    throw new RequestError('Session expired. Please log in again.', 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new RequestError('Voice transcription is not configured correctly.', 500)
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: { user }, error } = await supabase.auth.getUser()

  if (error || !user) {
    throw new RequestError('Session expired. Please log in again.', 401)
  }
}

async function classifyLanguage(openaiKey: string, text: string): Promise<AcceptedLanguage> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-5.4-mini',
      reasoning_effort: 'none',
      max_completion_tokens: 80,
      messages: [
        {
          role: 'system',
          content: 'Classify the language of a short expense transcription. Use pt for Portuguese, en for English, neutral for merchant names, numbers, currencies, or shared words with no clear language, and unsupported only when it is clearly another language. Do not rewrite the text.',
        },
        { role: 'user', content: text },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'transcription_language',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['language'],
            properties: {
              language: { type: 'string', enum: ['pt', 'en', 'neutral', 'unsupported'] },
            },
          },
        },
      },
    }),
  })

  if (!response.ok) {
    console.error('Language classification failed:', await response.text())
    throw new RequestError('Julius could not verify the recording language. Try again.', 502)
  }

  const payload = await response.json()
  const rawContent = payload.choices?.[0]?.message?.content ?? '{}'
  let language: string
  try {
    language = JSON.parse(rawContent).language as string
  } catch {
    throw new RequestError('Julius could not verify the recording language. Try again.', 502)
  }

  if (language === 'unsupported') {
    throw new RequestError('Voice input currently supports Portuguese and English only.', 422)
  }
  if (language !== 'pt' && language !== 'en' && language !== 'neutral') {
    throw new RequestError('Julius could not verify the recording language. Try again.', 422)
  }

  return language
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  try {
    await requireUser(req)

    const openaiKey = Deno.env.get('OPENAI_API_KEY')
    if (!openaiKey) throw new RequestError('Voice transcription is not configured correctly.', 500)

    const input = await req.formData()
    const audio = input.get('audio')
    const durationMs = Number(input.get('duration_ms'))
    if (!(audio instanceof File)) throw new RequestError('Add a voice recording and try again.', 400)

    const validationError = validateAudioMetadata(audio, durationMs)
    if (validationError) throw new RequestError(validationError, 400)

    const form = new FormData()
    form.append('file', audio, audio.name || 'julius-voice.webm')
    form.append('model', 'gpt-4o-transcribe')
    form.append('response_format', 'json')
    form.append('temperature', '0')
    form.append('include[]', 'logprobs')
    form.append('prompt', 'A short personal expense in Portuguese or English. Preserve merchant names, amounts, decimal separators, currencies, dates, and arithmetic exactly as spoken. Do not translate.')

    const transcriptionResponse = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openaiKey}` },
      body: form,
    })

    if (!transcriptionResponse.ok) {
      console.error('OpenAI transcription failed:', await transcriptionResponse.text())
      throw new RequestError('Julius could not transcribe that recording. Try again.', 502)
    }

    const transcription = await transcriptionResponse.json()
    const text = typeof transcription.text === 'string' ? transcription.text.trim() : ''
    if (!text) throw new RequestError('Julius could not hear any speech. Try recording again.', 422)

    const language = await classifyLanguage(openaiKey, text)

    return jsonResponse({
      text,
      language,
      low_confidence: hasLowTranscriptionConfidence(transcription.logprobs),
    })
  } catch (error) {
    console.error('julius-transcribe error:', error)
    const status = error instanceof RequestError ? error.status : 500
    const message = error instanceof RequestError
      ? error.message
      : 'Voice transcription failed. Try again.'
    return jsonResponse({ error: message }, status)
  }
})
