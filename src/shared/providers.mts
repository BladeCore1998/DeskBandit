const goBase = 'https://opencode.ai/inference/go'
const goLegacy = 'https://opencode.ai/zen/go'
const deepSeekFlash = 'deepseek-flash'
const goFlash = 'deepseek-v4.1-flash'

// The form and the main process must agree on when a saved key still applies.
export function connectionBase(value: string) {
  let address = value.trim()
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(address)) address = 'http://' + address
  else if (/^([\w-]+\.)+[\w-]+(:\d+)?(\/|$)/.test(address)) address = 'https://' + address
  const url = URL.parse(address)
  if (!url || url.username || url.password || url.href.includes('?') || url.href.includes('#') ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) return
  return url.href.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
}

export function providerFor(baseURL: string) {
  switch (baseURL) {
    case 'https://api.deepseek.com':
    case 'https://api.deepseek.com/v1':
      return 'DeepSeek'
    case goBase:
    case goBase + '/openai/v1':
    case goBase + '/v1':
    case goLegacy:
    case goLegacy + '/v1':
      return 'OpenCode Go'
  }
}

export function chatEndpoint(baseURL: string) {
  if (baseURL === goBase) return baseURL + '/openai/v1/chat/completions'
  if (baseURL === goLegacy) return baseURL + '/v1/chat/completions'
  return baseURL + '/chat/completions'
}

export function modelId(baseURL: string, value: string) {
  let model = value.trim()
  switch (providerFor(baseURL)) {
    case 'DeepSeek':
      model = model.replace(/^deepseek\//, '')
      return model === goFlash || model === goFlash + '-1214' ? deepSeekFlash : model
    case 'OpenCode Go':
      model = model.replace(/^opencode-go\//, '')
      return model === deepSeekFlash ? goFlash : model
    default:
      return model
  }
}

export const effortLabels = {
  minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高'
}
export type Effort = keyof typeof effortLabels
// Omitted = use the model default. "none" explicitly asks the service to turn reasoning off.
export type ReasoningEffort = 'none' | Effort

export function usesDeepSeekThinking(baseURL: string, model: string) {
  const provider = providerFor(baseURL)
  return provider === 'DeepSeek' || (provider === 'OpenCode Go' && model.startsWith('deepseek-'))
}

export function effortOptions(baseURL: string, model: string): Effort[] {
  if (usesDeepSeekThinking(baseURL, model)) {
    if (providerFor(baseURL) === 'OpenCode Go' && model === 'deepseek-v4-pro') return ['high', 'max']
    return ['low', 'high', 'max']
  }
  return Object.keys(effortLabels) as Effort[]
}
