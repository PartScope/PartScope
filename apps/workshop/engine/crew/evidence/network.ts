// Public, credential-free evidence only. A redirect is a new request. Its
// authority and every returned address must pass the checks again.
// IANA special-purpose registries:
// https://www.iana.org/assignments/iana-ipv4-special-registry/
// https://www.iana.org/assignments/iana-ipv6-special-registry/
import type { IncomingMessage, IncomingHttpHeaders } from 'node:http'
import type { Readable } from 'node:stream'
import { z } from 'zod'
const dnsReply = z.object({
  Status: z.number(),
  TC: z.boolean().optional(),
  Question: z.array(z.object({ type: z.number(), name: z.string() })).length(1),
  Answer: z.array(z.object({ type: z.number(), data: z.string() })).optional(),
})
import { BlockList, isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import { request, type RequestOptions } from 'node:https'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { Transform, Writable } from 'node:stream'
import { need, Problem } from '../../util.ts'
import { policy } from '../../../rules/contract.ts'
const blocked = new BlockList(),
  globalV6 = new BlockList()
for (const cidr of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.31.196.0/24',
  '192.52.193.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '192.175.48.0/24',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  '2620:4f:8000::/48',
  '3fff::/20',
]) {
  const [addr = '', bits] = cidr.split('/')
  blocked.addSubnet(addr, Number(bits), addr.includes(':') ? 'ipv6' : 'ipv4')
}
globalV6.addSubnet('2000::', 3, 'ipv6')
export function publicAddress(address: string) {
  if (typeof address !== 'string' || address.includes('%')) return false
  const family = isIP(address)
  if (family === 4) return !blocked.check(address, 'ipv4')
  return family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
}
const privateSuffix =
  /(?:^|\.)(?:local|lan|localhost|internal|test|invalid|onion|arpa|example|home|corp|private|localdomain|intranet|alt)$/
const secret =
  /(?:secret|authorization|password|passw|token|cookie|oauth|apikey|accesskey|accessid|keypairid|authkey|credential|signature|session|xamz|xgoog|bearer|signedurl|^auth$|^pass$|^sig$|^key$|^jwt$|^sid$|^xsrf$|^csrf$|^code$|^ticket$)/i
