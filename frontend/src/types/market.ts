export interface LimitUpPoolItem {
  thscode: string; ticker: string; name: string;
  is_st: boolean; is_new: boolean; last_price: number;
  price_change_ratio_pct: number; limit_up_time: string;
  limit_up_reason: string | null; continue_day_text: string;
  continue_day_cnt: number; seal_money: number; max_seal_money: number;
  open_times: number | null;
  turnover?: number;
  turnover_ratio_pct?: number;
  resealed?: boolean;
  concepts?: string[];
}

export interface BreakPoolItem {
  thscode: string; ticker: string; name: string; last_price: number;
  price_change_ratio_pct: number; open_times: number;
  first_seal_time: string | null; last_seal_time: string | null;
  turnover_ratio_pct: number; turnover: number;
  limit_up_reason?: string | null;
  concepts?: string[];
}

export interface AuctionItem {
  thscode: string; ticker: string; name: string;
  auction_pct: number; auction_yesterday_ratio_pct: number;
  auction_amount: number; auction_turnover_pct: number;
  auction_unmatched: number;
  auction_volume_ratio: number; float_market_cap: number;
  board_label?: string;
}

export interface AuctionSealCompareItem {
  thscode: string; name: string;
  continue_day_cnt: number; limit_up_reason: string | null;
  auction_pct: number; auction_amount: number;
  today_seal: number | null; yesterday_seal: number | null; diff: number | null;
  add_amount: number | null;
}

export interface FirstBoardOneLineItem {
  thscode: string; name: string; reason: string | null;
  seal_money: number; limit_up_time: string;
}

export interface AuctionBenchmarkItem {
  thscode: string; ticker: string; name: string;
  auction_pct: number; tags?: string[];
}

export interface Stats {
  seal_rate: number; open_stock_count: number;
  limit_up_stock_count: number; limit_down_stock_count: number;
  promotion_rates: Record<string, number>;
  max_board?: number;
  sentiment?: SentimentInfo;
  temperature?: number;
}

export interface SentimentInfo {
  phase: string; advice: string;
  seal_rate: number; max_board: number; jinjia_rate: number; break_rate: number;
}

export interface YesterdayStats {
  seal_rate: number | null;
  limit_up_stock_count: number | null;
  open_stock_count: number | null;
  limit_down_stock_count: number | null;
}

export interface MainSector { name: string; limit_up_count: number; index_pct: number | null; label?: string; tsi?: number }
export interface NegativeSector { name: string; index_code: string | null; index_pct: number | null; down_count: number }
export interface ThemeRankItem { name: string; lu: number; seal: number; board: number; score: number; codes?: string[]; sub_concept?: string; completeness?: string }
export interface SkyrocketItem { thscode: string; name: string; rank: number; rank_change: number; price_change_ratio_pct?: number | null }
export interface HotRankItem { thscode: string; name: string; rank: number; heat: string | number | null; rank_change: number; price_change_ratio_pct?: number | null }

export interface FirstBoardSignal {
  thscode: string; name: string; reason: string | null;
  limit_up_time: string; seal_money: number; open_times: number | null;
  tags: string[]; score: number; cap_known: boolean;
  resealed?: boolean;
  concepts?: string[];
}

export interface FlashEvent { code: string; event: string; name?: string | null; seal_money?: number; rank_change?: number; reason?: string | null }
export interface WsFrame { type: string; events?: FlashEvent[]; stats?: Stats }

export interface DragonTigerConcept { name: string | null }

export interface DragonTigerStock {
  thscode: string; ticker: string; name: string;
  change: number; net_value: number; net_rate: number; hot_rank: number;
  buy_value: number; sell_value: number; limit_reason: string | null;
  range_days: number; org_net_value: number; org_net_rate: number;
  org_buy_num: number; org_sell_num: number; amount: number;
  hot_money_net_value: number; hot_money_net_rate: number;
  concept_list: DragonTigerConcept[];
}

export interface DragonTigerSeat {
  name: string; buying: number;
  rows: DragonTigerStock[];
}

export interface DragonTigerData {
  trade_date: string | null; count: number; stock_count: number;
  stock_items: DragonTigerStock[]; hot_money_items: DragonTigerSeat[];
}

export interface DragonTigerFlowStock { name: string; net: number }

export interface DragonTigerFlowConcept {
  name: string;
  values: number[]; org_values: number[]; hot_values: number[];
  end: number; org: number; hot: number;
  stocks: DragonTigerFlowStock[];
}

export interface DragonTigerFlowSummary {
  stock_count: number; buy_value: number; sell_value: number;
  net_value: number; org_net_value: number; hot_money_net_value: number;
}

export interface DragonTigerFlowData {
  days: number; trade_dates: string[];
  summary: DragonTigerFlowSummary; concepts: DragonTigerFlowConcept[];
  raw_stocks?: DragonTigerFlowStock[];
  error?: string;
}

export interface NewsFlashItem {
  id: string; title: string; summary: string | null;
  url: string; create_time_ms: number | null;
}

export interface NewsDetail {
  seq: string;
  guid: string | null;
  title: string;
  report_period: string | null;
  summary: { notice_type: string; items: { title: string; content: string }[] } | null;
  monthly_report_interpretation: {
    notice_type: string; has_findings: boolean;
    findings: { title: string; blocks: { sub_title: string; content_html: string }[] }[];
    summary_html: string;
  } | null;
}

export interface HotTopicItem {
  id: string; title: string; url: string;
  pin_label: string; important_flag: number; source_created_at: string | null;
}

