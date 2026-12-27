import { utilityProcess } from 'electron'
import workerPath from '../../agent/worker.ts?modulePath'
import { ModelError, type ModelRequest } from '../../agent/completion.mts'

export function generate(request: ModelRequest, emit: (delta: string) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const child = utilityProcess.fork(workerPath, [], { serviceName: 'DeskBandit 对话' })
    let ended = false
    const timeout = setTimeout(() => finish('模型响应超时，请重试。'), 120000)
    const cancel = () => finish('已停止。')
    function finish(error?: string) {
      if (ended) return
      ended = true
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      child.kill()
      if (error) reject(new ModelError(error))
      else resolve()
    }
    signal.addEventListener('abort', cancel)
    child.on('exit', () => finish('模型连接意外退出，请重试。'))
    child.on('error', () => finish('无法启动模型连接，请重试。'))
    child.on('message', message => {
      if (ended) return
      if (typeof message?.delta === 'string') emit(message.delta)
      else if (message?.done === true) finish()
      else finish(message?.error || '模型返回异常。')
    })
    child.once('spawn', () => {
      if (ended) child.kill()
      else child.postMessage(request)
    })
  })
}
