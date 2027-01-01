import { parseArgs } from 'node:util'
import type { BoardMap, BoardPin, BoardPart } from './project-types.ts'
import type { Library } from './library.ts'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { need, requireValue, Problem } from './util.ts'
import { sourceOf, edit, snapshot } from './project.ts'
import { readBoard } from './board.ts'
import { extractBoardPack } from './cadpack.ts'
import { orderPack } from './workorder.ts'
import { publish, verifyVersion, buildZip, switchVersion } from './publish.ts'
export const parseWorkshopArgs = () =>
  parseArgs({
    allowPositionals: true,
    strict: true,
    options: {
      lib: { type: 'string' },
      all: { type: 'boolean' },
      ai: { type: 'boolean' },
      force: { type: 'boolean' },
      consent: { type: 'boolean' },
      strict: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      page: { type: 'string' },
      json: { type: 'boolean' },
      owner: { type: 'string' },
      role: { type: 'string' },
      origin: { type: 'string' },
      view: { type: 'string' },
      batch: { type: 'string' },
      category: { type: 'string' },
      report: { type: 'string' },
      rev: { type: 'string' },
      pcb: { type: 'string' },
      revision: { type: 'string' },
      match: { type: 'string' },
      net: { type: 'string' },
      ref: { type: 'string' },
      out: { type: 'string' },
      url: { type: 'string' },
      workers: { type: 'string' },
      expected: { type: 'string' },
      references: { type: 'boolean' },
      assemble: { type: 'boolean' },
      checkin: { type: 'boolean' },
      offline: { type: 'boolean' },
      extract: { type: 'boolean' },
      readonly: { type: 'boolean' },
      bind: { type: 'boolean' },
      session: { type: 'string' },
      project: { type: 'string' },
      part: { type: 'string' },
    },
  })
export type WorkshopFlags = ReturnType<typeof parseWorkshopArgs>['values']
export type WorkshopOutput = (value: unknown) => void
export const help =
  'PartScope Workshop / node ps.ts <命令> [--lib 目录]\n' +
  [
    'doctor [--ai]                         检查工具与可选模型，不发送资料',
    'init                                  载入目录和校验夹具，不下载外部资料',
    'list                                  列出项目',
    'samples list [检索文字] [--category ssd]   按配方、主控和颗粒筛选',
    'samples pairs [ID] [ID]                 按主控、封装或介质代际对照已核实的样品',
    'samples inspect ID / status ID            核对型号、资料、构建版本和装配检查',
    'samples view ID --out 图.png              软件渲染几何校样，可选 --view top',
    'samples glb ID --out 零件.glb             导出带独立实体和 PBR 贴图的 GLB',
    'samples verify --all --strict             校验全部配方并检查干涉',
    'samples preview ID                        连续生成工坊预览，不替换检入模型',
    'samples checkin ID [--rev 1]              检入待复核装配。可用 --all 跳过独立工程',
    'models tools                          列出 Agent 可调用的模型工具与 JSON Schema',
    'models search "C_0402"                搜索本地和公开模型索引，其他工具同名调用',
    'models preview KEY --out 预览.png      生成四视图，支持已入库版本或当前暂存票据',
    'models-mcp                            使用 MCP stdio 接入 Agent。可选 --offline --readonly',
    'model-agent "任务内容"                 调用 Astra 使用公共库工具。可选 --project ID --part 编号 --bind',
    'create ID 类别 "完整型号"              board / cpu / ram / ssd / fan / gpu',
    'check ID [--json] [--strict]          查看阻断项，严格模式未过返回 2',
    'history ID                            查看项目修订',
    'collect ID | collect --all            批量采集已登记链接，可加 --force',
    'source ID 文件 --origin "取得说明"     可选 --role --owner --view --url --pcb --revision',
    'source ID 文件 --origin 实测 --report nvme --batch A  检测报告支持 spd、nvme 和 mp',
    'board 文件 [--ref 位号] [--net 网名]    独立读取，兼容单份明文点位压缩包',
    'board-project ID [来源编号]            在项目中定位点位图，也可用 --ref --net',
    'ai ID 来源编号 --page 1 --consent       仅对所选图或指定页提取，结果须复核',
    'bom ID 零件.csv                         按模板追加零件',
    'model ID 模型.glb                       读取并校验候选模型',
    'profile ID 板型.json                    关联并校验 BoardUX 交互定义',
    'order ID --out 制作.zip                 包含私有制作信息与 Blender 制作桥',
    'revise ID 操作名 参数.json --rev 修订   通过统一接口修改，受并发校验保护',
    'release ID 1.0.0                       生成不可变版本，须已完成签核',
    'export ID 1.0.0 --out 展示.zip          导出已核验的版本',
    'verify [ID 1.0.0]                      验证整库或指定展示包',
    'activate ID 1.0.0                      校验后切换本机活动版，可用于回退',
    'backup 新目录                           创建私有工程备份，含原件及历史',
    'restore-library 备份目录 新目录          恢复到空目录，不覆盖现有库',
  ].join('\n')
