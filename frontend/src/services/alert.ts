import type { FlashEvent } from '../types/market'

let audioCtx: AudioContext | null = null

function beep() {
  audioCtx ??= new AudioContext()
  const o = audioCtx.createOscillator()
  const g = audioCtx.createGain()
  o.connect(g); g.connect(audioCtx.destination)
  o.frequency.value = 880; g.gain.value = 0.08
  o.start(); o.stop(audioCtx.currentTime + 0.15)
}

export function initAlerts() {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
}

const important = new Set(['NEW_LIMIT_UP', 'RE_SEAL', 'SEAL_DROP_50PCT', 'RANK_CHANGE'])

export function alertOnEvents(events: FlashEvent[]) {
  for (const e of events) {
    if (!important.has(e.event)) continue
    beep()
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('THS 雷达提醒', { body: `${e.code} ${e.event}${e.rank_change ? ` ↑${e.rank_change}名` : ''}` })
    }
  }
}
