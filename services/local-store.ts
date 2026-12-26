import type {
  EnergyMode,
  EnergyRecord,
  LocalSnapshot,
  ThemeMode,
  Vehicle,
  VehicleScope,
} from '@/types/index.ts'
import { clampLossPercent, inferChargeType, normalizeChargeType } from '@/utils/energy.ts'
import {
  normalizeVehicleCapacity,
  normalizeVehicleModel,
  normalizeVehicleNickname,
} from '@/utils/vehicle.ts'

/**
 * 本机存储层（纯本地模式，按车辆组织数据）
 *
 * 当前命名空间（EnergyRecord，schema version 2）：
 * - EnergyRecord:local:v1   本机车库：{ vehicles, currentVehicleId, records, updatedAt }
 * - EnergyRecord:theme:v1   外观主题：{ version, theme }
 *
 * 兼容旧版本（仅在新 key 不存在时读取并迁移，成功后删除旧 key）：
 * - EnergyRecord:guest:v1 / EnergyRecord:accounts:v1   上一版游客 / 本地账号分片
 * - youdianji:guest:v1 / youdianji:accounts:v1        更早的分片快照
 * - youdianji:state:v1                                更早的单文件快照
 *
 * 无 vehicleId / 无 vehicles 的旧数据会在读取时自动归入占位车辆：
 * - 默认油耗车（fuel）/ 默认电耗车（ev），避免老记录丢失。
 *
 * 读取时做结构校验与字段清洗：损坏 JSON 回退为空、脏记录被丢弃、重复 id 去重。
 * 写入返回 boolean，由 store 决定是否提示「本机保存失败」，不抛异常阻塞当前会话。
 */
export const STORAGE_KEYS = {
  local: 'EnergyRecord:local:v1',
  theme: 'EnergyRecord:theme:v1',
} as const

/** 旧版 EnergyRecord 分片 key，仅用于首次迁移 */
const LEGACY_ENERGY_KEYS = {
  guest: 'EnergyRecord:guest:v1',
  accounts: 'EnergyRecord:accounts:v1',
} as const

/** 更早的 youdianji 命名空间 key，仅用于首次迁移 */
const LEGACY_YOUDIANJI_KEYS = {
  guest: 'youdianji:guest:v1',
  accounts: 'youdianji:accounts:v1',
  state: 'youdianji:state:v1',
} as const

const LOCAL_SCHEMA_VERSION = 2

export interface HydratedSnapshot {
  scope: VehicleScope
  migratedFromLegacy: boolean
}

interface StorageEntry {
  exists: boolean
  value: any
  corrupt: boolean
}

interface LegacyAccountScope {
  phone: string
  scope: VehicleScope
}

function emptyScope(): VehicleScope {
  return { vehicles: [], currentVehicleId: '', records: [] }
}

function hasScopeData(scope: VehicleScope): boolean {
  return scope.vehicles.length > 0 || scope.records.length > 0
}

function normalizeMode(value: any): EnergyMode | null {
  return value === 'fuel' || value === 'ev' ? value : null
}

function toFiniteNumber(value: any): number | null {
  if (value == null || value === '')
    return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/** 仅接受真实存在的 YYYY-MM-DD 日期 */
function normalizeDate(value: any): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return ''
  const parts = value.split('-')
  const year = Number(parts[0])
  const month = Number(parts[1])
  const day = Number(parts[2])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day)
    return ''
  return value
}

/** 车牌 / 占位车辆名：去分隔符并转大写 */
function normalizePlateValue(value: any): string {
  if (typeof value !== 'string')
    return ''
  return value.replace(/[\s·•.\-—_]/g, '').toUpperCase().slice(0, 12)
}

function normalizeVehicles(raw: any): Vehicle[] {
  if (!Array.isArray(raw))
    return []
  const vehicles: Vehicle[] = []
  const usedIds: { [id: string]: boolean } = {}
  const usedPlates: { [plate: string]: boolean } = {}
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (item == null || typeof item !== 'object')
      continue
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const plate = normalizePlateValue(item.plate)
    const type = normalizeMode(item.type)
    if (id === '' || plate === '' || type == null || usedIds[id] === true || usedPlates[plate] === true)
      continue
    usedIds[id] = true
    usedPlates[plate] = true
    const createdAt = toFiniteNumber(item.createdAt)
    vehicles.push({
      id,
      plate,
      type,
      nickname: normalizeVehicleNickname(item.nickname),
      model: normalizeVehicleModel(item.model),
      capacity: normalizeVehicleCapacity(item.capacity),
      createdAt: createdAt == null ? 0 : createdAt,
    })
  }
  return vehicles
}

