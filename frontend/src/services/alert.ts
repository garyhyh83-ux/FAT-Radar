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

export function alertText(e: FlashEvent, name?: string): string {
  const label = e.name || name || e.code
  switch (e.event) {
    case 'NEW_LIMIT_UP':
      return `新涨停 ${label}${e.reason ? ` · ${e.reason}` : ''}`
    case 'SEAL_DROP_50PCT':
      return `封单骤降 ${label}`
    case 'RE_SEAL':
      return `回封 ${label}`
    case 'RANK_CHANGE':
      return `人气飙升 ${label} ↑${e.rank_change}名`
    default:
      return `${label} ${e.event}`
  }
}

export function alertOnEvents(events: FlashEvent[], nameOf?: (code: string) => string | undefined): string[] {
  const texts: string[] = []
  for (const e of events) {
    if (!important.has(e.event)) continue
    const text = alertText(e, nameOf?.(e.code))
    beep()
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('THS 雷达提醒', { body: text })
    }
    texts.push(text)
  }
  return texts
}
