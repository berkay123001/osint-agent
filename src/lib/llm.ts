import OpenAI from 'openai'
import { OPENROUTER_MODEL, withProviderRouting } from './openrouterRouting.js'

const MODEL = OPENROUTER_MODEL

const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: 'https://openrouter.ai/api/v1',
})

export interface LLMResponse {
  text: string
}

export async function llmGenerate(prompt: string): Promise<LLMResponse> {
  const completion = await client.chat.completions.create(withProviderRouting({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 2048,
  }))

  const text = completion.choices[0]?.message?.content || ''
  return { text }
}

export async function llmGenerateJSON<T>(prompt: string): Promise<T | null> {
  const completion = await client.chat.completions.create(withProviderRouting({
    model: MODEL,
    messages: [
      {
        role: 'system',
        content: 'You must respond ONLY with valid JSON. No markdown, no explanation, no extra text.',
      },
      { role: 'user', content: prompt },
    ],
    max_tokens: 2048,
    response_format: { type: 'json_object' },
  }))

  const text = completion.choices[0]?.message?.content || ''
  try {
    return JSON.parse(text) as T
  } catch {
    // If JSON_object format is not supported, try raw parse
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]) as T
    }
    return null
  }
}