/** 解析单条记录；vehicleId 可暂时为空或失效，由 normalizeScopeFields 归属到具体车辆 */
function parseRecord(raw: any, seenIds: { [id: string]: boolean }): EnergyRecord | null {
  if (raw == null || typeof raw !== 'object')
    return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (id === '' || seenIds[id] === true)
    return null
  const mode = normalizeMode(raw.mode)
  if (mode == null)
    return null
  const date = normalizeDate(raw.date)
  if (date === '')
    return null
  const odometer = toFiniteNumber(raw.odometer)
  const amount = toFiniteNumber(raw.amount)
  const cost = toFiniteNumber(raw.cost)
  if (odometer == null || odometer < 0 || amount == null || amount <= 0 || cost == null || cost < 0)
    return null
  const createdAt = toFiniteNumber(raw.createdAt)
  const station = typeof raw.station === 'string' ? raw.station.slice(0, 20) : ''
  seenIds[id] = true
  return {
    id,
    vehicleId: typeof raw.vehicleId === 'string' ? raw.vehicleId.trim() : '',
    mode,
    date,
    odometer,
    amount,
    cost,
    station,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 40) : '',
    full: raw.full !== false,
    chargeType: mode === 'ev' ? normalizeChargeType(raw.chargeType, station) : null,
    lossPercent: mode === 'ev' ? clampLossPercent(raw.lossPercent) : 0,
    createdAt: createdAt == null ? 0 : createdAt,
  }
}

function createFallbackVehicle(
  mode: EnergyMode,
  vehicles: Vehicle[],
  usedIds: { [id: string]: boolean },
  usedPlates: { [plate: string]: boolean },
): Vehicle {
  const baseId = `v_legacy_${mode}`
  let id = baseId
  let suffix = 2
  while (usedIds[id] === true) {
    id = `${baseId}_${suffix}`
    suffix += 1
  }
  const basePlate = mode === 'ev' ? '默认电耗车' : '默认油耗车'
  let plate = basePlate
  suffix = 2
  while (usedPlates[plate] === true) {
    plate = `${basePlate}${suffix}`
    suffix += 1
  }
  const vehicle: Vehicle = { id, plate, type: mode, nickname: '', model: '', capacity: 0, createdAt: 0 }
  vehicles.push(vehicle)
  usedIds[id] = true
  usedPlates[plate] = true
  return vehicle
}

/**
 * 把任意版本的空间数据规范化为车辆空间：
 * 1. 先读取合法的 vehicles；
 * 2. 记录有合法 vehicleId 时归属对应车辆，且记录 mode 以车辆 type 为准；
 * 3. 记录没有 vehicleId / 车辆不存在（旧版无车辆数据）时，按 mode 归入「默认油耗车 / 默认电耗车」；
 * 4. currentVehicleId 失效时，按旧版 mode 匹配车辆类型，否则选第一辆车。
 */
function normalizeScopeFields(raw: any): VehicleScope {
  if (raw == null || typeof raw !== 'object')
    return emptyScope()

  const vehicles = normalizeVehicles(raw.vehicles)
  const usedIds: { [id: string]: boolean } = {}
  const usedPlates: { [plate: string]: boolean } = {}
  for (let i = 0; i < vehicles.length; i++) {
    usedIds[vehicles[i].id] = true
    usedPlates[vehicles[i].plate] = true
  }

  const records: EnergyRecord[] = []
  const seenRecords: { [id: string]: boolean } = {}
  const fallbackByMode: { [mode: string]: Vehicle } = {}
  const rawRecords = Array.isArray(raw.records) ? raw.records : []

  for (let i = 0; i < rawRecords.length; i++) {
    const record = parseRecord(rawRecords[i], seenRecords)
    if (record == null)
      continue

    let target: Vehicle | null = null
    if (record.vehicleId !== '') {
      for (let j = 0; j < vehicles.length; j++) {
        if (vehicles[j].id === record.vehicleId) {
          target = vehicles[j]
          break
        }
      }
    }

    if (target == null) {
      const cached = fallbackByMode[record.mode]
      if (cached != null) {
        target = cached
      }
      else {
        target = createFallbackVehicle(record.mode, vehicles, usedIds, usedPlates)
        fallbackByMode[record.mode] = target
      }
    }

    record.vehicleId = target.id
    record.mode = target.type
    // 能耗字段与最终车辆类型对齐：燃油不带充电字段；电耗缺失充电方式时按油站推断
    if (target.type === 'ev') {
      if (record.chargeType == null)
        record.chargeType = inferChargeType(record.station)
    }
    else {
      record.chargeType = null
      record.lossPercent = 0
    }
    records.push(record)
  }

  let currentVehicleId = ''
  if (typeof raw.currentVehicleId === 'string' && raw.currentVehicleId !== '') {
    for (let i = 0; i < vehicles.length; i++) {
      if (vehicles[i].id === raw.currentVehicleId) {
        currentVehicleId = raw.currentVehicleId
        break
      }
    }
  }
  if (currentVehicleId === '' && vehicles.length > 0) {
    const legacyMode = normalizeMode(raw.mode)
    if (legacyMode != null) {
      for (let i = 0; i < vehicles.length; i++) {
        if (vehicles[i].type === legacyMode) {
          currentVehicleId = vehicles[i].id
          break
        }
      }
    }
    if (currentVehicleId === '')
      currentVehicleId = vehicles[0].id
  }

  return { vehicles, currentVehicleId, records }
}

