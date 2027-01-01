import type { Library } from './library.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
// Per-library opt-out. Legacy orders, proofs, snapshots and GLBs remain
// readable. A server restart or a stale browser cannot resume consumption.
export const skillOnly = (lib: Library) => !!lib?.base && existsSync(join(lib.base, '.partscope-skill-only'))
export const archiveNotice =
  '该资料库已切换到 PartScope 建模 Skill。旧队列仅供查阅，请在新的 Codex 对话中使用 $partscope-modeling。'
