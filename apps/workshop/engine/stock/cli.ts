import type { WorkshopFlags, WorkshopOutput } from '../cli.ts'
import type { StockScope } from './tools.ts'
import type { Library } from '../library.ts'
import { toolsFor, history } from './tools.ts'
import { runStockAgent } from './agent.ts'
import { serveTools } from './mcp.ts'
import { readFileSync, writeFileSync } from 'node:fs'
import { need, safeId, Problem } from '../util.ts'
export async function runModelCLI(
  lib: Library,
  cmd: string,
  args: string[],
  v: WorkshopFlags,
  output: WorkshopOutput,
) {
  const scope: StockScope = {
    allowRemote: !v.offline,
    allowWrite: !v.readonly,
    allowBinding: !!v.bind,
    allowExtract: !!v.extract,
    project: v.project || '',
    allowedOwners: v.part ? [v.part] : undefined,
  }
  if (v.project) safeId(v.project)
  if (v.session) scope.session = safeId(v.session)
  if (scope.project && !v.part && v.rev != null)
    Object.assign(scope, {
      allowRecipe: !v.assemble,
      allowFactory: !!v.assemble,
      allowReference: !!v.references,
      allowCheckin: !!v.checkin,
      recipeRev: Number(v.rev),
    })
  if (cmd === 'models-mcp') return serveTools(lib, scope)
  if (cmd === 'model-agent') {
    need(args[0], '请指定器件任务。仅发送任务文字和允许的模型工具的结果。')
    return output(
      await runStockAgent(
        lib,
        {
          prompt: args.join(' '),
          project: v.project,
          owner: v.part,
          recipeRev: scope.recipeRev,
          assemble: scope.allowFactory,
          references: scope.allowReference,
          online: !v.offline,
          write: !v.readonly,
          bind: !!v.bind,
          extract: !!v.extract,
        },
        { session: scope.session },
      ),
    )
  }
  if (args[0] === 'log') return output(history(lib, safeId(args[1])))
  const host = toolsFor(lib, { ...scope, session: scope.session || 'cli' })
  if (!args[0] || args[0] === 'tools') return output(host.declarations)
  const name = 'model_' + args[0].replace(/^model_/, '')
  const input: unknown =
    args[1] === undefined
      ? {}
      : args[1].endsWith('.json')
        ? JSON.parse(readFileSync(args[1], 'utf8'))
        : args[1].startsWith('{')
          ? JSON.parse(args[1])
          : {
              model_samples: { q: args.slice(1).join(' ') },
              model_recipe: { id: args[1] },
              model_material_pairs: { id: args[1], other: args[2], match: v.match },
              model_sample_preview: { id: args[1], view: v.view || 'hero' },
              model_run_recipe: { id: args[1], rev: scope.recipeRev },
              model_search: { q: args.slice(1).join(' ') },
              model_info: { key: args[1] },
              model_preview: { key: args[1], view: v.view || 'sheet' },
              model_download: { candidate: args[1] },
              model_match: { owner: args[1] },
            }[name]
  const r = await host.invoke(name, input || {})
  if (!r.ok) throw new Problem(r.data.error, 422, r.data.code)
  if (r.png && v.out) writeFileSync(v.out, r.png, { flag: 'wx' })
  return output(r.data)
}
