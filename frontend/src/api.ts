const BASE = ''

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    credentials: 'include',
    headers: init?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...init,
  })
  if (res.status === 401) {
    window.location.hash = '#/login'
    throw new Error('unauthorized')
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}

export const api = {
  get: <T>(p: string) => request<T>(p),
  post: <T>(p: string, body?: unknown) =>
    request<T>(p, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(p: string, body: unknown) =>
    request<T>(p, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(p: string, body: unknown) =>
    request<T>(p, { method: 'PUT', body: JSON.stringify(body) }),
  del: <T>(p: string) => request<T>(p, { method: 'DELETE' }),
  upload: <T>(p: string, form: FormData) => request<T>(p, { method: 'POST', body: form }),
}

export interface StreamHandlers {
  onDelta: (text: string) => void
  onDone: () => void
  onError: (msg: string) => void
}

/** 空闲超时：后端每 15s 发一次心跳，连续 3 个周期收不到任何字节视为链路已死。 */
const IDLE_TIMEOUT_MS = 45_000

/** SSE 流式请求：带空闲超时（防桥接挂起时按钮永久灰），onDone/onError 恰好回调一次。 */
async function streamSSE(path: string, body: unknown, h: StreamHandlers): Promise<void> {
  const ctrl = new AbortController()
  let timedOut = false
  let timer = window.setTimeout(onIdle, IDLE_TIMEOUT_MS)
  function onIdle() {
    timedOut = true
    ctrl.abort()
  }
  function bump() {
    clearTimeout(timer)
    timer = window.setTimeout(onIdle, IDLE_TIMEOUT_MS)
  }
  let settled = false
  let streamEnded = false
  const done = () => {
    if (!settled) { settled = true; h.onDone() }
  }
  const fail = (msg: string) => {
    if (!settled) { settled = true; h.onError(msg) }
  }
  try {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    if (res.status === 401) {
      window.location.hash = '#/login'
      fail('登录已过期')
      return
    }
    if (!res.ok || !res.body) {
      fail(`服务返回 ${res.status}`)
      return
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done: eof, value } = await reader.read()
      if (eof) break
      bump()
      buf += decoder.decode(value, { stream: true })
      let idx
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx)
        buf = buf.slice(idx + 2)
        // 心跳注释行（": ping"）没有 data 前缀，走 continue，只起重置计时器的作用
        if (!chunk.startsWith('data: ')) continue
        try {
          const data = JSON.parse(chunk.slice(6))
          if (data.delta) h.onDelta(data.delta)
          if (data.error) { streamEnded = true; fail(String(data.error)); return }
          if (data.done) { streamEnded = true; done(); return }
        } catch {
          /* 忽略半包 */
        }
      }
    }
    // 对端关闭了流但始终没发 done/error：按中断处理（已生成部分后端会保存）
    fail('连接中断')
  } catch (e) {
    fail(timedOut ? '等待超时，AI 链路可能暂时不通' : `网络错误：${e instanceof Error ? e.message : String(e)}`)
  } finally {
    clearTimeout(timer)
    if (!streamEnded) ctrl.abort() // 仅异常中断时取消；正常收尾避免 Chromium 报 net::ERR_ABORTED
  }
}

/** 讲述并流式接收 AI 回应。 */
export const narrateStream = (materialId: number, content: string, h: StreamHandlers) =>
  streamSSE(`/api/materials/${materialId}/narrate`, { content, note_only: false }, h)

/** 对最近一次讲述重新生成回应（超时/出错后的重试，不会重复入库讲述）。 */
export const respondStream = (materialId: number, h: StreamHandlers) =>
  streamSSE(`/api/materials/${materialId}/respond`, {}, h)