function parseLegacyAccounts(raw: any): LegacyAccountScope[] {
  if (!Array.isArray(raw))
    return []
  const list: LegacyAccountScope[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (item == null || typeof item !== 'object')
      continue
    const scope = normalizeScopeFields(item)
    if (!hasScopeData(scope))
      continue
    let phone = ''
    if (item.user != null && typeof item.user === 'object' && typeof item.user.phone === 'string')
      phone = item.user.phone
    list.push({ phone, scope })
  }
  return list
}

/** 从旧版「游客 + 账号」分片中挑选当前应保留的一份车库 */
function pickLegacyScope(
  guestRaw: any,
  accountsRaw: any,
  sessionPhoneRaw: any,
): VehicleScope {
  const guest = normalizeScopeFields(guestRaw)
  if (hasScopeData(guest))
    return guest

  const accounts = parseLegacyAccounts(accountsRaw)
  if (accounts.length === 0)
    return guest

  const sessionPhone = typeof sessionPhoneRaw === 'string' ? sessionPhoneRaw : ''
  if (sessionPhone !== '') {
    for (let i = 0; i < accounts.length; i++) {
      if (accounts[i].phone === sessionPhone)
        return accounts[i].scope
    }
  }
  return accounts[accounts.length - 1].scope
}

/** 读取并解析一个 key；缺失、损坏、空值都安全返回 */
function readEntry(key: string): StorageEntry {
  let raw: any = null
  try {
    raw = uni.getStorageSync(key)
  }
  catch (error) {
    return { exists: false, value: null, corrupt: false }
  }
  if (raw == null || raw === '')
    return { exists: false, value: null, corrupt: false }
  try {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw)
    const value = JSON.parse(text)
    if (value == null || typeof value !== 'object')
      return { exists: true, value: null, corrupt: true }
    return { exists: true, value, corrupt: false }
  }
  catch (error) {
    return { exists: true, value: null, corrupt: true }
  }
}

function writeEntry(key: string, value: any): boolean {
  try {
    uni.setStorageSync(key, JSON.stringify(value))
    return true
  }
  catch (error) {
    // 配额不足、隐私模式禁写等：保留当前会话内状态，由上层提示保存失败
    return false
  }
}

function removeEntry(key: string): void {
  try {
    uni.removeStorageSync(key)
  }
  catch (error) {
    // ignore
  }
}

function writeLocal(scope: VehicleScope): boolean {
  const snapshot: LocalSnapshot = {
    version: LOCAL_SCHEMA_VERSION,
    vehicles: scope.vehicles,
    currentVehicleId: scope.currentVehicleId,
    records: scope.records,
    updatedAt: Date.now(),
  }
  return writeEntry(STORAGE_KEYS.local, snapshot)
}

/** 写入本机车库（添加 / 切换车辆、记一笔、载入示例等都会走到这里） */
export function saveLocalSnapshot(scope: VehicleScope): boolean {
  return writeLocal(scope)
}

/** 空车库时移除本机 key，避免留下空快照 */
export function clearLocalSnapshot(): void {
  removeEntry(STORAGE_KEYS.local)
}

function removeLegacyEnergyEntries(): void {
  removeEntry(LEGACY_ENERGY_KEYS.guest)
  removeEntry(LEGACY_ENERGY_KEYS.accounts)
}

function removeLegacyYoudianjiEntries(): void {
  removeEntry(LEGACY_YOUDIANJI_KEYS.guest)
  removeEntry(LEGACY_YOUDIANJI_KEYS.accounts)
  removeEntry(LEGACY_YOUDIANJI_KEYS.state)
}

/** 读取外观主题偏好；未设置或损坏时回退浅色 */
export function loadThemePreference(): ThemeMode {
  const entry = readEntry(STORAGE_KEYS.theme)
  if (entry.exists && entry.value != null && entry.value.theme === 'dark')
    return 'dark'
  return 'light'
}

