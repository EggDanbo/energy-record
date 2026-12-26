function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

/** Date → YYYY-MM-DD（本地时区） */
export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function todayISO(): string {
  return toISODate(new Date())
}

/** YYYY-MM-DD → 本地零点 Date，解析失败时回退到今天 */
export function parseISODate(iso: string): Date {
  const parts = iso.split('-')
  if (parts.length !== 3)
    return new Date()
  const year = Number(parts[0])
  const month = Number(parts[1])
  const day = Number(parts[2])
  if (!year || !month || !day)
    return new Date()
  return new Date(year, month - 1, day)
}

/** 在指定日期上前后移动若干天 */
export function shiftDays(iso: string, delta: number): string {
  const date = parseISODate(iso)
  date.setDate(date.getDate() + delta)
  return toISODate(date)
}

/** 12月18日 */
export function formatDateShort(iso: string): string {
  const parts = iso.split('-')
  if (parts.length !== 3)
    return iso
  return `${Number(parts[1])}月${Number(parts[2])}日`
}

/** 2026年12月18日 */
export function formatDateLong(iso: string): string {
  const parts = iso.split('-')
  if (parts.length !== 3)
    return iso
  return `${Number(parts[0])}年${Number(parts[1])}月${Number(parts[2])}日`
}

/** 周一 / 周二 … */
export function weekdayCN(iso: string): string {
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return names[parseISODate(iso).getDay()]
}

/** YYYY-MM-DD → YYYY-MM */
export function monthKey(iso: string): string {
  return iso.length >= 7 ? iso.slice(0, 7) : ''
}

export function currentMonthKey(): string {
  return monthKey(todayISO())
}

/** 2026-01 → 2025-12 */
export function previousMonthKey(key: string): string {
  const parts = key.split('-')
  if (parts.length !== 2)
    return ''
  let year = Number(parts[0])
  let month = Number(parts[1]) - 1
  if (month === 0) {
    month = 12
    year -= 1
  }
  return `${year}-${pad2(month)}`
}

/** 本月 / 2026年11月 */
export function formatMonthTitle(key: string, currentKey: string): string {
  if (key === currentKey)
    return '本月'
  const parts = key.split('-')
  if (parts.length !== 2)
    return key
  return `${parts[0]}年${Number(parts[1])}月`
}

/** 今天 / 昨天 / 12月18日 周四 */
export function formatDayLabel(iso: string): string {
  const today = todayISO()
  if (iso === today)
    return '今天'
  if (iso === shiftDays(today, -1))
    return '昨天'
  return `${formatDateShort(iso)} ${weekdayCN(iso)}`
}