function load(path: string, cap = 96) {
  need(path && statSync(path).size <= cap * 1024 ** 2, '缺少输入路径或文件过大')
  return readFileSync(path)
}
function persist(v: WorkshopFlags, buffer: Buffer, out: WorkshopOutput) {
  need(v.out, '需要 --out 指定新文件名')
  writeFileSync(v.out, buffer, { flag: 'wx' })
  out({ path: v.out, bytes: buffer.length })
}
function lookup(b: BoardMap, v: WorkshopFlags) {
  const r: Pick<BoardMap, 'format' | 'unit' | 'counts' | 'level' | 'bounds' | 'warnings'> & {
    part?: BoardPart
    endpoints?: (BoardPin & { ref: string; side: string })[]
    segments?: BoardMap['routes']
    vias?: BoardMap['vias']
  } = {
    format: b.format,
    unit: b.unit,
    counts: b.counts,
    level: b.level,
    bounds: b.bounds,
    warnings: b.warnings,
  }
  if (v.ref) {
    r.part = requireValue(
      b.parts.find((p) => p.ref === v.ref),
      '未找到该位号',
    )
  }
  if (v.net) {
    r.endpoints = b.parts.flatMap((p) =>
      p.pins.filter((t) => t.net === v.net).map((t) => ({ ref: p.ref, side: p.side, ...t })),
    )
    r.segments = b.routes.filter((a) => a.net === v.net)
    r.vias = b.vias.filter((a) => a.net === v.net)
    need(r.endpoints.length || r.segments.length || r.vias.length, '查无同名网络')
  }
  return r
}
export async function work(lib: Library, cmd: string, args: string[], v: WorkshopFlags, out: WorkshopOutput) {
  const [id, file = '', path] = args
  need(id, '请指定项目编号或点位文件')
  if (cmd === 'board') {
    const bytes = load(id, 64),
      pack = extractBoardPack(bytes, { url: v.url })
    return out({ ...lookup(readBoard(pack?.body || bytes), v), container: pack?.container })
  }
  const { doc, rev } = lib.read(id)
  const lock = v.rev ? +v.rev : rev
  switch (cmd) {
    case 'check': {
      const { audit: a } = snapshot(lib, id)
      if (v.json) out(a)
      else
        out(
          a.stages
            .map(
              (s) =>
                s.label +
                '    ' +
                (s.count ? '待办 ' + s.count + ' · ' + s.first : '通过') +
                (s.warnings ? '  提醒 ' + s.warnings : ''),
            )
            .join('\n'),
        )
      if (v.strict && !a.ready) process.exitCode = 2
      return
    }
    case 'source': {
      const meta = {
        filename: basename(file),
        role: v.report ? 'report' : v.role,
        owner: v.owner,
        origin: v.origin,
        url: v.url,
        reportKind: v.report,
        batch: v.batch,
        boardNo: v.pcb,
        revision: v.revision,
        view: v.view,
      }
      const r = await edit(lib, id, 'source', { rev: lock, meta }, load(file, 64))
      return out({ rev: r.rev, id: r.target, message: r.message })
    }
    case 'profile':
    case 'model':
    case 'bom': {
      const r = await edit(
        lib,
        id,
        cmd === 'bom' ? 'bomCsv' : cmd,
        { rev: lock, filename: basename(file) },
        load(file),
      )
      return out({ rev: r.rev, message: r.message })
    }
    case 'revise': {
      need(v.rev && file && path, '请传递操作名、参数文件和 --rev')
      const change: unknown = JSON.parse(load(path, 20).toString('utf8'))
      need(change && typeof change === 'object' && !Array.isArray(change), '参数格式无效')
      const r = await edit(lib, id, file, { ...change, rev: lock })
      return out({ rev: r.rev, message: r.message })
    }
    case 'history':
      return out(lib.history(id))
    case 'order':
      return persist(v, orderPack(lib, id), out)
    case 'board-project':
      return out(lookup(lib.board(file ? sourceOf(doc, file) : doc.sources.find((s) => s.board)), v))
    case 'release':
      return out(await publish(lib, id, { rev: lock, version: file }))
    case 'verify':
      return out(verifyVersion(lib, id, file))
    case 'activate':
      return out(switchVersion(lib, id, { version: file, expected: lib.listVersions(id).active?.version }))
    case 'export':
      return persist(v, buildZip(lib, id, file), out)
    default:
      throw new Problem('命令无效。node ps.ts help 查看命令。')
  }
}
