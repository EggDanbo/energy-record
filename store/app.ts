import { reactive } from 'vue'
import {
  clearAllSnapshots,
  clearLocalSnapshot,
  loadLocalSnapshot,
  loadThemePreference,
  saveLocalSnapshot,
  saveThemePreference,
} from '@/services/local-store.ts'
import type {
  AddRecordInput,
  AddVehicleResult,
  EnergyMode,
  EnergyRecord,
  ThemeMode,
  UpdateVehicleInput,
  Vehicle,
  VehicleProfileInput,
  VehicleScope,
} from '@/types/index.ts'
import { buildDemoRecords } from '@/utils/demo.ts'
import { clampLossPercent, normalizeChargeType } from '@/utils/energy.ts'
import {
  isValidPlate,
  normalizePlate,
  normalizeVehicleCapacity,
  normalizeVehicleModel,
  normalizeVehicleNickname,
} from '@/utils/vehicle.ts'

/** 按日期倒序；同一天按创建时间倒序 */
function sortRecordsDesc(records: EnergyRecord[]): EnergyRecord[] {
  return [...records].sort((a, b) => {
    if (a.date === b.date)
      return b.createdAt - a.createdAt
    return a.date < b.date ? 1 : -1
  })
}

/**
 * 全局状态（单例，纯本地模式）
 *
 * - 全应用只有一个本机车库：vehicles + currentVehicleId + records，写入 EnergyRecord:local:v1
 * - 记录通过 vehicleId 归属车辆，能耗类型由车辆 type 决定（fuel 油耗 / ev 电耗）
 * - 不需要登录；后续接入后端时，可在本层之上增加同步服务，不改页面调用方式
 */
class AppStore {
  hydrated = false
  theme: ThemeMode = 'light'
  vehicles: Vehicle[] = []
  currentVehicleId = ''
  records: EnergyRecord[] = []

  /** 最近一次本机写入是否失败；写入成功后自动清空，页面可据此给出提示 */
  persistError = ''

  /** 当前正在记录的车；null 表示还没添加车辆 */
  get currentVehicle(): Vehicle | null {
    if (this.currentVehicleId === '')
      return null
    return this.findVehicleById(this.currentVehicleId)
  }

  /** 当前车辆对应的能耗类型；没有车辆时为 null */
  get mode(): EnergyMode | null {
    const vehicle = this.currentVehicle
    return vehicle == null ? null : vehicle.type
  }

  /** 当前车辆的记录，按日期倒序 */
  get vehicleRecords(): EnergyRecord[] {
    return this.recordsForVehicle(this.currentVehicleId)
  }

  /** 兼容旧调用名：等价于当前车辆的记录 */
  get modeRecords(): EnergyRecord[] {
    return this.vehicleRecords
  }

  recordsForVehicle(vehicleId: string): EnergyRecord[] {
    if (vehicleId === '')
      return []
    return sortRecordsDesc(this.records.filter((item: EnergyRecord) => item.vehicleId === vehicleId))
  }

  private findVehicleById(id: string): Vehicle | null {
    for (let i = 0; i < this.vehicles.length; i++) {
      if (this.vehicles[i].id === id)
        return this.vehicles[i]
    }
    return null
  }

  /** 从本机同步恢复状态；存储损坏 / 读写异常都不抛出，最差回到干净初始态 */
  hydrate(): void {
    if (this.hydrated)
      return
    this.hydrated = true
    this.persistError = ''
    try {
      const snap = loadLocalSnapshot()
      this.theme = loadThemePreference()
      this.vehicles = snap.scope.vehicles
      this.currentVehicleId = snap.scope.currentVehicleId
      this.records = snap.scope.records
    }
    catch (error) {
      this.theme = 'light'
      this.vehicles = []
      this.currentVehicleId = ''
      this.records = []
    }
  }

  /** 切换外观主题并持久化到本机 */
  setTheme(theme: ThemeMode): boolean {
    this.theme = theme
    const ok = saveThemePreference(theme)
    this.persistError = ok ? '' : '本机存储写入失败'
    return ok
  }

  private currentScope(): VehicleScope {
    return {
      vehicles: this.vehicles,
      currentVehicleId: this.currentVehicleId,
      records: this.records,
    }
  }

