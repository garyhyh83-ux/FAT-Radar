import { useRadarStore } from '../store/useRadarStore'

export default function RetreatBanner() {
  const seal = useRadarStore((s) => s.snapshot?.stats?.seal_rate)
  const open = useRadarStore((s) => s.snapshot?.stats?.open_stock_count)

  if (seal == null || seal >= 0.55) return null

  return (
    <div className="fixed top-14 right-4 z-50 bg-amber/20 border border-amber text-amber px-4 py-2 rounded animate-breath">
      ⚠ 分歧/退潮预警：封板率 {(seal * 100).toFixed(1)}%，炸板 {open} 家
    </div>
  )
}
