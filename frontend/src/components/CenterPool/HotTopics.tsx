import { useRadarStore } from '../../store/useRadarStore'

function fmtTime(s: string | null): string {
  if (!s) return ''
  // "2026-11-20 10:05:03" -> "11-20 10:05"
  const m = s.match(/^\d{4}-(\d{2}-\d{2}) (\d{2}:\d{2})/)
  return m ? `${m[1]} ${m[2]}` : s
}

export default function HotTopics() {
  const topics = useRadarStore((s) => s.snapshot?.hot_topics) ?? []
  if (topics.length === 0) return <div className="text-gray text-sm p-2">暂无热点</div>

  return (
    <div>
      {topics.map((it) => (
        <a key={it.id} href={it.url} target="_blank" rel="noreferrer"
          className="block border-t border-panel py-2 hover:opacity-80">
          <div className="flex items-center gap-1.5 mb-0.5">
            {it.pin_label && (
              <span className="px-1.5 py-0.5 rounded bg-amber/20 text-amber text-[10px] leading-none">{it.pin_label}</span>
            )}
            {it.important_flag ? (
              <span className="px-1.5 py-0.5 rounded bg-red/20 text-red text-[10px] leading-none">重要</span>
            ) : null}
          </div>
          <div className="text-xs leading-snug">{it.title}</div>
          <div className="text-[10px] text-gray tabular mt-0.5">{fmtTime(it.source_created_at)}</div>
        </a>
      ))}
    </div>
  )
}