  /** 保存本机车库；空车库时移除 key，避免留下空快照 */
  private saveCurrentScope(): boolean {
    if (this.vehicles.length === 0 && this.records.length === 0) {
      clearLocalSnapshot()
      this.persistError = ''
      return true
    }
    const ok = saveLocalSnapshot(this.currentScope())
    this.persistError = ok ? '' : '本机存储写入失败'
    return ok
  }

  /**
   * 新增车辆：输入车牌号 + 能源类型（fuel 油耗 / ev 电耗）
   * - 车牌先规范化（去分隔符、转大写）再校验，本机车库内车牌不可重复
   * - 添加成功后自动切换为当前车辆
   */
  addVehicle(plateInput: string, type: EnergyMode, profile?: VehicleProfileInput): AddVehicleResult {
    const plate = normalizePlate(plateInput)
    if (!isValidPlate(plate))
      return { success: false, message: '请输入正确的车牌号，如 粤B12345 或 粤BD12345', vehicle: null }
    const list = this.vehicles
    for (let i = 0; i < list.length; i++) {
      if (list[i].plate === plate)
        return { success: false, message: '这辆车已经在你的车库里了，直接切换即可', vehicle: null }
    }
    if (list.length >= 12)
      return { success: false, message: '原型最多保存 12 辆车', vehicle: null }

    const now = Date.now()
    const vehicle: Vehicle = {
      id: `v_${now}_${Math.floor(Math.random() * 1000)}`,
      plate,
      type,
      nickname: profile == null ? '' : normalizeVehicleNickname(profile.nickname),
      model: profile == null ? '' : normalizeVehicleModel(profile.model),
      capacity: profile == null ? 0 : normalizeVehicleCapacity(profile.capacity),
      createdAt: now,
    }
    list.push(vehicle)
    this.currentVehicleId = vehicle.id
    this.saveCurrentScope()
    return { success: true, message: '车辆已添加', vehicle }
  }

