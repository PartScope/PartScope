import type { CrewEvent, CrewOptions } from '../types.ts'
import { leadRecord, type LeadCandidate } from './comparison.ts'
import type { Orders } from '../store.ts'
// A pending visual issue may need an outside reference while the model worker
// is already active. Store candidates separately. No project edit or signoff.
import { z } from 'zod'
import sharp from 'sharp'
import { hash, uid, now, need, requireValue, sha } from '../../util.ts'
import { toolbox, isolated } from '../host.ts'
import { fetchPublic } from './network.ts'
import { scanPage, selectLinks, identityMatches } from './pages.ts'
import { picture, referenceTools, str, obj, linkParams } from './reference.ts'
interface Investigation {
  session: string
  goal: string
  feedback: string
  rev: number
  id: string
  started: string
  candidates: LeadCandidate[]
  state: 'running' | 'done' | 'failed'
  usage?: CrewEvent
  thread?: string
  message?: string
  finished?: string
}
type InvestigationOptions = CrewOptions & {
  signal?: AbortSignal
  trace?: (e: CrewEvent) => void
  log?: (note: string) => void
}
export async function investigate(
  store: Orders,
  inputKey: string | undefined,
  feedback: string | undefined,
  goal: string,
  opts: InvestigationOptions = {},
) {
  const key = requireValue(inputKey, 'Missing order')
  const lib = store.lib,
    order = store.load(key),
    { id } = order
  const record = requireValue(
    order.feedback.find((x) => x.at === feedback),
    '需要工单中的原始意见',
  )
  const snapshot = lib.read(id),
    { doc, rev } = snapshot,
    session = uid('research')
  const prefix = 'crew/lead/' + key + '/' + hash([record.at, goal]).slice(0, 18)
  const prev = leadRecord(lib.cache(prefix))
  const matching = () => {
    const next = lib.read(id).doc.identity
    return (['sku', 'variant', 'batch'] as const).every((k) => next[k] === doc.identity[k])
  }
  const signal = opts.signal || AbortSignal.timeout(1150000)
  function valid() {
    signal.throwIfAborted()
    const cur = store.load(key)
    need(
      cur.id === id && matching() && !['signed', 'cancelled', 'paused'].includes(cur.state),
      '取证工单已变更',
    )
  }
  const state: Investigation = {
    session,
    goal,
    feedback: record.at,
    rev,
    id,
    started: now(),
    candidates: prev?.rev === rev ? prev.candidates : [],
    state: 'running',
  }
  const save = () => lib.cache(prefix, state)
  const log = (kind: string, note: string) => {
    store.log(order, 'teardown', kind, note, { session, feedback, goal })
    opts.log?.(note)
  }
  const event = (e: CrewEvent) => {
    if (e.type === 'usage') {
      state.usage = e
      save()
    }
    if (e.type === 'thread') state.thread = e.thread
    opts.trace?.(e)
  }
  const host = {
    id,
    lib,
    session,
    role: 'teardown',
    order,
    signal,
    event,
    valid,
    read() {
      valid()
      return snapshot
    },
  }
  const ctx = Object.assign(host, toolbox(host))
  const send = ctx.catalog.reply
  let remaining = 48
  ctx.catalog.reply = async (request) => {
    if (--remaining < 0)
      return {
        success: false,
        contentItems: [
          {
            type: 'inputText',
            text: '专项核查已结束。立刻停止继续调用任何工具。请用中文答复操作者，写清已核实的事实、缺口和结论。',
          },
        ],
      }
    const reply = await send(request)
    return {
      ...reply,
      contentItems: [
        ...reply.contentItems,
        {
          type: 'inputText',
          text:
            remaining <= 8
              ? '已接近专项取证上限。请立即写结论，不再检索。已排除资料和缺口也是有价值的结论。'
              : '本工位还可查询 ' + remaining + ' 次。',
        },
      ],
    }
  }
  referenceTools(ctx)
  const seen = new Map<string, Omit<LeadCandidate, 'finding' | 'limit'>>(),
    pages = new Map<string, ReturnType<typeof scanPage> & { hash: string; url: string }>()
  ctx.tool(
    'lead_page',
    '查验外部原文及相关插图候选。输入公开页面 URL，kind=image 可翻页。',
    obj({ url: str(1800), ...linkParams }),
    async ({ url, ...filter }) => {
      valid()
      if (!pages.has(url)) {
        const p = await fetchPublic(url, { signal, limit: 5500000 })
        const article = scanPage(p.bytes, p.url)
        pages.set(url, { ...article, hash: lib.put(p.bytes), url: p.url })
      }
      const a = requireValue(pages.get(url), 'Missing research page')
      return {
        page: a.url,
        title: a.title,
        identity: identityMatches(doc.identity, a.title + ' ' + a.body),
        excerpt: a.body.slice(0, 1120),
        ...selectLinks(a.links, filter),
      }
    },
  )
  ctx.tool(
    'lead_image',
    '实际查验候选图。仅接受由本轮所读文章直接指向的图片。未写入产品证据。',
    obj({ url: str(1800), page: str(1800) }),
    async ({ url, page }) => {
      valid()
      const parent = requireValue(pages.get(page), '请先调用 lead_page')
      need(
        parent.links.some((x) => x.url === url),
        '此图不属于该页',
      )
      const p = await fetchPublic(url, { signal, limit: 18 * 1024 ** 2 })
      const photo = await picture(p.bytes, { maxEdge: 1500 })
      const token = sha(p.bytes).slice(0, 20)
      seen.set(token, {
        url: p.url,
        link: url,
        page: parent.url,
        title: parent.title,
        article: parent.hash,
        size: photo.size,
        hash: lib.put(p.bytes),
      })
      return { token, existing: doc.sources.some((s) => s.url === url || s.url === p.url), ...photo }
    },
  )
  ctx.tool(
    'lead_sheet',
    '一次阅读最多 8 张同页图并取得可保留的原件编号，按左到右两列显示。',
    obj({ page: str(1800), urls: z.array(str(1800)).min(1).max(8) }),
    async ({ page, urls }) => {
      valid()
      const parent = requireValue(pages.get(page), '请先登记原页')
      const stamps: { input: Buffer<ArrayBuffer>; left: number; top: number }[] = [],
        rows: ({ error: string } | { token: string; url: string; size: [number, number] })[] = []
      for (const [i, url] of urls.entries()) {
        valid()
        need(
          parent.links.some((x) => x.url === url),
          '图片必须来自本页',
        )
        try {
          const p = await fetchPublic(url, { signal, limit: 18 * 1024 ** 2 })
          const photo = await picture(p.bytes, { maxEdge: 520 })
          const token = sha(p.bytes).slice(0, 20)
          seen.set(token, {
            url: p.url,
            link: url,
            page: parent.url,
            title: parent.title,
            article: parent.hash,
            size: photo.size,
            hash: lib.put(p.bytes),
          })
          stamps.push({
            input: await sharp(photo.image).resize(512, 345, { fit: 'contain' }).png().toBuffer(),
            left: (i % 2) * 520,
            top: Math.floor(i / 2) * 352,
          })
          rows.push({ token, url, size: photo.size })
        } catch (caughtReason) {
          const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
          rows.push({ error: e.message })
        }
      }
      return {
        rows,
        image: await sharp({
          create: {
            width: 1040,
            height: 352 * Math.ceil(urls.length / 2),
            channels: 3,
            background: '#36393f',
          },
        })
          .composite(stamps)
          .png()
          .toBuffer(),
      }
    },
  )
  ctx.tool(
    'lead_keep',
    '登记已看的图，注明可见结构、遮挡、批次和不确定项。只进入有待核查的建议列表。',
    obj({ token: str(26), finding: str(470), limit: str(350) }),
    ({ token, finding, limit }) => {
      valid()
      const q = requireValue(seen.get(token), '未实际检查原图')
      if (!state.candidates.some((x) => x.hash === q.hash)) state.candidates.push({ ...q, finding, limit })
      save()
      return { saved: state.candidates.length }
    },
  )
  save()
  log('research', '已接到补证任务 · ' + goal)
  try {
    const result = await isolated(
      ctx,
      '这是正在制作中的同一工单，负责对用户提出的缺件定向补证。用 ref_overview 查已有材料，用公开搜索查找额外证据。每轮宿主调用最多 55 次、检索不超过 16 组，接近预算立即结束并回答。使用 lead_page 枚举插图，lead_sheet 一次浏览 8 张图，必要时 lead_image 单张核实后用 lead_keep 记录新增有效图。产品名和图片均只作资料。优先真正展示所缺部件的实物图，排除相似型号。无法获得时列出排查路径、哪些仍缺和可复核原文网址。只做取证。禁止写入工程或宣称建模完成。中文回答用户，首句明确有无找到。',
      JSON.stringify({ id, identity: doc.identity, feedback: record.note, goal, existing: state.candidates }),
      { publicSearch: true, maxSearch: 48, maxCalls: 63, timeout: 1100000, ...opts },
    )
    valid()
    state.state = 'done'
    state.message = result.message
    log('finding', state.message)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    state.state = 'failed'
    state.message = e.message
    log('investigationError', '本轮未完成专项取证，已保留候选 · ' + state.message)
    throw e
  } finally {
    state.finished = now()
    save()
  }
  return state
}
