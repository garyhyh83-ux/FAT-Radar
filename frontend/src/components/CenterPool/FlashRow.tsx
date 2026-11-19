import { useEffect, type ReactNode } from 'react'
import { useRadarStore } from '../../store/useRadarStore'

const flashClass: Record<string, string> = {
  amber: 'animate-flash-amber animate-slide-in',
  orange: 'animate-flash-orange',
  reseal: 'bg-green/20',
  red: 'animate-pulse-red',
}

export default function FlashRow({ code, name, className = '', children }: {
  code: string; name?: string; className?: string;
  children: ReactNode;
}) {
  const flash = useRadarStore((s) => s.flashMap[code])
  const clearFlash = useRadarStore((s) => s.clearFlash)
  const setLensTarget = useRadarStore((s) => s.setLensTarget)

  useEffect(() => {
    if (flash) {
      const t = setTimeout(() => clearFlash(code), 2000)
      return () => clearTimeout(t)
    }
  }, [flash, code, clearFlash])

  const cls = [className, flash ? flashClass[flash] : ''].filter(Boolean).join(' ')
  return (
    <tr
      onClick={() => setLensTarget(code, name ?? null)}
      className={`${cls} cursor-pointer hover:bg-white/5`}
    >
      {children}
    </tr>
  )
}
