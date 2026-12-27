#!/usr/bin/env node
/**
 * 构建 Host 入口：src/index.ts -> lib/index.js，src/bin.ts -> lib/bin.js。
 * 产物是 ESM，与现有 lib/index.js 保持一致；不打包 node 内置模块。
 */
import { build } from 'esbuild'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
mkdirSync(join(root, 'lib'), { recursive: true })

for (const [entry, outfile] of [
  ['src/index.ts', 'lib/index.js'],
  ['src/bin.ts', 'lib/bin.js'],
]) {
  await build({
    entryPoints: [join(root, entry)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22.19',
    outfile: join(root, outfile),
    logLevel: 'warning',
  })
  console.log(`✓ built ${outfile}`)
}
