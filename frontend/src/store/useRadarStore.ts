import { create } from 'zustand'
import type { RadarSnapshot, FlashEvent, Stats } from '../types/market'

interface RadarState {
  snapshot: RadarSnapshot | null
  flashMap: Record<string, string>
  selectedSector: string | null
  selectedThemeCodes: string[] | null
  lensTarget: string | null
  lensTargetName: string | null
  lensHolding: Record<string, any> | null
  lastAlert: { text: string; ts: number } | null
  recentNewLimitUps: { sector: string; ts: number }[]
  networkStatus: 'online' | 'offline' | 'poor'
  setSnapshot: (s: RadarSnapshot) => void
  applyEvents: (events: FlashEvent[]) => void
  applyStats: (stats: Stats) => void
  clearFlash: (code: string) => void
  setSelectedSector: (s: string | null) => void
  setSelectedThemeCodes: (codes: string[] | null) => void
  setLensTarget: (c: string | null, name?: string | null) => void
  setLensHolding: (h: Record<string, any> | null) => void
  setLastAlert: (a: { text: string; ts: number } | null) => void
  noteNewLimitUps: (reasons: string[] | null) => void
  setNetworkStatus: (s: 'online' | 'offline' | 'poor') => void
}

const eventToFlash: Record<string, string> = {
  NEW_LIMIT_UP: 'amber',
  SEAL_DROP_50PCT: 'orange',
  RE_SEAL: 'reseal',
  RANK_CHANGE: 'red',
}

const reasonSplitRe = /[+＋/、,，;；|&]+/

function splitReasons(reasons: string[] | null): string[] {
  const out: string[] = []
  for (const r of reasons ?? []) {
    if (!r) continue
    for (const kw of r.split(reasonSplitRe)) {
      const k = kw.trim()
      if (k) out.push(k)
    }
  }
  return out
}

export const useRadarStore = create<RadarState>((set, get) => ({
  snapshot: null,
  flashMap: {},
  selectedSector: null,
  selectedThemeCodes: null,
  lensTarget: null,
  lensTargetName: null,
  lensHolding: null,
  lastAlert: null,
  recentNewLimitUps: [],
  networkStatus: 'online',
  setSnapshot: (s) => set({ snapshot: s }),
  applyEvents: (events) => {
    set((st) => {
      const flashMap = { ...st.flashMap }
      for (const e of events) flashMap[e.code] = eventToFlash[e.event] ?? 'red'
      return { flashMap }
    })
    const reasons = events
      .filter((e) => e.event === 'NEW_LIMIT_UP' && e.reason)
      .map((e) => e.reason as string)
    if (reasons.length > 0) get().noteNewLimitUps(reasons)
  },
  applyStats: (stats) =>
    set((s) => ({ snapshot: s.snapshot ? { ...s.snapshot, stats } : s.snapshot })),
  clearFlash: (code) =>
    set((st) => {
      const flashMap = { ...st.flashMap }
      delete flashMap[code]
      return { flashMap }
    }),
  setSelectedSector: (sector) => set({ selectedSector: sector }),
  setSelectedThemeCodes: (codes) => set({ selectedThemeCodes: codes }),
  setLensTarget: (code, name) => set({ lensTarget: code, lensTargetName: name ?? null }),
  setLensHolding: (h) => set({ lensHolding: h }),
  setLastAlert: (a) => set({ lastAlert: a }),
  setNetworkStatus: (s) => set({ networkStatus: s }),
  noteNewLimitUps: (reasons) =>
    set((st) => {
      const now = Date.now()
      const cutoff = now - 180000
      const next = st.recentNewLimitUps.filter((r) => r.ts >= cutoff)
      for (const k of splitReasons(reasons)) next.push({ sector: k, ts: now })
      return { recentNewLimitUps: next }
    }),
}))
