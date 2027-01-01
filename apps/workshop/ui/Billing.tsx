import { $t } from '@partscope/i18n'
import { useEffect, useState } from 'react'
import { post } from './api'
import { Note } from './common'
type BillingInfo = { billing?: string; error?: string }
const captions: Record<string, string> = {
  chatgpt: '已通过 ChatGPT 登录。新推理计入当前套餐的用量或点数，并行任务会累计。',
  api: '已通过 API Key 登录。新推理由 API 账户单独计费。',
  none: '尚未登录 Codex。请先确认使用 ChatGPT 账户或 API Key。',
  unknown: '当前连接的计费方式未核实。可用 codex login status 检查登录方式。',
}
export function Billing({ result, probe = false }: { result?: BillingInfo | null; probe?: boolean }) {
  const [remote, set] = useState<BillingInfo | null>(null)
  useEffect(() => {
    if (!probe) return
    let alive = true
    post<BillingInfo>('probe')
      .then((r) => {
        if (alive) set(r)
      })
      .catch(() => {
        if (alive) set({ billing: 'unknown' })
      })
    return () => {
      alive = false
    }
  }, [probe])
  const row = result || remote
  if (!row || row.error) return null
  return (
    <Note type={row.billing === 'chatgpt' ? 'ok' : 'warn'}>
      {$t(captions[row.billing ?? 'unknown'] || captions.unknown)}
    </Note>
  )
}
