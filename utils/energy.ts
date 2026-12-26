import type { ChargeType, EnergyMode, EnergyRecord } from '@/types/index.ts'

/** 单条记录的能耗指标 */
export interface EnergyMetric {
  /** 本条记录是否有可展示的能耗（燃油：必须与上一次加满构成区间；电耗：需要有上一条记录） */
  hasConsumption: boolean
  /** 百公里能耗（L/100km 或 kWh/100km） */
  consumption: number
  /** 参与计算的区间加注量（燃油含中间未加满的累计；电耗为扣损耗后的充入电量） */
  segmentEnergy: number
  /** 区间行驶里程（km） */
  segmentKm: number
  /** 参与计算的区间花费（燃油含中间未加满的累计；电耗为本次金额） */
  segmentCost: number
  /** 区间内合并了几笔未加满记录（燃油） */
  partialCount: number
}

export interface EnergyAnalysis {
  /** 与输入 recordsAsc 一一对应 */
  metrics: EnergyMetric[]
  /** 稳定口径的平均百公里能耗：燃油从首次加满到最近一次加满；电耗为扣除首条后的全部有效区间 */
  avgConsumption: number | null
  /** 参与平均计算的累计能耗 / 里程 / 花费 */
  settledEnergy: number
  settledDistance: number
  settledCost: number
  /** 尾部尚未结算的未加满笔数（燃油） */
  pendingCount: number
  /** 区间内发生过合并（燃油）的笔数 */
  mergedCount: number
}

function emptyMetric(): EnergyMetric {
  return { hasConsumption: false, consumption: 0, segmentEnergy: 0, segmentKm: 0, segmentCost: 0, partialCount: 0 }
}

/** 按充电站名推断充电方式：含「家充 / 家用 / 私」→ 家充，含「超」→ 超充，其余按快充（避免「国家电网」被误判为家充） */
export function inferChargeType(station: string): ChargeType {
  if (station.indexOf('家充') >= 0 || station.indexOf('家用') >= 0 || station.indexOf('私') >= 0)
    return 'home'
  if (station.indexOf('超') >= 0)
    return 'super'
  return 'fast'
}

export function normalizeChargeType(value: any, station: string): ChargeType {
  if (value === 'home' || value === 'fast' || value === 'super')
    return value
  return inferChargeType(station)
}

export function chargeTypeLabel(type: ChargeType): string {
  if (type === 'home')
    return '家充'
  if (type === 'super')
    return '超充'
  return '快充'
}

/** 读取记录是否加满：只有明确 false 才视为未加满（兼容旧数据） */
export function recordIsFull(record: EnergyRecord): boolean {
  return record.full !== false
}

export function clampLossPercent(value: any): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num) || num <= 0)
    return 0
  if (num > 30)
    return 30
  return num
}

/** 读取并夹紧充电损耗百分比 */
export function recordLossPercent(record: EnergyRecord): number {
  return clampLossPercent(record.lossPercent)
}

/** 电耗记录实际充入电池的电量（kWh） */
export function evEffectiveEnergy(record: EnergyRecord): number {
  return record.amount * (1 - recordLossPercent(record) / 100)
}

/**
 * 能耗核心计算
 *
 * 燃油（加满对加满区间）：
 * - 以上一次「加满」为起点、本次「加满」为终点，区间内所有记录（含中间的未加满）的加油量合计 ÷ 区间里程
 * - 未加满记录不单独出油耗，等下一次加满后合并结算；中间记录标为待结算
 * - 首次加满（之前没有加满记录）只作为基准，不出油耗
 *
 * 电耗：
 * - 每条记录与上一条记录之间的里程为区间，电量取扣损耗后的充入电量
 * - 第一条记录没有前序里程，不参与计算
 */
export function analyzeEnergy(recordsAsc: EnergyRecord[], mode: EnergyMode): EnergyAnalysis {
  const metrics: EnergyMetric[] = []
  let settledEnergy = 0
  let settledDistance = 0
  let settledCost = 0
  let pendingCount = 0
  let mergedCount = 0

  for (let i = 0; i < recordsAsc.length; i++)
    metrics.push(emptyMetric())

  if (mode === 'ev') {
    for (let i = 1; i < recordsAsc.length; i++) {
      const prev = recordsAsc[i - 1]
      const cur = recordsAsc[i]
      const delta = cur.odometer - prev.odometer
      if (delta <= 0)
        continue
      const energy = evEffectiveEnergy(cur)
      const metric = metrics[i]
      metric.hasConsumption = true
      metric.consumption = (energy / delta) * 100
      metric.segmentEnergy = energy
      metric.segmentKm = delta
      metric.segmentCost = cur.cost
      settledEnergy += energy
      settledDistance += delta
      settledCost += cur.cost
    }
    return {
      metrics,
      avgConsumption: settledDistance > 0 ? (settledEnergy / settledDistance) * 100 : null,
      settledEnergy,
      settledDistance,
      settledCost,
      pendingCount: 0,
      mergedCount: 0,
    }
  }

  // 燃油：加满对加满
  let lastFullIndex = -1
  let pendingEnergy = 0
  let pendingCost = 0
  let pendingPartials = 0
  for (let i = 0; i < recordsAsc.length; i++) {
    const record = recordsAsc[i]
    if (!recordIsFull(record)) {
      pendingEnergy += record.amount
      pendingCost += record.cost
      pendingPartials += 1
      continue
    }
    if (lastFullIndex >= 0) {
      const lastFull = recordsAsc[lastFullIndex]
      const delta = record.odometer - lastFull.odometer
      if (delta > 0) {
        const totalEnergy = pendingEnergy + record.amount
        const totalCost = pendingCost + record.cost
        const metric = metrics[i]
        metric.hasConsumption = true
        metric.consumption = (totalEnergy / delta) * 100
        metric.segmentEnergy = totalEnergy
        metric.segmentKm = delta
        metric.segmentCost = totalCost
        metric.partialCount = pendingPartials
        settledEnergy += totalEnergy
        settledDistance += delta
        settledCost += totalCost
        if (pendingPartials > 0)
          mergedCount += 1
      }
    }
    lastFullIndex = i
    pendingEnergy = 0
    pendingCost = 0
    pendingPartials = 0
  }

  return {
    metrics,
    avgConsumption: settledDistance > 0 ? (settledEnergy / settledDistance) * 100 : null,
    settledEnergy,
    settledDistance,
    settledCost,
    pendingCount: pendingPartials,
    mergedCount,
  }
}

/** 按 (date, createdAt) 升序比较：<0 表示 a 在前 */
export function compareRecordOrder(aDate: string, aCreatedAt: number, bDate: string, bCreatedAt: number): number {
  if (aDate !== bDate)
    return aDate < bDate ? -1 : 1
  if (aCreatedAt === bCreatedAt)
    return 0
  return aCreatedAt < bCreatedAt ? -1 : 1
}
