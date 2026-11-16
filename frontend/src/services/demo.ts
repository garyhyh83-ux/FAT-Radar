import { useRadarStore } from '../store/useRadarStore'
import { alertOnEvents } from './alert'
import type { FlashEvent } from '../types/market'

// 演示：注入一组假事件，预览新涨停滑入/封单骤降/回封/题材脉冲/情绪流光/声音通知
export function demoAnimate() {
  const s = useRadarStore.getState()
  const snapshot = s.snapshot
  const signals = snapshot?.first_board_signals ?? []
  const pool = snapshot?.limit_up_pool ?? []
  const sectorName = snapshot?.main_sectors?.[0]?.name ?? null

  // 取真实存在的 code，保证切到「首板」Tab 能看到行级闪光/滑入
  const codes = [...signals.map((x) => x.thscode), ...pool.map((x) => x.thscode)]
  if (codes.length === 0) return
  const c1 = codes[0]
  const c2 = codes[1] ?? codes[0]
  const c3 = codes[2] ?? codes[0]

  const events: FlashEvent[] = [
    { code: c1, event: 'NEW_LIMIT_UP', seal_money: 1e8, reason: sectorName },
    { code: c2, event: 'NEW_LIMIT_UP', seal_money: 8e7, reason: sectorName },
    { code: c3, event: 'SEAL_DROP_50PCT', seal_money: 4e7 },
    { code: c1, event: 'RE_SEAL' },
    { code: c2, event: 'RANK_CHANGE', rank_change: 7 },
  ]

  s.applyEvents(events)
  alertOnEvents(events)

  // 情绪加速流光：临时把封板率抬到 80%，3 秒后恢复
  if (snapshot?.stats) {
    const orig = snapshot.stats
    s.applyStats({ ...orig, seal_rate: 0.8 })
    setTimeout(() => s.applyStats(orig), 3000)
  }
}
