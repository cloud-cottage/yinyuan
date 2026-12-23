/**
 * CARD 主库只读客户端（印源对外只读 API v1 的 authors 数据源）。
 *
 * 契约（2026-12-23 实测）：
 *   - 向 base_url 发 POST，JSON 体含三个键：`op` / `key` / `payload`
 *   - `op=getIndex`：payload = `{ include_biehao: true }`，回包 HTTP 200 且 `ok:true`、
 *     `count`、`rows[]`（每行 16 键）
 *   - `op=getPerson`：payload = `{ person_id }`，回包 HTTP 200 且 `ok:true`、`person`
 *
 * 凭据取法（按序）：
 *   1) `process.env.CARD_API_URL` 与 `process.env.CARD_API_KEY`（两者都有才用）
 *   2) 云库集合 `xiai_server_secrets` 文档 `_id='card_api'` 的 `base_url` / `key`
 *      —— 该集合敏感：key 永不进日志、永不进回包、永不进失败对象
 *
 * 纪律：
 *   - 所有失败都收成结构化结果 `{ ok:false, code }`（不抛裸异常、不含上游原文与 key）
 *   - 单请求超时 8 秒
 *   - 索引结果做实例级缓存（TTL 60 秒），**只缓存成功结果**
 *   - 提供测试注入缝 `setCardTransport(fn)`（注入时清掉索引缓存，便于离线自检）
 */
import { getDb } from './cloudbase.js'

/** 单请求超时（ms）。 */
export const CARD_TIMEOUT_MS = 8000

/** 索引结果实例级缓存 TTL（ms）。 */
export const CARD_INDEX_CACHE_TTL_MS = 60 * 1000

/** 凭据所在集合 / 文档（敏感集合：只读、不回显）。 */
export const CARD_SECRETS_COLLECTION = 'xiai_server_secrets'
export const CARD_SECRET_DOC_ID = 'card_api'

/** 注入式传输（null ＝ 用默认 fetch）。 */
let injectedTransport = null

/** 索引缓存（只存成功值）。 */
let indexCache = null

/**
 * 测试注入缝：传函数即替换传输层；传 null 恢复默认。
 * 注入时清索引缓存，避免命中注入前的成功结果。
 * @param {null|((req:{url:string,key:string,op:string,payload:object,timeoutMs:number}) =>
 *   Promise<{status:number, body:any}>)} fn
 */
export function setCardTransport(fn) {
  injectedTransport = typeof fn === 'function' ? fn : null
  indexCache = null
}

/** 清索引缓存（自检/诊断用）。 */
export function clearCardIndexCache() {
  indexCache = null
}

function envCreds() {
  const url = typeof process.env.CARD_API_URL === 'string' ? process.env.CARD_API_URL.trim() : ''
  const key = typeof process.env.CARD_API_KEY === 'string' ? process.env.CARD_API_KEY.trim() : ''
  if (url !== '' && key !== '') return { ok: true, url, key }
  return { ok: false }
}

async function dbCreds() {
  try {
    const db = getDb()
    const res = await db
      .collection(CARD_SECRETS_COLLECTION)
      .where({ _id: CARD_SECRET_DOC_ID })
      .limit(1)
      .get()
    const doc = Array.isArray(res && res.data) ? res.data[0] : null
    const url = doc && typeof doc.base_url === 'string' ? doc.base_url.trim() : ''
    const key = doc && typeof doc.key === 'string' ? doc.key.trim() : ''
    if (url !== '' && key !== '') return { ok: true, url, key }
    return { ok: false, code: 'NO_CREDENTIALS' }
  } catch (error) {
    // 不记录任何细节（可能含集合名/凭据上下文）；统一收成结构化失败
    return { ok: false, code: 'NO_CREDENTIALS' }
  }
}

async function resolveCreds() {
  const fromEnv = envCreds()
  if (fromEnv.ok) return fromEnv
  return dbCreds()
}

/** 默认传输：POST JSON，8 秒超时；失败由上层统一收口（此处可抛，上层捕获）。 */
async function defaultTransport({ url, key, op, payload, timeoutMs }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, key, payload }),
      signal: controller.signal
    })
    const text = await res.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch (error) {
      body = null
    }
    return { status: res.status, body }
  } finally {
    clearTimeout(timer)
  }
}

/** 给任意传输套 8 秒超时（注入传输也受同一预算约束）。 */
function withTimeout(promise, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve({ value })
      },
      (error) => {
        clearTimeout(timer)
        resolve({ error })
      }
    )
  })
}

async function callUpstream(op, payload) {
  const creds = await resolveCreds()
  if (!creds.ok) return { ok: false, code: 'NO_CREDENTIALS' }

  const transport = injectedTransport || defaultTransport
  const raced = await withTimeout(
    Promise.resolve().then(() =>
      transport({ url: creds.url, key: creds.key, op, payload, timeoutMs: CARD_TIMEOUT_MS })
    ),
    CARD_TIMEOUT_MS
  )
  if (raced.timedOut) return { ok: false, code: 'TIMEOUT' }
  if (raced.error) return { ok: false, code: 'TRANSPORT_ERROR' }

  const result = raced.value
  if (!result || typeof result.status !== 'number') return { ok: false, code: 'BAD_RESPONSE' }
  if (result.status < 200 || result.status >= 300) {
    return { ok: false, code: 'HTTP_ERROR', status: result.status }
  }
  const body = result.body
  if (!body || typeof body !== 'object') return { ok: false, code: 'BAD_RESPONSE' }
  if (body.ok !== true) return { ok: false, code: 'UPSTREAM_ERROR' }
  return { ok: true, body }
}

/**
 * 取 CARD 人物索引（`op=getIndex`, `include_biehao:true`）。
 * 成功：`{ ok:true, rows:Array, count:number }`
 * 失败：`{ ok:false, code }`（不含上游原文与 key）
 * 成功结果实例级缓存 60 秒；失败不缓存。
 */
export async function getCardIndex() {
  const now = Date.now()
  if (indexCache && now - indexCache.at >= 0 && now - indexCache.at < CARD_INDEX_CACHE_TTL_MS) {
    return indexCache.value
  }
  const upstream = await callUpstream('getIndex', { include_biehao: true })
  if (!upstream.ok) return upstream
  const body = upstream.body
  if (!Array.isArray(body.rows)) return { ok: false, code: 'BAD_RESPONSE' }
  const count = Number.isFinite(Number(body.count)) ? Number(body.count) : body.rows.length
  const value = { ok: true, rows: body.rows, count }
  indexCache = { at: Date.now(), value }
  return value
}

/**
 * 取单个 CARD 人物（`op=getPerson`）。
 * 成功：`{ ok:true, person:object }`
 * 失败：`{ ok:false, code }`（人物不存在时 code='NOT_FOUND'）
 */
export async function getCardPerson(personId) {
  const id = typeof personId === 'string' ? personId.trim() : ''
  if (id === '') return { ok: false, code: 'INVALID_ID' }
  const upstream = await callUpstream('getPerson', { person_id: id })
  if (!upstream.ok) return upstream
  const person = upstream.body.person
  if (!person || typeof person !== 'object' || Array.isArray(person)) {
    return { ok: false, code: 'NOT_FOUND' }
  }
  return { ok: true, person }
}
