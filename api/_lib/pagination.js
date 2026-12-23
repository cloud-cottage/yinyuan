/**
 * 分页参数解析（印源对外只读 API v1）。
 *
 * 口径（三个分页端点一致）：
 *   - `limit`  缺省 50；超上限按上限**截断**（不报错）；0 合法（返回空 items）
 *   - `offset` 缺省 0；须 ≥ 0
 *   - 非「非负整数」的取值 ⇒ 400 INVALID_PARAM（**不静默兜底**，避免调用方误判）
 */
import { InvalidParamError } from './respond.js'

export const DEFAULT_LIMIT = 50
export const MAX_LIMIT = 200

/** 解析查询串：优先 `req.url`，兼容 `req.query`（Vercel 两种形态都存在过）。 */
export function getSearchParams(req) {
  const url = req && typeof req.url === 'string' ? req.url : ''
  const qIndex = url.indexOf('?')
  if (qIndex >= 0) return new URLSearchParams(url.slice(qIndex + 1))
  const rawQuery = req && req.query
  if (rawQuery && typeof rawQuery === 'object') {
    const pairs = new URLSearchParams()
    for (const [k, v] of Object.entries(rawQuery)) {
      if (v === undefined || v === null) continue
      pairs.set(k, Array.isArray(v) ? String(v[0]) : String(v))
    }
    return pairs
  }
  return new URLSearchParams('')
}

function parseNonNegativeInteger(raw, name) {
  if (raw === null || raw === undefined || raw === '') return null
  if (!/^\d+$/.test(String(raw).trim())) {
    throw new InvalidParamError(`参数 ${name} 必须是非负整数。`)
  }
  const n = Number(String(raw).trim())
  if (!Number.isSafeInteger(n)) throw new InvalidParamError(`参数 ${name} 超出可用范围。`)
  return n
}

/**
 * @returns {{ limit:number, offset:number, limitTruncated:boolean }}
 */
export function parsePaging(req, options = {}) {
  const defaultLimit = options.defaultLimit === undefined ? DEFAULT_LIMIT : options.defaultLimit
  const maxLimit = options.maxLimit === undefined ? MAX_LIMIT : options.maxLimit
  const params = getSearchParams(req)

  const rawLimit = parseNonNegativeInteger(params.get('limit'), 'limit')
  const offset = parseNonNegativeInteger(params.get('offset'), 'offset') || 0

  let limit = rawLimit === null ? defaultLimit : rawLimit
  let limitTruncated = false
  if (limit > maxLimit) {
    limit = maxLimit
    limitTruncated = true
  }
  return { limit, offset, limitTruncated }
}

/* ── cursor 为主、offset 兼容的分页（新端点用；parsePaging 行为不变） ───── */

/** 不透明游标前缀（内部形态 `off:<数字>`；呼叫方不应解析其内容）。 */
export const CURSOR_PREFIX = 'off:'

/** 由偏移量编码游标（不透明串）。 */
export function encodeCursor(offset) {
  const n = Number(offset)
  const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  return `${CURSOR_PREFIX}${safe}`
}

/** 解码游标；解不出 ⇒ 抛 InvalidParamError（⇒ 400 INVALID_PARAM）。 */
export function decodeCursor(raw) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  const matched = /^off:(\d+)$/.exec(value)
  if (!matched) throw new InvalidParamError('分页游标无效。')
  const n = Number(matched[1])
  if (!Number.isSafeInteger(n)) throw new InvalidParamError('分页游标无效。')
  return n
}

/**
 * 集合端点分页解析（cursor 为主、offset 兼容）：
 *   - `limit` 缺省 50、上限 200（超上限截断不报错）、非负整数否则 400
 *   - `cursor` 不透明游标；与 `offset` 同时给 ⇒ 400 INVALID_PARAM
 *   - `offset` 保留兼容通道；缺省 0、须 ≥ 0
 *   - `with_total=1` ⇒ withTotal=true（其它非空取值 ⇒ 400）
 *   - `options.allowedParams` 给出时做严格查询参数白名单（未知参数 ⇒ 400）
 *
 * @returns {{ limit:number, offset:number, limitTruncated:boolean,
 *             cursorGiven:boolean, withTotal:boolean }}
 */
export function parseCollectionPaging(req, options = {}) {
  const defaultLimit = options.defaultLimit === undefined ? DEFAULT_LIMIT : options.defaultLimit
  const maxLimit = options.maxLimit === undefined ? MAX_LIMIT : options.maxLimit
  const params = getSearchParams(req)

  if (Array.isArray(options.allowedParams)) {
    const allowed = new Set(options.allowedParams)
    for (const name of params.keys()) {
      if (!allowed.has(name)) throw new InvalidParamError('存在不受支持的查询参数。')
    }
  }

  const rawCursor = params.get('cursor')
  const cursorGiven = rawCursor !== null && rawCursor.trim() !== ''
  const rawOffset = params.get('offset')
  const offsetGiven = rawOffset !== null && rawOffset.trim() !== ''

  if (cursorGiven && offsetGiven) {
    throw new InvalidParamError('分页游标与偏移量不可同时提供。')
  }

  const rawLimit = parseNonNegativeInteger(params.get('limit'), 'limit')
  let limit = rawLimit === null ? defaultLimit : rawLimit
  let limitTruncated = false
  if (limit > maxLimit) {
    limit = maxLimit
    limitTruncated = true
  }

  const offset = cursorGiven
    ? decodeCursor(rawCursor)
    : (parseNonNegativeInteger(rawOffset, 'offset') || 0)

  let withTotal = false
  const rawWithTotal = params.get('with_total')
  if (rawWithTotal !== null) {
    const value = rawWithTotal.trim()
    if (value !== '1') throw new InvalidParamError('该查询参数仅支持取值为 1。')
    withTotal = true
  }

  return { limit, offset, limitTruncated, cursorGiven, withTotal }
}
