import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import ipaddr from 'ipaddr.js'
import { Agent as Dispatcher } from 'undici'

export class AiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function providerUrl(value: string, allowedHosts: string) {
  let url: URL
  try { url = new URL(value) } catch {
    throw new AiError(400, 'url', '请输入完整的 HTTPS API Base URL。')
  }
  const host = url.hostname
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash ||
      value.includes('?') || value.includes('#') || !host.includes('.') || isIP(host)) {
    throw new AiError(400, 'host', '请使用标准端口的公网 HTTPS 域名，不要填写 IP、账号密码、查询参数或片段。')
  }
  if (allowedHosts.trim() && !allowedHosts.split(',').some((entry) => entry.trim().toLowerCase() === host)) {
    throw new AiError(400, 'host', '服务器启用了 AI 域名白名单，该域名不在其中。')
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export function isPublicAddress(value: string) {
  const address = ipaddr.parse(value)
  if (address.range() !== 'unicast') return false
  return address.kind() === 'ipv4' || /^[23]/i.test(address.toNormalizedString())
}

export async function pinnedTransport(endpoint: string, signal: AbortSignal) {
  const host = new URL(endpoint).hostname
  const addresses = await Promise.race([
    lookup(host, { all: true }).catch(() => []),
    delay(8000, [], { signal, ref: false }),
  ])
  signal.throwIfAborted()
  if (!addresses.length) throw new AiError(502, 'dns_unavailable', '暂时无法解析 AI 提供商域名。请检查 API 地址和错题本服务器的 DNS。')
  if (!addresses.every(({ address }) => isPublicAddress(address))) {
    throw new AiError(400, 'dns', 'AI 域名未解析到允许的公网地址。')
  }
  const dispatcher = new Dispatcher({ connect: {
    lookup(hostname, options, callback) {
      const available = hostname === host ? addresses.filter(({ family }) => !options.family || family === options.family) : []
      const first = available[0]
      if (!first) return callback(new Error('AI host resolution rejected.'), '', 0)
      if (options.all) return callback(null, available)
      callback(null, first.address, first.family)
    },
  } })
  const fetcher: typeof fetch = (input, init) => {
    const request = new Request(input, init)
    if (request.url !== endpoint || request.method !== 'POST') {
      throw new AiError(400, 'destination', 'AI 请求的地址或方法不受支持。')
    }
    return fetch(request, { dispatcher, redirect: 'manual', signal } as RequestInit)
  }
  return { fetcher, dispose: () => dispatcher.destroy() }
}
