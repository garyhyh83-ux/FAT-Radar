import { useRadarStore } from '../../store/useRadarStore'

export default function HotTopics() {
  const topics = useRadarStore((s) => s.snapshot?.hot_topics) ?? []
  if (topics.length === 0) return <div className="text-gray text-sm p-2">暂无热点</div>

  return (
    <div className="space-y-2">
      {topics.map((it) => (
        <a key={it.id} href={it.url} target="_blank" rel="noreferrer"
          className="flex items-center gap-3 rounded-lg border border-panel p-2 hover:bg-panel/70 transition-colors">
          {it.cover && (
            <img src={it.cover} alt="" className="w-24 h-14 object-cover rounded shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 mb-0.5">
              {it.pin_label && (
                <span className="px-1.5 py-0.5 rounded bg-amber/20 text-amber text-[10px] leading-none">{it.pin_label}</span>
              )}
              {it.important_flag ? (
                <span className="px-1.5 py-0.5 rounded bg-red/20 text-red text-[10px] leading-none">重要</span>
              ) : null}
            </div>
            <div className="text-sm leading-snug">{it.title}</div>
          </div>
        </a>
      ))}
    </div>
  )
}
