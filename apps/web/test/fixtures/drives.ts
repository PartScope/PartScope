// Deliberately synthetic. These records exercise fit branches absent in the installed set.
import type { DriveInfo } from '@partscope/fit/types'
import { sku } from './hardware.ts'
const drive = (id: string, info: DriveInfo) => sku(4, id, info)
const m2 = { form: 'M.2', format: 2280, length: 80, gen: 4 }
export const testDrives = [
  drive('mock-m2-sata', { ...m2, sata: true, gen: 0 }),
  drive('mock-m2-tall', { ...m2, heatsink: true }),
  drive('mock-sata', { form: 'SATA', sata: true, bus: 'SATA' }),
]
