/** 保留指定小数位（四舍五入） */
export function roundTo(value: number, digits: number): number {
  const factor = Math.pow(10, digits)
  return Math.round(value * factor) / factor
}

function withThousands(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 金额：1,234.50（不含 ¥） */
export function formatMoney(value: number): string {
  const fixed = roundTo(value, 2).toFixed(2)
  const parts = fixed.split('.')
  return `${withThousands(parts[0])}.${parts[1]}`
}

/** 整数千分位：28,475 */
export function formatInt(value: number): string {
  return withThousands(String(Math.round(value)))
}

/** 加油量 / 充电量：42.5、40、36.86 */
export function formatAmount(value: number): string {
  return String(roundTo(value, 2))
}

/** 百公里能耗，固定 1 位小数：7.6 */
export function formatConsumption(value: number): string {
  return roundTo(value, 1).toFixed(1)
}

/** 每公里成本，保留 2 位小数：0.48 */
export function formatCostPerKm(value: number): string {
  return roundTo(value, 2).toFixed(2)
}

