/**
 * Refresh the bundle's connector entry before packing. No credentials or
 * network access are needed: model routes are registered at runtime through
 * DSH's pi-ai service, never by the bundle patch.
 */
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { syncPatch } from './src/host-patch.ts'

const target = join(dirname(fileURLToPath(import.meta.url)), 'cordis.patch.yml')
const result = syncPatch(target)
if (result.error) {
  console.error(`✗ 同步失败：${result.error}`)
  process.exitCode = 1
} else {
  console.log(`✓ cordis.patch.yml ${result.changed ? '已更新' : '已是最新'}（仅插件条目；模型由运行时 provider 接口注册）`)
}
