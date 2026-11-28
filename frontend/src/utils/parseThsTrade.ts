export interface ThsTradeRecord {
  time: string
  code: string
  name: string
  operation: 'buy' | 'sell'
  quantity: number
  price: number
  amount: number
  contractNo: string
  orderTime: string
  tradeNo: string
}

export interface HoldingPosition {
  code: string
  name: string
  quantity: number
  avgCost: number
  totalCost: number
  buyTime: string
}

/** 6 位代码 → 带交易所后缀的 thscode。 */
export function toThscode(code: string): string {
  if (code.includes('.')) return code
  if (code.startsWith('6') || code.startsWith('9')) return code + '.SH'
  if (code.startsWith('4') || code.startsWith('8')) return code + '.BJ'
  return code + '.SZ'
}

/**
 * 解析同花顺交割单（tab 分隔）：
 * 成交时间	证券代码	证券名称	操作	成交数量	成交均价	成交金额	合同编号	委托时间	成交编号
 */
export function parseThsTradeList(text: string): ThsTradeRecord[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const records: ThsTradeRecord[] = []
  for (const line of lines) {
    // 支持空格或 Tab 分隔（同花顺交割单两种导出格式）
    const cols = line.split(/\s+/).filter(Boolean)
    if (cols.length < 7) continue
    if (cols[0] === '成交时间' || cols[1] === '证券代码') continue
    const code = cols[1]
    const name = cols[2]
    const opText = cols[3]
    const quantity = parseInt(cols[4], 10)
    const price = parseFloat(cols[5])
    const amount = parseFloat(cols[6])
    if (!code || !name || isNaN(quantity) || isNaN(price)) continue
    let operation: 'buy' | 'sell' | null = null
    if (opText.includes('买入')) operation = 'buy'
    else if (opText.includes('卖出')) operation = 'sell'
    if (!operation) continue
    records.push({
      time: cols[0], code, name, operation, quantity, price, amount,
      contractNo: cols[7] || '', orderTime: cols[8] || '', tradeNo: cols[9] || '',
    })
  }
  return records
}

/** 汇总成净持仓（买入 - 卖出，仅保留净多头）。成本取买入加权均价。 */
export function netPositions(records: ThsTradeRecord[]): HoldingPosition[] {
  const map = new Map<string, HoldingPosition & { buyQty: number; buyAmount: number }>()
  for (const r of records) {
    const p = map.get(r.code) || {
      code: r.code, name: r.name, quantity: 0, avgCost: 0, totalCost: 0, buyTime: '', buyQty: 0, buyAmount: 0,
    }
    if (r.operation === 'buy') {
      p.quantity += r.quantity
      p.buyQty += r.quantity
      p.buyAmount += r.amount
      if (!p.buyTime) p.buyTime = r.time
    } else {
      p.quantity -= r.quantity
    }
    map.set(r.code, p)
  }
  return [...map.values()]
    .filter((p) => p.quantity > 0)
    .map((p) => ({
      code: p.code,
      name: p.name,
      quantity: p.quantity,
      avgCost: p.buyQty > 0 ? +(p.buyAmount / p.buyQty).toFixed(3) : 0,
      totalCost: +p.buyAmount.toFixed(2),
      buyTime: p.buyTime,
    }))
}
