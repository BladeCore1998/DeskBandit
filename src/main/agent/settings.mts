import type { Connection, SettingsInput } from '../../shared/chat.mts'
import { connectionBase, effortOptions, modelId } from '../../shared/providers.mts'
import { InputError } from './input-error.mts'

export function updateConnection(input: SettingsInput, saved?: Connection): Connection {
  if (typeof input?.baseURL !== 'string' || input.baseURL.length > 2048 ||
      typeof input.model !== 'string' || !input.model.trim() || input.model.length > 160 ||
      typeof input.sharePet !== 'boolean') throw new InputError('请填写服务地址和模型名称。')

  const baseURL = connectionBase(input.baseURL)
  if (!baseURL) {
    throw new InputError('请使用 HTTPS 地址或本机 HTTP 地址，移除账号、参数和片段。')
  }
  const model = modelId(baseURL, input.model)
  if (!model) throw new InputError('请填写模型 ID。')
  const { reasoningEffort } = input
  if (reasoningEffort !== undefined && reasoningEffort !== 'none' &&
      !effortOptions(baseURL, model).includes(reasoningEffort)) {
    throw new InputError('请重新选择推理强度。')
  }
  const key = input.key === undefined && saved?.baseURL === baseURL ? saved.key : (input.key ?? '')
  if (typeof key !== 'string' || key.length > 4096 || /[^\x21-\x7e]/.test(key.trim())) {
    throw new InputError('密钥格式不正确。')
  }
  return { baseURL, model, sharePet: input.sharePet, key: key.trim(), ...(reasoningEffort && { reasoningEffort }) }
}
