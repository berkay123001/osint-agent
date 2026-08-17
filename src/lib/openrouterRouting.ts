/**
 * OpenRouter model + provider yönlendirmesi (tek noktadan).
 *
 * Tüm ajanlar TEK model ve TEK provider kullanır:
 *   deepseek/deepseek-v4-flash-0731  @  Baidu Qianfan (baidu/fp8)
 *
 * Baidu endpoint'i: 1.048.576 token bağlam, 131.072 max completion,
 * tools/tool_choice destekli, %43 indirimli fiyat ($0.0798 / $0.1596 per M).
 *
 * `only: ['baidu']` + `allow_fallbacks: false` → StreamLake, Decart ve diğer
 * tüm provider'lar dışlanır. Env ile gevşetme YOK: Baidu hata verirse istek
 * hata döner, başka provider'a düşmez.
 */
export const OPENROUTER_MODEL = 'deepseek/deepseek-v4-flash-0731'

export const OPENROUTER_PROVIDER = {
  only: ['baidu'],
  allow_fallbacks: false,
} as const

/**
 * OpenAI SDK tipleri OpenRouter'a özel `provider` alanını bilmez;
 * ekstra gövde alanı olarak gönderilir.
 */
export function withProviderRouting<T extends object>(request: T): T {
  return { ...request, provider: OPENROUTER_PROVIDER } as T
}
