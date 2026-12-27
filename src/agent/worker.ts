import { ModelError, requestCompletion } from './completion.mts'

const port = process.parentPort
port.once('message', async ({ data }) => {
  try {
    await requestCompletion(data, delta => port.postMessage({ delta }))
    port.postMessage({ done: true })
  } catch (error) {
    const reason = error instanceof ModelError ? error.message
      : error instanceof SyntaxError ? '返回格式无法识别，请检查服务是否支持 Chat Completions。'
      : '没能连上模型，请检查服务地址和网络。'
    port.postMessage({ error: reason })
  }
})
