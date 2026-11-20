import { useRadarStore } from '../../store/useRadarStore'

function fmtTime(ms: number | null | undefined): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export default function NewsFlash() {
  const flash = useRadarStore((s) => s.snapshot?.news_flash) ?? []
  const items = flash.slice(0, 10)

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">财经快讯</h2>
      {items.length === 0 ? (
        <div className="text-gray text-xs">暂无快讯</div>
      ) : (
        <div className="overflow-y-auto max-h-[320px]">
          {items.map((f) => (
            <a key={f.id} href={f.url} target="_blank" rel="noreferrer"
              className="block border-t border-panel py-1.5 hover:opacity-80">
              <div className="text-xs leading-snug">{f.title}</div>
              <div className="text-[10px] text-gray tabular mt-0.5">{fmtTime(f.create_time_ms)}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
