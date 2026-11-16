import { create } from 'zustand'
import type { RadarSnapshot, FlashEvent } from '../types/market'

interface RadarState {
  snapshot: RadarSnapshot | null
  flashMap: Record<string, string>
  setSnapshot: (s: RadarSnapshot) => void
  applyEvents: (events: FlashEvent[]) => void
  clearFlash: (code: string) => void
}

const eventToFlash: Record<string, string> = {
  NEW_LIMIT_UP: 'amber',
  SEAL_DROP_50PCT: 'orange',
  RE_SEAL: 'reseal',
  RANK_CHANGE: 'red',
}

export const useRadarStore = create<RadarState>((set) => ({
  snapshot: null,
  flashMap: {},
  setSnapshot: (s) => set({ snapshot: s }),
  applyEvents: (events) =>
    set((st) => {
      const flashMap = { ...st.flashMap }
      for (const e of events) flashMap[e.code] = eventToFlash[e.event] ?? 'red'
      return { flashMap }
    }),
  clearFlash: (code) =>
    set((st) => {
      const flashMap = { ...st.flashMap }
      delete flashMap[code]
      return { flashMap }
    }),
}))