/** 保存外观主题偏好 */
export function saveThemePreference(theme: ThemeMode): boolean {
  return writeEntry(STORAGE_KEYS.theme, { version: 1, theme })
}

/** 清空本机全部数据：本机车库、主题偏好与旧命名空间遗留 key */
export function clearAllSnapshots(): void {
  removeEntry(STORAGE_KEYS.local)
  removeEntry(STORAGE_KEYS.theme)
  removeLegacyEnergyEntries()
  removeLegacyYoudianjiEntries()
}

/**
 * 迁移旧版数据（纯本地模式启动时执行一次）
 * - 上一版 EnergyRecord 分片（游客 / 本地账号，含 sessionPhone）
 * - 更早的 youdianji 分片或单文件快照
 * - 优先保留旧版当前所在的空间：游客有数据用游客空间，否则取 sessionPhone 对应账号，再否则取最后一个账号
 * - 写入 EnergyRecord:local:v1 成功后再删除旧 key；写入失败则保留旧 key，下次启动可重试
 */
function migrateLegacySnapshot(): HydratedSnapshot | null {
  const oldGuest = readEntry(LEGACY_ENERGY_KEYS.guest)
  const oldAccounts = readEntry(LEGACY_ENERGY_KEYS.accounts)

  if (oldGuest.exists || oldAccounts.exists) {
    const guestValue = oldGuest.exists && oldGuest.value != null ? oldGuest.value : null
    const accountsValue = oldAccounts.exists && oldAccounts.value != null ? oldAccounts.value : null
    const sessionPhone = accountsValue != null && typeof accountsValue.sessionPhone === 'string'
      ? accountsValue.sessionPhone
      : ''
    const accountsRaw = accountsValue != null ? accountsValue.accounts : null
    const scope = pickLegacyScope(guestValue, accountsRaw, sessionPhone)
    const saved = hasScopeData(scope) ? writeLocal(scope) : true
    if (saved) {
      removeLegacyEnergyEntries()
      removeLegacyYoudianjiEntries()
    }
    return { scope, migratedFromLegacy: saved }
  }

  const yGuest = readEntry(LEGACY_YOUDIANJI_KEYS.guest)
  const yAccounts = readEntry(LEGACY_YOUDIANJI_KEYS.accounts)
  if (yGuest.exists || yAccounts.exists) {
    const guestValue = yGuest.exists && yGuest.value != null ? yGuest.value : null
    const accountsValue = yAccounts.exists && yAccounts.value != null ? yAccounts.value : null
    const sessionPhone = accountsValue != null && typeof accountsValue.sessionPhone === 'string'
      ? accountsValue.sessionPhone
      : ''
    const accountsRaw = accountsValue != null ? accountsValue.accounts : null
    const scope = pickLegacyScope(guestValue, accountsRaw, sessionPhone)
    const saved = hasScopeData(scope) ? writeLocal(scope) : true
    if (saved)
      removeLegacyYoudianjiEntries()
    return { scope, migratedFromLegacy: saved }
  }

  const oldState = readEntry(LEGACY_YOUDIANJI_KEYS.state)
  if (!oldState.exists)
    return null
  const legacy: any = oldState.value == null ? {} : oldState.value
  let scope: VehicleScope
  if (legacy.guest != null || legacy.accounts != null) {
    scope = pickLegacyScope(
      legacy.guest,
      legacy.accounts,
      typeof legacy.sessionPhone === 'string' ? legacy.sessionPhone : '',
    )
  }
  else {
    // 更早的单文件状态：车辆 / 记录直接平铺在顶层
    scope = normalizeScopeFields(legacy)
  }
  const saved = hasScopeData(scope) ? writeLocal(scope) : true
  if (saved)
    removeLegacyYoudianjiEntries()
  return { scope, migratedFromLegacy: saved }
}

/**
 * 启动时恢复本机数据
 * - 当前命名空间 key 存在时直接读取并清洗
 * - 新 key 不存在时，尝试把旧版数据迁移为本机车库
 * - 任何一步异常都不抛出，最差回退到干净的初始状态
 */
export function loadLocalSnapshot(): HydratedSnapshot {
  const localEntry = readEntry(STORAGE_KEYS.local)
  if (localEntry.exists && localEntry.value != null)
    return { scope: normalizeScopeFields(localEntry.value), migratedFromLegacy: false }

  const migrated = migrateLegacySnapshot()
  if (migrated != null)
    return migrated

  return { scope: emptyScope(), migratedFromLegacy: false }
}
