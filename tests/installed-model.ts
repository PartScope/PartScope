import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { libraryRoot } from '@partscope/store'
import type { AssemblyAsset, HardwareProduct } from '@partscope/fit/types'
import { required } from './assertions.ts'

// Each test pins a package version. Read that version even if a newer release is active.
function folder(name: string) {
  return join(libraryRoot(), name.startsWith('aic/') ? 'local' : 'public', name)
}
export function viewer(name: string): AssemblyAsset {
  return JSON.parse(readFileSync(join(folder(name), 'viewer.json'), 'utf8'))
}
export function installedModel(name: string, views?: Map<string, AssemblyAsset>): HardwareProduct {
  const root = folder(name)
  const product: HardwareProduct = JSON.parse(readFileSync(join(root, 'product.json'), 'utf8'))
  if (views && existsSync(join(root, 'viewer.json'))) views.set(product.id, viewer(name))
  if (product.id === 'waterforce')
    product.recipe = JSON.parse(readFileSync(join(root, 'geometry', 'recipe.json'), 'utf8'))
  const rig: HardwareProduct['rig'] = JSON.parse(readFileSync(join(root, 'assembly.json'), 'utf8'))
  return { ...product, rig, _bundle: { version: required(name.split('/').at(-1)), source: name } }
}
