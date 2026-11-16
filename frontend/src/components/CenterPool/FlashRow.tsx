import { useEffect, type ReactNode } from 'react'
import { useRadarStore } from '../../store/useRadarStore'

const flashClass: Record<string, string> = {
  amber: 'animate-flash-amber animate-slide-in',
  orange: 'animate-flash-orange',
  reseal: 'bg-green/20',
  red: 'animate-pulse-red',
}

export default function FlashRow({ code, className = '', children }: { code: string; className?: string; children: ReactNode }) {
  const flash = useRadarStore((s) => s.flashMap[code])
  const clearFlash = useRadarStore((s) => s.clearFlash)

  useEffect(() => {
    if (flash) {
      const t = setTimeout(() => clearFlash(code), 2000)
      return () => clearTimeout(t)
    }
  }, [flash, code, clearFlash])

  const cls = [className, flash ? flashClass[flash] : ''].filter(Boolean).join(' ')
  return <tr className={cls}>{children}</tr>
}
