import { useEffect, useState } from 'react'
import axios from 'axios'
import type { DailyReview } from '../../types/market'
import MarkdownContent from './MarkdownContent'

export default function ReviewReport({ type }: { type: 'premarket' | 'afterhours' }) {
  const isPremarket = type === 'premarket'
  const getUrl = isPremarket ? '/api/radar/premarket-review' : '/api/radar/daily-review'
  const regenUrl = isPremarket ? '/api/radar/premarket-review/regenerate' : '/api/radar/daily-review/regenerate'
  const title = isPremarket ? '盘前简报（AI）' : '今日复盘（AI）'

  const [review, setReview] = useState<DailyReview | null>(null)
  const [regenerating, setRegenerating] = useState(false)

  const load = () => {
    axios.get<DailyReview>(getUrl)
      .then(({ data }) => setReview(data && data.content ? data : null))
      .catch(() => setReview(null))
  }

  useEffect(() => { load() }, [type])

  const regenerate = async () => {
    setRegenerating(true)
    try {
      const { data } = await axios.post(regenUrl)
      setReview(data && data.content ? data : null)
    } catch {
      /* 忽略 */
    } finally {
      setRegenerating(false)
    }
  }

  return (
    <div className="rounded-lg border border-[#4A6488] bg-panel p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="w-[3px] h-[14px] bg-amber rounded-sm" />
          <span className="text-sm font-bold text-amber">{title}</span>
        </div>
        <button onClick={regenerate} disabled={regenerating}
          className="px-2 py-0.5 rounded border border-amber text-amber text-[10px] hover:bg-amber/10 disabled:opacity-50 transition-colors">
          {regenerating ? '生成中…' : '重新生成'}
        </button>
      </div>

      {regenerating ? (
        <div className="text-gray text-xs py-3 text-center">正在生成…（约 10~30 秒）</div>
      ) : review && review.content ? (
        <MarkdownContent content={review.content} />
      ) : (
        <div className="text-gray text-xs py-2">{isPremarket ? '暂无盘前简报（盘前 8:30 自动生成）' : '暂无复盘报告（盘后 15:15 自动生成）'}</div>
      )}

      {review?.content && (
        <div className="text-[10px] text-gray mt-2 border-t border-panel pt-1.5">
          AI 生成 · 非投资建议{review.generated_at ? ` · ${review.generated_at.slice(11, 16)}` : ''}
        </div>
      )}
    </div>
  )
}
