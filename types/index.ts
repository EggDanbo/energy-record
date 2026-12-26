/** 能耗类型：油耗 / 电耗（由车辆的动力类型决定） */
export type EnergyMode = 'fuel' | 'ev'

/** 外观主题：白底浅色 / 深色（B 方案：页面 #0E1512，燃油 #BE603C，电耗 #2D9285） */
export type ThemeMode = 'light' | 'dark'

/** 充电方式：家充 / 快充 / 超充（仅电耗记录） */
export type ChargeType = 'home' | 'fast' | 'super'

/** 车辆：记录归属的最小单位，先有车再记账 */
export interface Vehicle {
  id: string
  /** 规范化车牌号：省份简称 + 字母 + 5/6 位（大写，无分隔符） */
  plate: string
  /** 动力类型：fuel = 燃油车（油耗），ev = 新能源车（电耗） */
  type: EnergyMode
  /** 车辆昵称（选填）：为空时界面展示车牌号 */
  nickname: string
  /** 车型（选填），如 比亚迪 汉 DM-i */
  model: string
  /** 油箱容量（L，燃油车）或电池容量（kWh，新能源车）；0 表示未填写 */
  capacity: number
  createdAt: number
}

/** 新增 / 编辑车辆时的可选资料 */
export interface VehicleProfileInput {
  nickname?: string
  model?: string
  capacity?: number
}

/** 编辑车辆入参 */
export interface UpdateVehicleInput extends VehicleProfileInput {
  plate: string
  type: EnergyMode
}

/** 一条加油或充电记录，必须归属于某辆车 */
export interface EnergyRecord {
  id: string
  vehicleId: string
  mode: EnergyMode
  /** YYYY-MM-DD */
  date: string
  /** 当前总里程（km） */
  odometer: number
  /** 本次加油量（L）或充电量（kWh） */
  amount: number
  /** 实付金额（元） */
  cost: number
  /** 加油站 / 充电站名称 */
  station: string
  /** 备注 */
  note: string
  /**
   * 燃油：本次是否加满。false = 未加满，记入待结算，等下一次加满后合并计算区间油耗。
   * 旧记录 / 电耗记录默认 true（电耗不使用该字段）。
   */
  full: boolean
  /** 充电方式：仅电耗记录有值；燃油记录固定为 null */
  chargeType: ChargeType | null
  /** 充电损耗百分比（0-30，仅电耗记录）：充入电池的电量 = amount × (1 - lossPercent / 100) */
  lossPercent: number
  createdAt: number
}

/** 本机车库：车辆 + 当前车辆 + 全部记录（纯本地模式下的唯一数据空间） */
export interface VehicleScope {
  vehicles: Vehicle[]
  /** 当前选中的车辆 id；空字符串表示还没有车辆 */
  currentVehicleId: string
  records: EnergyRecord[]
}

/** 新增记录表单数据 */
export interface AddRecordInput {
  date: string
  odometer: number
  amount: number
  cost: number
  station: string
  note: string
  /** 燃油：是否加满；缺省 true */
  full?: boolean
  /** 电耗：充电方式；缺省按油站推断 */
  chargeType?: ChargeType | null
  /** 电耗：充电损耗百分比 0-30；缺省 0 */
  lossPercent?: number
}

/** 新增车辆结果 */
export interface AddVehicleResult {
  success: boolean
  message: string
  vehicle: Vehicle | null
}

/** 本机车库快照：存储在 EnergyRecord:local:v1（version 2 起包含车辆） */
export interface LocalSnapshot extends VehicleScope {
  version: number
  updatedAt: number
}
