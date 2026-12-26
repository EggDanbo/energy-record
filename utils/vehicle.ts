import type { EnergyMode, Vehicle } from '@/types/index.ts'

/** 车牌：省份简称 + 发牌机关字母 + 5 位（燃油蓝牌）或 6 位（新能源绿牌）字母数字 */
const PLATE_PATTERN = /^[\u4e00-\u9fa5][A-Z][A-Z0-9]{5,6}$/

/** 去掉空格、圆点、连字符并转大写：粤b·12345 → 粤B12345 */
export function normalizePlate(input: string): string {
  return input.replace(/[\s·•.\-—_]/g, '').toUpperCase()
}

export function isValidPlate(plate: string): boolean {
  return PLATE_PATTERN.test(plate)
}

/** 按车牌位数推荐动力类型：7 位 → 燃油，8 位 → 新能源；无效返回 null */
export function inferVehicleType(plate: string): EnergyMode | null {
  if (!isValidPlate(plate))
    return null
  return plate.length === 8 ? 'ev' : 'fuel'
}

/** 展示用：粤B12345 → 粤B·12345（默认车辆等占位名同样在第二位后加点） */
export function formatPlate(plate: string): string {
  if (plate.length <= 2)
    return plate
  return `${plate.slice(0, 2)}·${plate.slice(2)}`
}

export function vehicleTypeLabel(type: EnergyMode): string {
  return type === 'ev' ? '新能源' : '燃油车'
}

export function energyLabel(type: EnergyMode): string {
  return type === 'ev' ? '电耗' : '油耗'
}

/** 昵称：去首尾空格，最多 16 字；非法输入返回空字符串 */
export function normalizeVehicleNickname(input: any): string {
  return typeof input === 'string' ? input.trim().slice(0, 16) : ''
}

/** 车型：去首尾空格，最多 24 字 */
export function normalizeVehicleModel(input: any): string {
  return typeof input === 'string' ? input.trim().slice(0, 24) : ''
}

/** 容量（油箱 L / 电池 kWh）：最多 500，保留 1 位小数；空 / 非法 → 0 表示未填写 */
export function normalizeVehicleCapacity(input: any): number {
  const value = typeof input === 'number' ? input : Number(input)
  if (!Number.isFinite(value) || value <= 0)
    return 0
  const capped = value > 500 ? 500 : value
  return Math.round(capped * 10) / 10
}

/** 展示用的车辆名：有昵称用昵称，否则用格式化车牌 */
export function vehicleDisplayName(vehicle: Vehicle): string {
  const nickname = normalizeVehicleNickname(vehicle.nickname)
  return nickname !== '' ? nickname : formatPlate(vehicle.plate)
}

/** 容量文案：油箱 50 L / 电池 60 kWh；未填写返回空字符串 */
export function vehicleCapacityText(type: EnergyMode, capacity: number): string {
  if (!(capacity > 0))
    return ''
  const value = Math.round(capacity * 10) / 10
  return type === 'ev' ? `电池 ${value} kWh` : `油箱 ${value} L`
}

/** 车辆资料副标题：车型 · 容量（均可空） */
export function vehicleSpecText(vehicle: Vehicle): string {
  const parts: string[] = []
  const model = normalizeVehicleModel(vehicle.model)
  if (model !== '')
    parts.push(model)
  const capacity = vehicleCapacityText(vehicle.type, vehicle.capacity)
  if (capacity !== '')
    parts.push(capacity)
  let text = ''
  for (let i = 0; i < parts.length; i++) {
    if (i > 0)
      text += ' · '
    text += parts[i]
  }
  return text
}
