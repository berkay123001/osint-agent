/**
 * OpenRouter model + provider yönlendirmesi (tek noktadan).
 *
 * Tüm ajanlar aynı modeli ve aynı provider'ı kullanır:
 *   deepseek/deepseek-v4-flash-0731  @  Baidu (baidu/fp8)
 *
 * Baidu endpoint'i: 1.048.576 token bağlam, 131.072 max completion,
 * tools/tool_choice destekli, %43 indirimli fiyat ($0.0798 / $0.1596 per M).
 * `only: ['baidu']` + `allow_fallbacks: false` → StreamLake, Decart gibi
 * diğer provider'lar dışlanır; Baidu hata verirse istek de hata döner.
 *
 * Baidu endpoint'i geçici olarak 502 verirse kod değiştirmeden geçici olarak
 * gevşetmek için:
 *   OPENROUTER_PROVIDER_ONLY=baidu,streamlake
 *   OPENROUTER_ALLOW_FALLBACKS=1
 */
export const OPENROUTER_MODEL = 'deepseek/deepseek-v4-flash-0731'

const PROVIDER_ONLY = (process.env.OPENROUTER_PROVIDER_ONLY ?? 'baidu')
  .split(',')
  .map(slug => slug.trim())
  .filter(slug => slug.length > 0)

export const OPENROUTER_PROVIDER = {
  only: PROVIDER_ONLY,
  allow_fallbacks: process.env.OPENROUTER_ALLOW_FALLBACKS === '1',
}

/**
 * OpenAI SDK tipleri OpenRouter'a özel `provider` alanını bilmez;
 * ekstra gövde alanı olarak gönderilir.
 */
export function withProviderRouting<T extends object>(request: T): T {
  return { ...request, provider: OPENROUTER_PROVIDER } as T
}
