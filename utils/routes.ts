export const routes = {
  entry: '/pages/entry/index',
  home: '/pages/home/index',
  mine: '/pages/mine/index',
  stats: '/pages/stats/index',
  addRecord: '/pages/record/add',
} as const

/** 入口页来源参数：从首页 / 我的过来新增车辆时显示返回并允许保留车库 */
export const ENTRY_FROM_ADD = 'add'

/** 入口页编辑车辆参数：?edit=<vehicleId> */
export const ENTRY_EDIT = 'edit'
