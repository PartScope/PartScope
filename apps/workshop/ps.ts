#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { newProject, summary } from './engine/project.ts'
import { Library, defaultBase } from './engine/library.ts'
import { intake, seed } from './engine/queue.ts'
import { specimen } from './fixtures/sample.ts'
import { type Probe, runAstra, extractWithAI, requested } from './engine/astra.ts'
import { work, help, parseWorkshopArgs } from './engine/cli.ts'
import { verifyAll, backup, recover } from './engine/archive.ts'
import { need, requireValue, Problem, explain, root } from './engine/util.ts'
const output = (x: unknown) =>
  process.stdout.write((typeof x === 'string' ? x : JSON.stringify(x, null, 2)) + '\n')
const {
  values: v,
  positionals: [cmd, ...args],
} = parseWorkshopArgs()
let lib: Library | undefined
try {
  if (!cmd || ['help', '-h', '--help'].includes(cmd)) output(help)
  else if (cmd === 'restore-library') {
    need(args[0] && args[1], '恢复需要备份路径和新的空目录')
    output(recover(args[0], args[1]))
  } else if (cmd === 'doctor') {
    lib = new Library(v.lib)
    const info = {
      node: process.version,
      base: v.lib || defaultBase(),
      workshop: existsSync(join(root, 'web/index.html')),
      viewer: existsSync(join(root, 'player-dist/index.html')),
      hdr: existsSync(join(root, 'web/world/studio.hdr')),
      sqlite: 'ok',
      projects: lib.ids().length,
    }
    let ai: Probe | { requested: string; available: false; message: string } | undefined
    if (v.ai)
      try {
        ai = await runAstra()
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
        ai = { requested, available: false, message: e.message }
      }
    output({ ...info, ai })
  } else {
    const library = new Library(v.lib)
    lib = library
    const id = args[0]
    if (['models', 'model-agent', 'models-mcp'].includes(cmd)) {
      const { runModelCLI } = await import('./engine/stock/cli.ts')
      await runModelCLI(lib, cmd, args, v, output)
    } else if (cmd === 'factory') {
      const { archiveKit, materialize } = await import('./engine/production/intake.ts')
      const { status } = await import('./engine/production/flow.ts')
      if (['print', 'print-catalog'].includes(args[0] ?? ''))
        output(await (await import('./engine/production/lettering.ts')).runPrint(lib, args, v))
      else if (['ink-sources', 'ink-proof', 'ink-export'].includes(args[0] ?? ''))
        output(await (await import('./engine/production/transfer.ts')).transferCLI(lib, args, v))
      else if (args[0] === 'relief')
        output(
          await (
            await import('./engine/production/relief.ts')
          ).registerRelief(lib, args[1], args[2], Number(v.rev)),
        )
      else if (args[0] === 'review-finish')
        output(await (await import('./engine/production/finish-review.ts')).finishReview(args.slice(1), v))
      else if (args[0] === 'export-standard')
        output(
          await (
            await import('./engine/production/standards.ts')
          ).exportStandard(lib, args[1], args[2], v.out),
        )
      else if (args[0] === 'optics')
        output(
          await (await import('./engine/production/optics.ts')).readStudy(lib, args[1], Number(v.rev || 0)),
        )
      else if (args[0] === 'run') {
        const result = await (await import('./engine/production/runs.ts')).runPacket(lib, args[1], v)
        output(result)
        if (result.failed) process.exitCode = 1
        else if (result.waiting) process.exitCode = 2
      } else if (args[0] === 'runs') output((await import('./engine/production/runs.ts')).overview(lib))
      else if (args[0] === 'intake')
        output(await archiveKit(lib, args[1], Number(v.rev || 0), { offline: v.offline }))
      else if (args[0] === 'measure')
        output(materialize(JSON.parse(readFileSync(requireValue(args[1], '请指定测量文件'), 'utf8'))))
      else if (args[1]) output(await (await import('./engine/production/kit.ts')).kitCLI(lib, args, v))
      else output(status(lib, requireValue(v.project || args[0], '请指定工程编号')))
    } else if (cmd === 'samples') {
      const { samplesCLI } = await import('./engine/samples/api.ts')
      await samplesCLI(lib, args, v, output)
    } else if (cmd === 'live') {
      const { liveSnapshot, beginStream, liveFrame, endStream, compactStatus } =
        await import('./engine/live.ts')
      const [project, op, file, ...caption] = args
      need(project, '请指定工程编号')
      const label = caption.join(' ')
      if (!op || op === 'status') output(compactStatus(liveSnapshot(lib, project)))
      else if (op === 'start')
        output(compactStatus(beginStream(lib, project, [file, ...caption].filter(Boolean).join(' '))))
      else if (op === 'finish' || op === 'fail')
        output(
          compactStatus(
            endStream(
              lib,
              project,
              requireValue(v.session, '请指定 --session'),
              op === 'fail',
              [file, ...caption].filter(Boolean).join(' '),
            ),
          ),
        )
      else if (op === 'frame') {
        const { readFileSync } = await import('node:fs')
        need(file, '请指定预览文件')
        const ticket = v.session || beginStream(lib, project, label).job
        try {
          const step = await liveFrame(lib, project, ticket, readFileSync(file), { label })
          output(compactStatus(v.session ? step : endStream(lib, project, ticket, false, label)))
        } catch (e) {
          if (!v.session)
            try {
              endStream(lib, project, ticket, true)
            } catch {}
          throw e
        }
      } else throw new Problem('live 可用 status、start、frame、finish 或 fail')
    } else if (cmd === 'init') {
      const r = await seed(lib)
      const trial = await specimen(lib)
      output({ new: r, fixture: trial.doc.id })
    } else if (cmd === 'create')
      output(
        await newProject(lib, {
          id,
          category: requireValue(args[1], '请指定品类'),
          identity: { name: args[2] },
        }),
      )
    else if (cmd === 'list') output(lib.ids().map((k) => summary(library, k)))
    else if (cmd === 'backup') {
      need(args[0], '请指定备份目标路径')
      output(backup(lib, args[0]))
    } else if (cmd === 'verify' && !id) {
      const { digests: _digests, ...info } = verifyAll(lib)
      output(info)
    } else if (cmd === 'collect') {
      const ids = v.all ? lib.ids() : [requireValue(id, '请指定工程编号')]
      for (const k of ids) {
        const tasks = await intake(lib, k, { force: v.force })
        output({ id: k, tasks })
        if (tasks.some((r) => r.state === 'failed')) process.exitCode = 2
      }
    } else if (cmd === 'ai') {
      need(id, '请指定工程编号')
      const rev = v.rev ? +v.rev : lib.read(id).rev
      output(
        (
          await extractWithAI(lib, id, {
            source: args[1],
            rev,
            page: Number(v.page) || 1,
            consent: v.consent,
          })
        ).message,
      )
    } else await work(lib, cmd, args, v, output)
  }
} catch (caughtReason) {
  const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
  const err = explain(e)
  output({ code: err.code, status: err.status, message: err.message })
  if (!(e instanceof Problem) && e.name !== 'ZodError') process.stderr.write(e.message + '\n')
  process.exitCode = 1
} finally {
  lib?.close()
}
