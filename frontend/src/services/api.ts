import axios from 'axios'
import type { RadarSnapshot } from '../types/market'

export async function fetchSnapshot(): Promise<RadarSnapshot> {
  const { data } = await axios.get<RadarSnapshot>('/api/radar/snapshot')
  return data
}

export async function fetchStockLens(thscode: string): Promise<unknown> {
  const { data } = await axios.get(`/api/radar/stock/${thscode}`)
  return data
}