export function publicURL(input: string | URL, base?: string | URL) {
  need(
    // oxlint-disable-next-line no-control-regex -- Do not accept control characters in public documentation URLs or query values.
    typeof input === 'string' && input.length <= 1800 && !/[\x00-\x20\x7f\\]/.test(input),
    '请提供没有空白或控制符的公开 HTTPS 链接',
  )
  let u: URL
  try {
    u = new URL(input, base)
  } catch {
    throw new Problem('证据链接格式无效')
  }
  const h = u.hostname
  need(
    u.href.length <= 1800 && u.protocol === 'https:' && !u.port && !u.username && !u.password,
    '只接受无身份信息的标准 HTTPS 公开链接',
  )
  need(
    h.length <= 253 &&
      h.includes('.') &&
      !isIP(h) &&
      !privateSuffix.test(h) &&
      h.split('.').every((x) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)) &&
      /^[a-z]/.test(h.split('.').at(-1) ?? ''),
    '证据必须使用公开站点的完整域名',
  )
  let path: string
  try {
    path = decodeURIComponent(u.pathname)
  } catch {
    throw new Problem('无法核对链接的路径')
  }
  need(
    !/[\0\r\n\\]|(?:^|\/)(?:login|signin|sign-in|oauth|logout|userauth|private|session|account|captcha|register|auth|tokens?|admin)(?:\/|$|\.)|(?:^|\/)\.[^./]/i.test(
      path,
    ),
    '不读取账号、受限或非公开资源',
  )
  for (const [key, value] of u.searchParams) {
    need(
      !secret.test(key.replace(/[^a-z0-9]/gi, '')) &&
        // oxlint-disable-next-line no-control-regex -- Do not accept control characters in public documentation URLs or query values.
        !/[\x00-\x1f]|(?:^|[?&;])(?:access_token|api_key|sig|password|auth)=|^Bearer\s|^eyJ[^.]+\.[^.]+\./i.test(
          value,
        ),
      '请使用不含令牌、授权或会话的固定公开链接',
    )
  }
  u.hash = ''
  return u
}
const maxBody = policy.maxSourceMiB * 1024 * 1024
function cut(limit: number) {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _: unknown, cb) {
      seen += chunk.length
      if (seen > limit) cb(new Problem('归档资源超出大小限制'))
      else cb(null, chunk)
    },
  })
}
export async function boundedBody(
  res: Readable & { headers: IncomingHttpHeaders },
  limit: number,
  signal: AbortSignal,
) {
  const codec = String(res.headers['content-encoding'] || 'identity')
    .toLowerCase()
    .trim()
  const decoder = new Map([
    ['gzip', createGunzip],
    ['deflate', createInflate],
    ['br', createBrotliDecompress],
  ]).get(codec)
  need(codec === 'identity' || decoder, '不支持此编码的公开资料')
  need(
    !res.headers['content-length'] || Number(res.headers['content-length']) <= limit,
    '归档资源超出大小限制',
  )
  const chunks: Buffer[] = []
  const dest = new Writable({
    write(b: Buffer, _: unknown, cb) {
      chunks.push(b)
      cb()
    },
  })
  if (decoder) await pipeline(res, cut(limit), decoder(), cut(limit), dest, { signal })
  else await pipeline(res, cut(limit), dest, { signal })
  return Buffer.concat(chunks)
}
// The lookup result is closed over, not re-resolved by the connection.
// No inherited agent, authentication, cookies, proxy headers or redirects.
function getAt(u: URL, address: string, signal: AbortSignal, accept: string) {
  const family = isIP(address)
  need(publicAddress(address), '目标域名未解析到可用的公开地址')
  return new Promise<IncomingMessage>((ok, fail) => {
    const options: RequestOptions & { autoSelectFamily: false } = {
      agent: false,
      method: 'GET',
      servername: u.hostname,
      rejectUnauthorized: true,
      family,
      autoSelectFamily: false,
      signal,
      maxHeaderSize: 32768,
      lookup: (_: unknown, opt, done) =>
        opt.all
          ? done(null, [
              {
                address,
                family,
              },
            ])
          : done(null, address, family),
      headers: {
        Accept: accept,
        'Accept-Encoding': 'identity',
        'User-Agent': 'PartScope-Evidence/1.0 (public product documentation)',
      },
    }
    const req = request(u, options, ok)
    req.on('error', fail)
    req.end()
  })
}
const timed = (signal: AbortSignal | undefined, ms: number) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)
function pending<T>(promise: Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<T>((ok, fail) => {
    const abort = () => fail(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    promise.then(ok, fail).finally(() => signal.removeEventListener('abort', abort))
  })
}
// Clash and other local resolvers may represent a public name by synthetic
// RFC 2544 addresses. Never connect to those. Ask a fixed, authenticated,
// public DNS service for the *hostname only*, never a path or query string.
// https://developers.google.com/speed/public-dns/docs/doh/json
// https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/
const synthetic = (addr: string) => /^198\.1[89]\./.test(addr) && isIP(addr) === 4
async function resolvePublicName(host: string, signal: AbortSignal) {
  for (const [base, ip] of [
    ['https://dns.google/resolve', '8.8.8.8'],
    ['https://cloudflare-dns.com/dns-query', '1.1.1.1'],
  ] as const) {
    const target = new URL(base)
    target.searchParams.set('name', host)
    target.searchParams.set('type', 'A')
    const stop = timed(signal, 6000)
    let packet: z.infer<typeof dnsReply>, response: IncomingMessage | undefined
    try {
      response = await getAt(target, ip, stop, 'application/dns-json')
      if (response.statusCode !== 200) continue
      packet = dnsReply.parse(JSON.parse((await boundedBody(response, 65536, stop)).toString('utf8')))
    } catch {
      signal.throwIfAborted()
      continue
    } finally {
      response?.destroy()
    }
    need(
      packet.Status === 0 &&
        !packet.TC &&
        packet.Question?.length === 1 &&
        packet.Question[0]?.type === 1 &&
        packet.Question[0].name?.toLowerCase().replace(/\.$/, '') === host,
      '未核实公开 DNS 结果',
    )
    return (packet.Answer || []).filter((a) => a.type === 1).map((a) => a.data)
  }
  throw new Problem('系统只返回代理占位地址，公开 DNS 暂不可用。未连接保留地址。')
}
export async function addressesOf(
  host: string,
  signal: AbortSignal,
  local: (host: string, options: { all: true; verbatim: true }) => Promise<{ address: string }[]> = lookup,
  publicDNS = resolvePublicName,
) {
  const list = await pending(local(host, { all: true, verbatim: true }), signal)
  let addresses = list.map((x) => x.address)
  if (addresses.length && addresses.every(synthetic)) addresses = await publicDNS(host, signal)
  need(addresses.length && addresses.every(publicAddress), '域名含非公网、保留或无法核验的地址')
  return [...new Set(addresses)].sort((a, b) => isIP(a) - isIP(b))
}
const accept =
  'text/html,application/pdf,image/png,image/jpeg,image/webp,image/avif,image/tiff,text/plain,application/octet-stream,application/zip;q=0.7'
// The injectable interfaces are process-local test seams only. Tool inputs
// never supply a resolver, transport, headers, CA, port or lower-level data.
export function publicReader({ lookupIP = addressesOf, open = getAt } = {}) {
  return async (
    url: string,
    { signal: parent, limit = maxBody }: { signal?: AbortSignal; limit?: number } = {},
  ) => {
    const chain: string[] = [],
      signal = timed(parent, 45000)
    let u = publicURL(url)
    try {
      for (let hop = 0; hop <= 4; hop++) {
        signal.throwIfAborted()
        need(!chain.includes(u.href), '公开链接存在重定向循环')
        chain.push(u.href)
        const addresses = await lookupIP(u.hostname, signal)
        need(addresses.length && addresses.every(publicAddress), '拒绝连接非公网地址')
        let res: IncomingMessage | undefined
        for (const address of addresses.slice(0, 3)) {
          signal.throwIfAborted()
          try {
            res = await open(u, address, timed(signal, 30000), accept)
            break
          } catch (e) {
            if (
              !['ETIMEDOUT', 'EHOSTUNREACH', 'ECONNREFUSED', 'ENETUNREACH'].includes(
                String(e != null && typeof e === 'object' && 'code' in e ? e.code : undefined),
              )
            )
              throw e
          }
        }
        need(res, '公开站点无法连接')
        try {
          if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0)) {
            need(res.headers.location && hop < 4, '公开资料跳转次数过多或缺少地址')
            u = publicURL(res.headers.location, u)
            continue
          }
          need(res.statusCode === 200, '来源返回 HTTP ' + res.statusCode + '，保留缺口，请另找公开来源')
          need(
            !res.headers['www-authenticate'] && !res.headers['content-range'],
            '受限访问或不完整响应，不能归档',
          )
          const [type = ''] = String(res.headers['content-type'] || '').split(';')
          const mime = type.toLowerCase().trim()
          need(
            !/javascript|svg|executable|x-msdownload|x-sh|wasm|video\/|audio\//i.test(mime),
            '该资源类型不能用作证据',
          )
          const cap = Math.min(
            maxBody,
            limit,
            /^(?:text\/|application\/(?:json|xhtml|xml))/.test(mime) ? 12 * 1024 * 1024 : maxBody,
          )
          const bytes = await boundedBody(res, cap, signal)
          need(bytes.length, '公开资料为空')
          return { bytes, url: u.href, mime, chain }
        } finally {
          res.destroy()
        }
      }
      throw new Problem('No response from the public source')
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      parent?.throwIfAborted()
      if (e instanceof Problem) throw e
      throw new Problem(
        signal.aborted || e.name === 'TimeoutError' || e.name === 'AbortError'
          ? '采集超时，未归档'
          : '无法核验公开来源的地址、证书或响应，请检查站点后重试',
        502,
      )
    }
  }
}
export const fetchPublic = publicReader()
