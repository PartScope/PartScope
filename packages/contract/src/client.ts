/** The wire contract does not import filesystem or renderer code. */
export const categories = [
  'board',
  'cpu',
  'gpu',
  'ram',
  'ssd',
  'fan',
  'psu',
  'chassis',
  'cooler',
  'bay',
  'aic',
  'support',
] as const
export const labels = [
  '主板',
  '处理器',
  '显卡',
  '内存',
  '固态硬盘',
  '散热风扇',
  '电源',
  '机箱',
  'CPU 散热器',
  '光驱扩展',
  '扩展卡',
  '显卡支架',
] as const
export const variants = ['workbench', 'assembly', 'glb', 'recipe'] as const
export type Category = (typeof categories)[number]
export type Adapter = (typeof variants)[number]
export type Scope = 'public' | 'local'
export type Release = {
  version: string
  adapter: Adapter
  size: number
  installed: string
  files: number
}
export type Package = {
  id: string
  name: string
  brand: string
  category: Category
  cover: string
  scope: Scope
  version: string
  state: 'enabled' | 'disabled' | 'removed'
  releases: Release[]
}
export type Catalog = {
  api: 1
  revision: number
  mode: 'static' | 'studio'
  products: Record<string, unknown>[]
}
export type Inventory = { revision: number; items: Package[] }
export const actions = ['enable', 'disable', 'switch', 'remove', 'restore'] as const
export type Action = (typeof actions)[number]
export const packageBase = (id: string, version: string) => './models/' + id + '/' + version + '/'
