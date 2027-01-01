import { fixedSlots } from '../../engine/skill-slots.ts'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { Library } from '../../engine/library.ts'
export const root = fileURLToPath(new URL('../../', import.meta.url))
import { workshopRoot } from '@partscope/store'
export const libraryPath = workshopRoot
export const library = () => {
  const base = libraryPath()
  if (!fs.existsSync(resolve(base, 'workshop.sqlite'))) throw Error('未找到工坊数据库 ' + base)
  return new Library(base)
}
export const readJSON = <T = unknown>(path: string): T =>
  JSON.parse(fs.readFileSync(path, 'utf8').replace(/^\ufeff/, ''))
export const slots = fixedSlots
export function getSlot(key: number | string) {
  const row = slots().find((s) => [s.id, s.dir, s.job, String(s.slot)].includes(String(key)))
  if (!row) throw Error('无此固定工位 ' + key)
  return { ...row, path: resolve(root, 'products', row.dir) }
}
export const save = (path: string, data: string | Uint8Array) => {
  fs.mkdirSync(dirname(resolve(path)), { recursive: true })
  fs.writeFileSync(path, data)
  return path
}
export const writeJSON = (path: string, v: unknown) => save(path, JSON.stringify(v, null, 2) + '\n')
export const output = (v: unknown) => console.log(JSON.stringify(v, null, 2))
type Names<S extends string> = S extends '' ? never : S extends `${infer A} ${infer B}` ? A | Names<B> : S
type Options<S extends string, F extends string> = Partial<
  Record<Names<S>, string> & Record<Names<F> | 'help', boolean>
>
export function args<S extends string = '', F extends string = ''>(
  strings?: S,
  flags?: F,
): [string[], Options<S, F>] {
  const options: Record<string, { type: 'string' | 'boolean' }> = {}
  for (const [names, type] of [
    [strings ?? '', 'string'],
    [(flags ?? '') + ' help', 'boolean'],
  ] as const)
    for (const k of names.split(/\s+/).filter(Boolean)) options[k] = { type }
  const { positionals, values } = parseArgs({ options, allowPositionals: true })
  return [positionals, values as Options<S, F>]
}
export function run<R>(f: () => R) {
  return Promise.resolve()
    .then(f)
    .catch((error: unknown) => {
      const e = error instanceof Error ? error : Error(String(error))
      console.error(process.env.PS_DEBUG ? e.stack : e.message)
      process.exitCode = 1
    })
}