  /**
   * 编辑车辆资料：车牌、动力类型、昵称、车型、油箱 / 电池容量
   * - 车牌不可与其他车辆重复，格式校验同新增
   * - 车辆已有记录时不允许修改动力类型（避免油耗 / 电耗历史记录被改变量纲）
   * - 无记录时允许改类型，记录为空不影响；容量范围 0-500（0 表示未填写）
   */
  updateVehicle(vehicleId: string, input: UpdateVehicleInput): AddVehicleResult {
    const list = this.vehicles
    let target: Vehicle | null = null
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === vehicleId) {
        target = list[i]
        break
      }
    }
    if (target == null)
      return { success: false, message: '车辆不存在或已删除', vehicle: null }

    const plate = normalizePlate(input.plate)
    if (!isValidPlate(plate))
      return { success: false, message: '请输入正确的车牌号，如 粤B12345 或 粤BD12345', vehicle: null }
    for (let i = 0; i < list.length; i++) {
      if (list[i].id !== vehicleId && list[i].plate === plate)
        return { success: false, message: '这个车牌已经登记在另一辆车上了', vehicle: null }
    }
    if (input.type !== target.type && this.recordsForVehicle(vehicleId).length > 0)
      return { success: false, message: '这辆车已有记录，不能再修改动力类型', vehicle: null }

    target.plate = plate
    target.type = input.type
    target.nickname = normalizeVehicleNickname(input.nickname)
    target.model = normalizeVehicleModel(input.model)
    target.capacity = normalizeVehicleCapacity(input.capacity)
    this.saveCurrentScope()
    return { success: true, message: '车辆资料已保存', vehicle: target }
  }

  /**
   * 删除车辆：同时删除该车辆名下的全部记录
   * - 删除的是当前车辆时，自动切换到剩余的第一辆车；没有剩余车辆则清空当前车辆
   * - 删除后车库为空时，保存时会清理本机快照
   */
  deleteVehicle(vehicleId: string): boolean {
    const list = this.vehicles
    let index = -1
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === vehicleId) {
        index = i
        break
      }
    }
    if (index < 0)
      return false

    list.splice(index, 1)

    // 级联删除该车辆的全部记录
    const records = this.records
    for (let i = records.length - 1; i >= 0; i--) {
      if (records[i].vehicleId === vehicleId)
        records.splice(i, 1)
    }

    if (this.currentVehicleId === vehicleId)
      this.currentVehicleId = list.length > 0 ? list[0].id : ''
    else if (this.currentVehicleId !== '' && this.findVehicleById(this.currentVehicleId) == null)
      this.currentVehicleId = list.length > 0 ? list[0].id : ''

    this.saveCurrentScope()
    return true
  }

  /** 切换当前车辆（记录列表、能耗主题、模板文案随之切换） */
  setCurrentVehicle(vehicleId: string): boolean {
    if (this.findVehicleById(vehicleId) == null)
      return false
    this.currentVehicleId = vehicleId
    return this.saveCurrentScope()
  }

  /** 新增一条当前车辆的记录 */
  addRecord(input: AddRecordInput): EnergyRecord | null {
    const vehicle = this.currentVehicle
    if (vehicle == null)
      return null
    const record: EnergyRecord = {
      id: `r_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      vehicleId: vehicle.id,
      mode: vehicle.type,
      date: input.date,
      odometer: input.odometer,
      amount: input.amount,
      cost: input.cost,
      station: input.station,
      note: input.note,
      full: input.full !== false,
      chargeType: vehicle.type === 'ev' ? normalizeChargeType(input.chargeType, input.station) : null,
      lossPercent: vehicle.type === 'ev' ? clampLossPercent(input.lossPercent) : 0,
      createdAt: Date.now(),
    }
    this.records.push(record)
    this.saveCurrentScope()
    return record
  }

  /** 按 id 查找本机车库里的记录 */
  findRecord(recordId: string): EnergyRecord | null {
    const list = this.records
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === recordId)
        return list[i]
    }
    return null
  }

  /**
   * 编辑一条记录：只更新表单字段，保留 id / vehicleId / mode / createdAt
   * 记录不存在或不属于当前车辆时返回 null
   */
  updateRecord(recordId: string, input: AddRecordInput): EnergyRecord | null {
    const vehicle = this.currentVehicle
    if (vehicle == null)
      return null
    const list = this.records
    for (let i = 0; i < list.length; i++) {
      const target = list[i]
      if (target.id !== recordId || target.vehicleId !== vehicle.id)
        continue
      target.date = input.date
      target.odometer = input.odometer
      target.amount = input.amount
      target.cost = input.cost
      target.station = input.station
      target.note = input.note
      target.full = input.full !== false
      target.chargeType = vehicle.type === 'ev' ? normalizeChargeType(input.chargeType, input.station) : null
      target.lossPercent = vehicle.type === 'ev' ? clampLossPercent(input.lossPercent) : 0
      target.mode = vehicle.type
      this.saveCurrentScope()
      return target
    }
    return null
  }

  /** 删除单条记录（只删这一笔，不影响车辆与其他记录） */
  deleteRecord(recordId: string): boolean {
    const vehicle = this.currentVehicle
    if (vehicle == null)
      return false
    const list = this.records
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === recordId && list[i].vehicleId === vehicle.id) {
        list.splice(i, 1)
        this.saveCurrentScope()
        return true
      }
    }
    return false
  }

  /** 空状态里的「载入示例数据」，归属当前车辆，只补不存在的示例 */
  seedDemo(): number {
    const vehicle = this.currentVehicle
    if (vehicle == null)
      return 0
    const demo = buildDemoRecords(vehicle.type, vehicle.id)
    const target = this.records
    let added = 0
    for (let i = 0; i < demo.length; i++) {
      const item = demo[i]
      let exists = false
      for (let j = 0; j < target.length; j++) {
        if (target[j].id === item.id) {
          exists = true
          break
        }
      }
      if (!exists) {
        target.push(item)
        added += 1
      }
    }
    if (added > 0)
      this.saveCurrentScope()
    return added
  }

  /** 清空本机保存的全部车辆、记录与外观偏好 */
  resetAll(): void {
    this.theme = 'light'
    this.vehicles = []
    this.currentVehicleId = ''
    this.records = []
    this.hydrated = true
    this.persistError = ''
    clearAllSnapshots()
  }
}

export const appStore = reactive(new AppStore()) as AppStore

export function useAppStore(): AppStore {
  return appStore
}
