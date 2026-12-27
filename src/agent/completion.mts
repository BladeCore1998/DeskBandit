import { chatEndpoint, providerFor, usesDeepSeekThinking, type ReasoningEffort } from '../shared/providers.mts'

export interface ModelRequest {
  baseURL: string
  model: string
  key: string
  sessionId?: string
  reasoningEffort?: ReasoningEffort
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[]
}

export class ModelError extends Error {}

function reasoningOptions({ baseURL, model, reasoningEffort }: ModelRequest) {
  if (!reasoningEffort) return {}
  if (!usesDeepSeekThinking(baseURL, model)) return { reasoning_effort: reasoningEffort }
  if (reasoningEffort === 'none') return { thinking: { type: 'disabled' } }
  return { thinking: { type: 'enabled' }, reasoning_effort: reasoningEffort }
}

function failureHint(status: number, request: ModelRequest) {
  const provider = providerFor(request.baseURL)
  if (status === 401 || status === 403) {
    return provider === 'OpenCode Go' ? '请检查 OpenCode 工作区密钥、Go 订阅和模型访问权限。' : '请检查 API 密钥和模型权限。'
  }
  if (status === 402) return '请检查账户余额或订阅额度。'
  if (status === 429) return '请求过多或额度不足。'
  if (status === 400 || status === 422) {
    if (request.reasoningEffort) return '请核对模型 ID，或将推理改为「跟随模型」后重试。'
    if (provider === 'DeepSeek') return '请核对模型 ID，DeepSeek 直连的 Flash 请填 deepseek-flash。'
    if (provider === 'OpenCode Go') return '请检查 Go 模型 ID 和工作区权限。'
  }
  return '请检查服务地址和模型名称。'
}

export async function requestCompletion(
  request: ModelRequest,
  onText: (text: string) => void
) {
  const { baseURL, model, key, messages, sessionId } = request
  const go = providerFor(baseURL) === 'OpenCode Go'
  const response = await fetch(chatEndpoint(baseURL), {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(go && sessionId ? { 'User-Agent': 'DeskBandit', 'x-opencode-session': sessionId } : {}),
      ...(key ? { Authorization: 'Bearer ' + key } : {})
    },
    body: JSON.stringify({ model, messages, stream: true, ...reasoningOptions(request) })
  })
  if (!response.ok || !response.body) {
    const hint = failureHint(response.status, request)
    throw new ModelError(`请求失败（${response.status}）。${hint}`)
  }

  const decoder = new TextDecoder()
  let pending = ''
  let complete = false
  let length = 0
  function emit(value: unknown) {
    if (typeof value !== 'string' || !value) return
    length += value.length
    if (length > 32768) throw new ModelError('回复太长了，请缩小问题范围。')
    onText(value)
  }
  function line(value: string) {
    if (!value.startsWith('data:')) return
    const data = value.slice(5).trim()
    if (!data) return
    if (data === '[DONE]') { complete = true; return }
    const event = JSON.parse(data)
    if (event.error) throw new ModelError('模型服务中断了回复。')
    const choice = event.choices?.[0]
    emit(choice?.delta?.content)
    if (choice?.finish_reason === 'stop') complete = true
    else if (choice?.finish_reason) throw new ModelError('模型未能完成回复，请换个说法或缩短问题。')
  }

  // Some compatible servers ignore stream=true and send a single JSON document.
  const json = response.headers.get('content-type')?.includes('application/json')
  for await (const chunk of response.body) {
    pending += decoder.decode(chunk, { stream: true })
    if (pending.length > 1024 * 1024) throw new ModelError('服务返回的数据过大。')
    if (json) continue
    const lines = pending.split('\n')
    pending = lines.pop()!
    for (const value of lines) {
      line(value)
      if (complete) break
    }
    if (complete) break
  }
  if (json) {
    const choice = JSON.parse(pending + decoder.decode()).choices?.[0]
    emit(choice?.message?.content)
    complete = !choice?.finish_reason || choice.finish_reason === 'stop'
  } else if (!complete) line(pending + decoder.decode())
  if (!complete || !length) throw new ModelError('没有收到完整的文字回复，请检查模型或重试。')
}
