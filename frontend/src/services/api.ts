import axios from 'axios'
import type { RadarSnapshot, KlineResponse } from '../types/market'

export async function fetchSnapshot(): Promise<RadarSnapshot> {
  const { data } = await axios.get<RadarSnapshot>('/api/radar/snapshot')
  return data
}

export async function fetchStockLens(thscode: string): Promise<unknown> {
  const { data } = await axios.get(`/api/radar/stock/${thscode}`)
  return data
}

export async function fetchStockKline(thscode: string): Promise<KlineResponse> {
  const { data } = await axios.get<KlineResponse>(`/api/radar/stock-kline/${thscode}`)
  return data
}
