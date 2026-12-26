import type { EnergyMode, EnergyRecord } from '@/types/index.ts'
import { inferChargeType } from '@/utils/energy.ts'
import { shiftDays, todayISO } from '@/utils/date.ts'

interface DemoSeed {
  offset: number
  odometer: number
  amount: number
  cost: number
  station: string
  note: string
  /** 燃油示例：是否加满（缺省 true） */
  full?: boolean
}

/** 燃油车示例：8 笔加油，覆盖约 45 天 */
const FUEL_SEEDS: DemoSeed[] = [
  { offset: -44, odometer: 24860, amount: 34.6, cost: 268.15, station: '中石化 · 滨江站', note: '加满 92#，表显续航 610 km' },
  { offset: -37, odometer: 25298, amount: 36.2, cost: 280.55, station: '中石油 · 高新站', note: '通勤一周' },
  { offset: -30, odometer: 25770, amount: 35.8, cost: 277.45, station: '中石化 · 滨江站', note: '' },
  { offset: -23, odometer: 26221, amount: 39.4, cost: 305.35, station: '壳牌 · 机场路站', note: '周末自驾，加满 95#' },
  { offset: -16, odometer: 26724, amount: 36.9, cost: 286.00, station: '中石油 · 高新站', note: '' },
  { offset: -11, odometer: 27190, amount: 33.8, cost: 261.95, station: '中石化 · 滨江站', note: '只加了半箱，未加满', full: false },
  { offset: -5, odometer: 27611, amount: 37.5, cost: 290.63, station: '中石油 · 高新站', note: '雨天，市区拥堵' },
  { offset: -1, odometer: 28099, amount: 30.2, cost: 234.05, station: '中石化 · 滨江站', note: '' },
]

/** 新能源车示例：9 笔充电，家充与公共快充混合 */
const EV_SEEDS: DemoSeed[] = [
  { offset: -46, odometer: 18552, amount: 38.5, cost: 14.63, station: '家充 · 谷电', note: '夜间 23:00 后充电' },
  { offset: -40, odometer: 18838, amount: 41.2, cost: 51.50, station: '特来电 · 万象城超充', note: '商场吃饭顺便补能' },
  { offset: -34, odometer: 19172, amount: 36.8, cost: 13.98, station: '家充 · 谷电', note: '' },
  { offset: -28, odometer: 19470, amount: 44.6, cost: 51.29, station: '星星充电 · 科技园', note: '高速往返前补满' },
  { offset: -22, odometer: 19775, amount: 35.4, cost: 13.45, station: '家充 · 谷电', note: '' },
  { offset: -17, odometer: 20051, amount: 40.1, cost: 54.14, station: '特来电 · 万象城超充', note: '快充至 80%' },
  { offset: -12, odometer: 20369, amount: 46.2, cost: 49.90, station: '国家电网 · 滨江快充', note: '' },
  { offset: -7, odometer: 20659, amount: 37.9, cost: 14.40, station: '家充 · 谷电', note: '' },
  { offset: -2, odometer: 20910, amount: 33.6, cost: 38.64, station: '星星充电 · 科技园', note: '市区通勤' },
]

/** 生成与当前日期相关的示例数据，归属到指定车辆，方便直接预览列表与统计 */
export function buildDemoRecords(mode: EnergyMode, vehicleId: string): EnergyRecord[] {
  const today = todayISO()
  const seeds = mode === 'fuel' ? FUEL_SEEDS : EV_SEEDS
  const now = Date.now()
  const records: EnergyRecord[] = []
  for (let i = 0; i < seeds.length; i++) {
    const seed = seeds[i]
    records.push({
      id: `demo-${mode}-${i + 1}`,
      vehicleId,
      mode,
      date: shiftDays(today, seed.offset),
      odometer: seed.odometer,
      amount: seed.amount,
      cost: seed.cost,
      station: seed.station,
      note: seed.note,
      full: seed.full !== false,
      chargeType: mode === 'ev' ? inferChargeType(seed.station) : null,
      lossPercent: 0,
      createdAt: now + seed.offset * 86400000 + i * 60000,
    })
  }
  return records
}