export interface BacktestPoint {
  date: string
  seal_rate: number | null
  limit_up_count: number | null
  open_count: number | null
  promo_1to2: number | null
  promo_2to3: number | null
  promo_3to4: number | null
  promo_5plus: number | null
  max_board: number | null
}
export interface BacktestResponse { days: number; series: BacktestPoint[] }

export interface BacktestV2Group {
  sample_count: number
  avg_open_return: number
  avg_close_return: number
  gap_down_ratio: number
  down_ratio: number
}
export interface BacktestV2BySeal {
  label: string
  seal_ge?: number
  seal_lt?: number
  days: number
  mainline: BacktestV2Group
  noise: BacktestV2Group
}
export interface BacktestV2Response {
  days: number
  mainline: BacktestV2Group
  noise: BacktestV2Group
  by_seal?: BacktestV2BySeal[]
}

export interface OneToTwoLaggard {
  thscode: string; name: string; price_change_ratio_pct: number | null;
}

export interface LadderMatrixRow { date: string; counts: number[] }
export interface LadderMatrixData {
  trade_date: string | null;
  limit_up_count: number;
  max_board: number | null;
  board_level_counts: { level: number; count: number }[];
  max_board_trend: { date: string; max_board: number | null }[];
  matrix: { levels: string[]; rows: LadderMatrixRow[] };
  pool_items: { name: string | null; continue_day_cnt: number | null; limit_up_reason: string | null }[];
}

export interface AbnormalMonitorItem {
  thscode: string | null;
  name: string | null;
  start_date_ms: number;
  end_date_ms: number | null;
  monitor_type: number;
  monitor_label: string;
}

export interface AnomalyAnalysisItem {
  stock_name: string;
  analysis_content: string;
  keyword_list: string[];
  thscode: string;
  tag_name: string;
}

export interface KlineBar {
  date_ms: number;
  open_price: number;
  high_price: number;
  low_price: number;
  close_price: number;
  volume: number;
  turnover: number;
}

export interface ConceptRankItem {
  thscode: string;
  name: string;
  price_change_ratio_pct: number | null;
  last_price: number | null;
  turnover?: number;
  limit_up_count?: number;
  board_cnt?: number;
  limit_down?: boolean;
  tsi?: number;
}

export interface SimTradeRecord {
  name: string; code: string; concept: string;
  buy_date: string; buy_time?: string; buy_price: number;
  sell_date: string | null; sell_price: number | null; sell_method: string;
  shares: number; pnl: number | null; pnl_pct: number | null;
}
export interface SimTradeMethod {
  label: string;
  trades: SimTradeRecord[];
  curve: { date: string; value: number; bought: { name: string; code: string } | null; holding: { name: string; code: string } | null }[];
  final_value: number;
  return_pct: number;
  trade_count: number;
}
export interface SimTradeResponse {
  days: number;
  start_capital: number;
  trade_dates: string[];
  methods: Record<string, SimTradeMethod>;
}

export interface PaperTradeHolding {
  code: string; name: string; concept: string;
  buy_date: string; buy_time?: string; price: number; shares: number;
  reason?: string;
}
export interface PaperTradeState {
  start_capital: number;
  capital: number;
  holding: PaperTradeHolding | null;
  trades: SimTradeRecord[];
  curve: { date: string; value: number }[];
  last_date: string | null;
}

export interface DailyReview {
  content?: string;
  generated_at?: string;
}

export interface KlineResponse {
  thscode: string;
  snapshot: { last_price?: number; price_change_ratio_pct?: number; turnover?: number; volume?: number } | null;
  bars: KlineBar[];
  indicators: {
    range_change: number | null;
    ma5: number | null;
    ma20: number | null;
    ma60: number | null;
    max_drawdown_60: number | null;
    avg_turnover_20: number | null;
  };
}

export interface RadarSnapshot {
  phase: string; stats: Stats; yesterday_stats?: YesterdayStats; main_sectors: MainSector[]; negative_sectors: NegativeSector[];
  skyrocket: SkyrocketItem[]; hot_rank: HotRankItem[]; limit_up_pool: LimitUpPoolItem[];
  first_board_signals: FirstBoardSignal[];
  break_pool: BreakPoolItem[]; auction: AuctionItem[];
  auction_seal_compare: AuctionSealCompareItem[];
  first_board_one_line: FirstBoardOneLineItem[];
  auction_benchmark: AuctionBenchmarkItem[];
  one_to_two: { promoted: string[]; laggards: OneToTwoLaggard[]; promotion_rate: number };
  ladder: unknown[];
  dragon_tiger: DragonTigerData;
  news_flash: NewsFlashItem[];
  hot_topics: HotTopicItem[];
  mainline_surge: MainlineSurgeItem[];
  limit_down_pool: LimitDownPoolItem[];
  market_indexes: MarketIndexItem[];
  market_turnover: MarketTurnover;
  abnormal_monitor: AbnormalMonitorItem[];
  abnormal_monitor_history: AbnormalMonitorItem[];
  anomaly_analysis: AnomalyAnalysisItem[];
  theme_rank: ThemeRankItem[];
}

export interface MainlineSurgeItem {
  thscode: string; name: string; price_change_ratio_pct: number;
}

export interface LimitDownPoolItem {
  thscode: string; ticker: string; name: string;
  last_price: number; price_change_ratio_pct: number;
  first_limit_time: string; last_limit_time: string;
  turnover_ratio_pct: number;
  concepts?: string[];
}

export interface MarketIndexItem {
  thscode: string; ticker: string; name: string;
  last_price: number | null; price_change: number | null; price_change_ratio_pct: number | null;
  open_price: number | null; high_price: number | null; low_price: number | null; prev_price: number | null;
  volume: number; turnover: number;
}

export interface MarketTurnover {
  total: number; prev_total: number; ratio: number | null;
  same_time?: boolean;
}
