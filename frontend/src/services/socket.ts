import type { FlashEvent, WsFrame } from '../types/market'

export function connectRadarSocket(onEvent: (events: FlashEvent[]) => void): () => void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  let ws: WebSocket | null = null
  let closed = false
  let retry = 0

  function open() {
    ws = new WebSocket(`${proto}://${location.host}/ws/radar`)
    ws.onmessage = (m) => {
      const frame = JSON.parse(m.data) as WsFrame
      if (frame.type === 'FLASH_EVENT') onEvent(frame.events)
    }
    ws.onclose = () => {
      if (closed) return
      retry++
      setTimeout(open, Math.min(30000, 1000 * 2 ** retry))
    }
  }
  open()
  return () => { closed = true; ws?.close() }
}
