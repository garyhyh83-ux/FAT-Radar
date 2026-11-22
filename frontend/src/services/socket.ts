import type { FlashEvent, Stats, WsFrame } from '../types/market'

export function connectRadarSocket(
  onEvent: (events: FlashEvent[]) => void,
  onStats?: (stats: Stats) => void,
  onStatus?: (s: 'online' | 'offline' | 'poor') => void,
): () => void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  let ws: WebSocket | null = null
  let closed = false
  let retry = 0

  function open() {
    if (closed) return
    ws = new WebSocket(`${proto}://${location.host}/ws/radar`)
    ws.onopen = () => { retry = 0; onStatus?.('online') }
    ws.onmessage = (m) => {
      try {
        const frame = JSON.parse(m.data) as WsFrame
        if (frame.type === 'FLASH_EVENT' && Array.isArray(frame.events)) onEvent(frame.events)
        else if (frame.type === 'STATS_UPDATE' && frame.stats) onStats?.(frame.stats)
      } catch {
        /* 忽略非法帧 */
      }
    }
    ws.onclose = () => {
      if (closed) return
      retry++
      onStatus?.(retry > 1 ? 'poor' : 'offline')
      setTimeout(open, Math.min(30000, 1000 * 2 ** retry))
    }
  }
  open()
  return () => { closed = true; ws?.close() }
}
