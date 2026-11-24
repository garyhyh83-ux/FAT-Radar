import type { FlashEvent } from '../types/market'

export function initAlerts() {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
}

const important = new Set(['NEW_LIMIT_UP', 'RE_SEAL', 'SEAL_DROP_50PCT'])

export function alertText(e: FlashEvent, name?: string): string {
  const label = e.name || name || e.code
  switch (e.event) {
    case 'NEW_LIMIT_UP':
      return `新涨停 ${label}${e.reason ? ` · ${e.reason}` : ''}`
    case 'SEAL_DROP_50PCT':
      return `封单骤降 ${label}`
    case 'RE_SEAL':
      return `回封 ${label}`
    default:
      return `${label} ${e.event}`
  }
}

export function alertOnEvents(events: FlashEvent[], nameOf?: (code: string) => string | undefined): string[] {
  const texts: string[] = []
  for (const e of events) {
    if (!important.has(e.event)) continue
    const text = alertText(e, nameOf?.(e.code))
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('THS 雷达提醒', { body: text })
    }
    texts.push(text)
  }
  return texts
}
