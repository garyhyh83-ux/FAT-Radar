import { useEffect, useState } from 'react'
import { useRadarStore } from '../store/useRadarStore'

export default function AlertToast() {
  const alert = useRadarStore((s) => s.lastAlert)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!alert) return
    setVisible(true)
    const t = setTimeout(() => setVisible(false), 5000)
    return () => clearTimeout(t)
  }, [alert])

  if (!alert || !visible) return null

  return (
    <div className="fixed top-1/2 left-1/2 z-50 flex items-center gap-2.5 px-4 py-3 rounded-lg bg-panel border border-red/60 shadow-[0_0_24px_rgba(255,59,92,0.6)] animate-pop-in max-w-sm">
      <span className="w-2 h-2 rounded-full bg-red animate-breath shrink-0" />
      <span className="text-xs text-[#E5E7EB] truncate">{alert.text}</span>
      <button onClick={() => setVisible(false)}
        className="text-gray hover:text-red text-sm leading-none font-bold shrink-0">×</button>
    </div>
  )
}
