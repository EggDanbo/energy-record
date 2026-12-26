#!/usr/bin/env node
/**
 * 油电记 · 轻量静态体检
 * 1. JSON 可解析
 * 2. pages.json 注册的页面都有对应 .uvue
 * 3. 本地 import 与 /static 资源都能在仓库里找到
 * 4. 每个 .uvue 都能被 @vue/compiler-sfc 解析，模板可编译（依赖已安装的 node_modules）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const warnings = []

function walk(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'unpackage' || entry.name === '.git')
      continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, exts, out)
    }
    else if (exts.some(ext => entry.name.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

function rel(file) {
  return path.relative(root, file)
}

// pages.json 允许 // 条件编译注释（#ifdef H5 等），解析前先剥掉整行注释
function readJsonc(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''))
}

// 1. JSON
for (const name of ['manifest.json', 'tsconfig.json', 'package.json']) {
  try {
    JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'))
  }
  catch (error) {
    errors.push(`${name}: JSON 解析失败 - ${error.message}`)
  }
}

let pagesJson = { pages: [] }
try {
  pagesJson = readJsonc(path.join(root, 'pages.json'))
}
catch (error) {
  errors.push(`pages.json: JSON 解析失败 - ${error.message}`)
}

// 2. 页面文件
for (const page of pagesJson.pages || []) {
  const file = path.join(root, `${page.path}.uvue`)
  if (!fs.existsSync(file))
    errors.push(`pages.json 注册的页面不存在: ${page.path}.uvue`)
}

// 3. 本地 import 与静态资源
const sourceFiles = [...walk(root, ['.uvue', '.ts']), path.join(root, 'index.html'), path.join(root, 'App.uvue')]
const uniqueFiles = [...new Set(sourceFiles)]

for (const file of uniqueFiles) {
  const source = fs.readFileSync(file, 'utf8')
  const importRe = /from\s+['"](@\/[^'"]+|\.{1,2}\/[^'"]+)['"]/g
  let match
  while ((match = importRe.exec(source)) != null) {
    const spec = match[1]
    const base = spec.startsWith('@/')
      ? path.join(root, spec.slice(2))
      : path.resolve(path.dirname(file), spec)
    const candidates = [base, `${base}.ts`, `${base}.uvue`, path.join(base, 'index.ts'), path.join(base, 'index.uvue')]
    if (!candidates.some(item => fs.existsSync(item) && fs.statSync(item).isFile()))
      errors.push(`${rel(file)}: 无法解析 import "${spec}"`)
  }

  const assetRe = /\/static\/[A-Za-z0-9_./-]+/g
  while ((match = assetRe.exec(source)) != null) {
    const asset = path.join(root, match[0])
    if (!fs.existsSync(asset))
      errors.push(`${rel(file)}: 静态资源不存在 "${match[0]}"`)
  }
}

// 4. SFC 解析 + 模板编译
let compiler = null
try {
  compiler = await import('@vue/compiler-sfc')
}
catch (error) {
  warnings.push('未安装 @vue/compiler-sfc，跳过模板编译检查（npm i 后可启用）')
}

const vueFiles = [path.join(root, 'App.uvue'), ...walk(path.join(root, 'pages'), ['.uvue']), ...walk(path.join(root, 'components'), ['.uvue'])]
let sfcChecked = 0
if (compiler != null) {
  for (const file of vueFiles) {
    const source = fs.readFileSync(file, 'utf8')
    const { descriptor, errors: parseErrors } = compiler.parse(source, { filename: file })
    for (const err of parseErrors)
      errors.push(`${rel(file)}: SFC 解析失败 - ${err.message || err}`)

    if (descriptor.template == null) {
      if (!file.endsWith('App.uvue'))
        errors.push(`${rel(file)}: 缺少 <template>`)
      continue
    }

    const result = compiler.compileTemplate({
      source: descriptor.template.content,
      filename: file,
      id: rel(file),
    })
    for (const err of result.errors || [])
      errors.push(`${rel(file)}: 模板编译失败 - ${err.message || err}`)
    sfcChecked += 1
  }
}

const pageCount = (pagesJson.pages || []).length
console.log(`油电记 · 静态体检`)
console.log(`- 页面注册: ${pageCount} 个`)
console.log(`- SFC 模板编译: ${sfcChecked} 个`)
console.log(`- import / 资源引用: ${uniqueFiles.length} 个文件`)

if (warnings.length > 0) {
  console.log('\n提醒:')
  for (const item of warnings)
    console.log(`  · ${item}`)
}
if (errors.length > 0) {
  console.error('\n发现错误:')
  for (const item of errors)
    console.error(`  ✗ ${item}`)
  process.exit(1)
}
console.log('\n✓ 全部通过')
