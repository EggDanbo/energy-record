/**
 * mp-weixin 产物后处理：把 WXML 中指向产物根目录的绝对 wxs 路径改为相对路径。
 *
 * uni-app x 5.34 编译器会生成 `<wxs src="/common/uniView.wxs" module="uV"/>`，
 * 微信小程序上传校验会把 wxs 的绝对路径判为「外部路径 not found」，
 * 因此按文件所在目录改写为 `../common/uniView.wxs` 或 `../../common/uniView.wxs`。
 */
import fs from 'node:fs'
import path from 'node:path'

const outDir = path.resolve(process.argv[2] || 'unpackage/dist/build/mp-weixin')
let changed = 0

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const stat = fs.statSync(full)
    if (stat.isDirectory())
      walk(full)
    else if (name.endsWith('.wxml'))
      fixWxml(full)
  }
}

function fixWxml(file) {
  const fromDir = path.dirname(file)
  const original = fs.readFileSync(file, 'utf8')
  const next = original.replace(/<wxs\b([^>]*?)\bsrc="\/([^"]+)"/g, (match, attrs, rel) => {
    const target = path.join(outDir, rel)
    if (!fs.existsSync(target))
      return match
    let relative = path.relative(fromDir, target).split(path.sep).join('/')
    if (!relative.startsWith('.'))
      relative = `./${relative}`
    return `<wxs${attrs} src="${relative}"`
  })
  if (next !== original) {
    fs.writeFileSync(file, next)
    changed += 1
    console.log(`  wxs 相对路径: ${path.relative(outDir, file)}`)
  }
}

if (!fs.existsSync(outDir)) {
  console.error(`未找到小程序产物目录：${outDir}`)
  process.exit(1)
}
walk(outDir)

// 规范化产物目录里的 project.config.json：
// - 仓库根目录的 project.config.json 带有 miniprogramRoot（供开发者工具直接打开根目录用），
//   编译器会把它一并复制到产物目录；产物目录自己就是小程序根，必须去掉 miniprogramRoot，
//   否则单独打开 unpackage/dist/build/mp-weixin 时会找不到 app.json。
// - 基础库为空时补一个本机已缓存版本，避免开发者工具联网下载最新基础库失败。
const projectConfigPath = path.join(outDir, 'project.config.json')
if (fs.existsSync(projectConfigPath)) {
  const raw = fs.readFileSync(projectConfigPath, 'utf8')
  const config = JSON.parse(raw)
  let dirty = false
  if (config.miniprogramRoot != null) {
    delete config.miniprogramRoot
    dirty = true
  }
  if (!config.libVersion) {
    config.libVersion = process.env.MP_LIB_VERSION || '3.18.0'
    dirty = true
    console.log(`基础库版本: ${config.libVersion}`)
  }
  if (config.appid === 'touristappid') {
    config.appid = process.env.MP_APPID || 'wx986d07afad1dd3b3'
    dirty = true
  }
  if (dirty)
    fs.writeFileSync(projectConfigPath, JSON.stringify(config, null, 2) + '\n')
  console.log(`产物 project.config.json: appid=${config.appid} libVersion=${config.libVersion} miniprogramRoot=${config.miniprogramRoot == null ? '(无)' : config.miniprogramRoot}`)
}

console.log(`✓ 小程序 WXML 外部路径处理完成（改写 ${changed} 个文件）`)
