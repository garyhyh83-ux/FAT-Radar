export function formatAmount(v: number): string {
  if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿'
  if (v >= 1e4) return (v / 1e4).toFixed(1) + '万'
  return v.toFixed(0)
}

export function pctColor(pct: number): string {
  if (pct > 0) return 'text-red'
  if (pct < 0) return 'text-green'
  return 'text-gray'
}

export function formatPct(pct: number): string {
  return (pct * 100).toFixed(1) + '%'
}

export function reasonMatches(reason: string | null | undefined, sector: string): boolean {
  if (!reason) return false
  return reason.split(/[+＋/、,，;；|&]+/).some((k) => k.trim() === sector)
}

export function hasConcept(concepts: string[] | null | undefined, sector: string): boolean {
  return (concepts ?? []).includes(sector)
}

export function formatYi(v: number): string {
  if (Math.abs(v) >= 1e12) return (v / 1e12).toFixed(2) + '万亿'
  return (v / 1e8).toFixed(0) + '亿'
}
