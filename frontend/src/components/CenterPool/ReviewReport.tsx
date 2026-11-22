import { useEffect, useState } from 'react'
import axios from 'axios'
import type { DailyReview } from '../../types/market'

const RED = '#FF3B5C'
const AMBER = '#FFB800'
const TEXT = '#E5E7EB'

function renderContent(content: string) {
  return content.split('\n').map((line, i) => {
    const trimmed = line.trim()
    if (trimmed === '') return <div key={i} className="h-1" />
    let color = TEXT
    if (trimmed.startsWith('## 情绪判断') || trimmed.startsWith('## 昨日复盘')) color = RED
    else if (trimmed.startsWith('## 主线题材') || trimmed.startsWith('## 今日预案') || trimmed.startsWith('## 隔夜消息面')) color = AMBER
    else if (trimmed.startsWith('## 风险提示')) color = AMBER
    else if (trimmed.startsWith('## 明日关注')) color = TEXT
    if (trimmed.startsWith('## ')) {
      return <div key={i} className="font-bold mt-2" style={{ color }}>{trimmed}</div>
    }
    return <div key={i} className="text-gray leading-relaxed text-xs">{line}</div>
  })
}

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
        <div className="text-sm">{renderContent(review.content)}</div>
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
