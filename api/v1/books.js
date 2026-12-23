/**
 * /api/v1/books —— 书目（book）列表与单条，只读，对外 v1。
 *
 * 数据源（硬边界）：只读**正式集合** `xiai_books`（生产 1745 行）；
 *   **不读** 任何 `*_imports` 暂存集合。
 *
 * 分页（见 `_lib/pagination.js::parseCollectionPaging`，与 authors / faces / inscriptions 同一套口径）：
 *   - cursor 为主（不透明串，回包 `next_cursor` 空串 = 没有下一页、`has_more`）
 *   - offset 保留兼容；cursor 与 offset 同时给 ⇒ 400 INVALID_PARAM
 *   - limit 缺省 50、上限 200（超出截断不报错）、非负整数否则 400
 *   - `with_total=1` 时回包 data 追加 `total`
 *   - `sort` 白名单字段（负号前缀降序；缺省 `_id` 升序）；未知 ⇒ 400
 *   - `fields` 逗号分隔白名单（恒带 `id` 别名）；未知 ⇒ 400
 *   - 未知查询参数一律 400 INVALID_PARAM（白名单严格）
 *   - `has_more` 由「多取一行」判定（不作全表 count），`total` 仅在 `with_total=1` 时计数
 *
 * 筛选白名单（全部等值过滤，可多条件并存，条件下推到库）：
 *   `publisher_id`／`author_person_id`／`first_publish_year`
 *   取值空串视为「未给该条件」（不报错、不过滤）。
 *   `first_publish_year` 在库内是数值 ⇒ 取值能解析成数字时按数字等值过滤。
 *
 * 单条路由：`/api/v1/books/:id` 由 `?id=` 承载（vercel.json 的 rewrite 折段；
 *   本文件同时兼容 URL 单段直调）。命中 200 单对象、未命中 404 NOT_FOUND。
 *
 * 空值口径：字符串空串、数组空数组、数值 null。字段命名统一 snake_case（镜像库字段），
 *   `id` 取库内 `id`，为空则回退 `_id`（恒带该别名）。
 *   **不下发** `created_by`（以及任何 *_imports 集合）。
 */
import { AUTH_VIA, checkApiKeyAsync, checkKeyOwner, extractApiKey } from '../_lib/auth.js'
import { cbHandleAgeMs, getDb, invalidateDb, isCloudBaseConfigured } from '../_lib/cloudbase.js'
import { handlePreflight } from '../_lib/cors.js'
import { fetchWhereIn } from '../_lib/dataset.js'
import { authFingerprint, cacheKeyOf, markHit, markMiss, readCache, writeCache } from '../_lib/instance-cache.js'
import { startMetering } from '../_lib/metering.js'
import { encodeCursor, getSearchParams, parseCollectionPaging } from '../_lib/pagination.js'
import { enforceRateLimit } from '../_lib/ratelimit.js'
import { READ_DEADLINE_MS, describeError, isTransientError, withDeadline, withTransientRetry } from '../_lib/resilience.js'
import { InvalidParamError, NotConfiguredError, fail, failWith, ok } from '../_lib/respond.js'

/** 对外资源字段（顺序即默认投影顺序；snake_case 镜像库字段）。11 键封闭集。 */
export const ITEM_FIELDS = Object.freeze([
  'id',
  'name',
  'isbn',
  'cip',
  'publisher',
  'publisher_id',
  'author_person_id',
  'author_name',
  'first_publish_year',
  'created_at',
  'updated_at'
])

const ITEM_FIELD_SET = new Set(ITEM_FIELDS)
const SORTABLE_FIELD_SET = new Set(['_id', 'name', 'first_publish_year', 'created_at'])

/** 筛选白名单：查询参数名 ⇒ 库内键名（等值过滤）。 */
const FILTERS = Object.freeze([
  { param: 'publisher_id', key: 'publisher_id' },
  { param: 'author_person_id', key: 'author_person_id' },
  { param: 'first_publish_year', key: 'first_publish_year', numeric: true }
])

const COLLECTION = 'xiai_books'

const LIST_ALLOWED_PARAMS = [
  'limit',
  'offset',
  'cursor',
  'sort',
  'fields',
  'with_total',
  ...FILTERS.map((filter) => filter.param)
]
const ITEM_ALLOWED_PARAMS = ['id', 'fields']

class NotFoundError extends Error {
  constructor(message) {
    super(message || '书目条目不存在。')
    this.name = 'NotFoundError'
  }
}

/* ── 空值口径工具 ───────────────────────────────────────────────── */

function str(value) {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  return String(value)
}

function num(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/* ── 资源投影 ───────────────────────────────────────────────────── */

/** `id`：库内 `id` 优先，空则回退 `_id`（均空 ⇒ 空串）。 */
function idOf(doc) {
  const id = str(doc && doc.id).trim()
  if (id !== '') return id
  return str(doc && doc._id)
}

/** 把 `xiai_books` 行归一成对外资源对象（恒带 11 键；不含 created_by）。 */
export function normalizeItem(doc) {
  const src = doc && typeof doc === 'object' && !Array.isArray(doc) ? doc : {}
  return {
    id: idOf(src),
    name: str(src.name),
    isbn: str(src.isbn),
    cip: str(src.cip),
    publisher: str(src.publisher),
    publisher_id: str(src.publisher_id),
    author_person_id: str(src.author_person_id),
    author_name: str(src.author_name),
    first_publish_year: num(src.first_publish_year),
    created_at: str(src.created_at),
    updated_at: str(src.updated_at)
  }
}

function applyFields(item, fields) {
  if (!fields) return item
  const out = { id: item.id }
  for (const name of fields) {
    if (name === 'id') continue
    out[name] = item[name]
  }
  return out
}

/* ── 查询参数解析（sort / fields / 筛选） ───────────────────────── */

function parseSort(params) {
  const raw = params.get('sort')
  const text = raw === null ? '' : raw.trim()
  const specs = []
  if (text !== '') {
    for (const partRaw of text.split(',')) {
      const part = partRaw.trim()
      if (part === '') throw new InvalidParamError('排序方式不受支持。')
      let dir = 'asc'
      let name = part
      if (part.startsWith('-')) {
        dir = 'desc'
        name = part.slice(1)
      }
      if (name === '' || !SORTABLE_FIELD_SET.has(name)) {
        throw new InvalidParamError('排序方式不受支持。')
      }
      specs.push({ field: name, dir })
    }
  }
  if (specs.length === 0) specs.push({ field: '_id', dir: 'asc' })
  // 稳定兜底：未显式按 _id 排序时补 _id 升序（cursor/offset 翻页不重不漏）
  if (!specs.some((spec) => spec.field === '_id')) specs.push({ field: '_id', dir: 'asc' })
  return specs
}

function parseFields(params) {
  const raw = params.get('fields')
  if (raw === null) return null
  const text = raw.trim()
  if (text === '') return null
  const names = []
  for (const part of text.split(',')) {
    const name = part.trim()
    if (name === '' || !ITEM_FIELD_SET.has(name)) {
      throw new InvalidParamError('字段投影取值不受支持。')
    }
    names.push(name)
  }
  return names
}

/** 筛选条件下推到库（等值）；空串视为未给该条件。 */
function parseFilters(params) {
  const where = {}
  for (const filter of FILTERS) {
    const raw = params.get(filter.param)
    if (raw === null) continue
    const value = raw.trim()
    if (value === '') continue
    if (filter.numeric) {
      const n = Number(value)
      where[filter.key] = Number.isFinite(n) && /^-?\d+$/.test(value) ? n : value
      continue
    }
    where[filter.key] = value
  }
  return where
}

function assertOnlyParams(params, allowed) {
  const allowedSet = new Set(allowed)
  for (const name of params.keys()) {
    if (!allowedSet.has(name)) throw new InvalidParamError('存在不受支持的查询参数。')
  }
}

/* ── 数据读取（有界重试 ＋ 逐操作计时；只读面） ─────────────────── */

let opSeq = 0
function logOp({ label, ms, attempts, ok: okFlag, code, rebuilt, reason }) {
  opSeq += 1
  console.log(
    `[api] cb op=${label} ms=${ms} attempts=${attempts} opSeq=${opSeq} first=${opSeq === 1 ? 1 : 0}` +
      ` handleAgeMs=${cbHandleAgeMs()} ok=${okFlag ? 1 : 0}${code ? ` code=${code}` : ''}` +
      ` handleRebuilt=${rebuilt}${reason ? ` rebuiltReason=${reason}` : ''}`
  )
}

/** 有界重试 ＋ 逐操作计时（与 dataset.js 的 runRead 同口径；失败先记诊断再上抛）。 */
async function runDbRead(label, db, fn) {
  let attempts = 0
  let rebuilt = 0
  let reason = ''
  let current = db
  const started = Date.now()
  try {
    const value = await withTransientRetry(async () => {
      attempts += 1
      try {
        return await fn(current)
      } catch (error) {
        if (!isTransientError(error)) throw error
        if (invalidateDb('transient', current)) {
          rebuilt += 1
          reason = 'transient'
        }
        try {
          current = getDb()
        } catch (rebuildError) {
          // 未配置/不可建 ⇒ 保持原引用，按原错误上抛
        }
        throw error
      }
    }, { label })
    logOp({ label, ms: Date.now() - started, attempts, ok: true, rebuilt, reason })
    return value
  } catch (error) {
    logOp({
      label,
      ms: Date.now() - started,
      attempts,
      ok: false,
      code: describeError(error),
      rebuilt,
      reason
    })
    throw error
  }
}

/** 条件 + 排序 + 分页取一行（只读）。 */
async function readPage(db, collection, { where, sorts, offset, limit }) {
  if (limit <= 0) return []
  return runDbRead(`page:${collection}`, db, async (handle) => {
    let ref = handle.collection(collection)
    if (Object.keys(where).length > 0) ref = ref.where(where)
    for (const sort of sorts) ref = ref.orderBy(sort.field, sort.dir)
    const res = await ref.skip(offset).limit(limit).get()
    return Array.isArray(res.data) ? res.data : []
  })
}

/** 条件计数（只读）。 */
async function readCount(db, collection, where) {
  return runDbRead(`count:${collection}`, db, async (handle) => {
    let ref = handle.collection(collection)
    if (Object.keys(where).length > 0) ref = ref.where(where)
    const res = await ref.count()
    return typeof res.total === 'number' ? res.total : 0
  })
}

/* ── 列表 ───────────────────────────────────────────────────────── */

async function runList(req, db) {
  const params = getSearchParams(req)
  const paging = parseCollectionPaging(req, { allowedParams: LIST_ALLOWED_PARAMS })
  const sorts = parseSort(params)
  const fields = parseFields(params)
  const where = parseFilters(params)

  const offset = paging.offset
  // 多取一行判 has_more（避免每次翻页都做全表 count）
  const probeLimit = paging.limit > 0 ? paging.limit + 1 : 0
  const [rows, total] = await Promise.all([
    readPage(db, COLLECTION, { where, sorts, offset, limit: probeLimit }),
    paging.withTotal ? readCount(db, COLLECTION, where) : Promise.resolve(null)
  ])

  const hasMore = paging.limit > 0 && rows.length > paging.limit
  const pageRows = hasMore ? rows.slice(0, paging.limit) : rows
  const items = pageRows.map((row) => applyFields(normalizeItem(row), fields))

  const data = {
    items,
    limit: paging.limit,
    next_cursor: hasMore ? encodeCursor(offset + paging.limit) : '',
    has_more: hasMore
  }
  if (paging.withTotal) data.total = total === null ? 0 : total
  return data
}

/* ── 单条 ───────────────────────────────────────────────────────── */

async function runSingle(req, db, id) {
  const params = getSearchParams(req)
  assertOnlyParams(params, ITEM_ALLOWED_PARAMS)
  const fields = parseFields(params)
  const wanted = str(id).trim()
  if (wanted === '') throw new NotFoundError('书目条目不存在。')

  // 先按库内 `id` 取；取不到再按 `_id` 兜一次（两键常同值，但不假定）
  let rows = await fetchWhereIn(db, COLLECTION, 'id', [wanted], 1)
  if (rows.length === 0) rows = await fetchWhereIn(db, COLLECTION, '_id', [wanted], 1)
  const doc = rows[0]
  if (!doc) throw new NotFoundError('书目条目不存在。')
  return applyFields(normalizeItem(doc), fields)
}

/* ── 路由形态（?id= 承载 id；兼容 URL 单段直调） ───────────────── */

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment)
  } catch (error) {
    return segment
  }
}

export function booksShapeOf(req) {
  const params = getSearchParams(req)
  const fromQuery = params.get('id')
  if (typeof fromQuery === 'string' && fromQuery.trim() !== '') {
    return { kind: 'item', id: fromQuery.trim() }
  }
  const pathname = String((req && req.url) || '').split('?')[0]
  const marker = '/books'
  const at = pathname.indexOf(marker)
  if (at === -1) return { kind: 'list' }
  const rest = pathname.slice(at + marker.length)
  if (rest === '' || rest === '/') return { kind: 'list' }
  if (!rest.startsWith('/')) return { kind: 'unknown' }
  const segments = rest
    .split('/')
    .filter((segment) => segment !== '')
    .map(decodeSegment)
  if (segments.length === 0) return { kind: 'list' }
  if (segments.length === 1) return { kind: 'item', id: segments[0] }
  return { kind: 'unknown' }
}

/* ── 处理器（与 authors / faces / inscriptions 同一套顺序与信封） ── */

function describePath(req) {
  const url = req && typeof req.url === 'string' ? req.url : ''
  const path = url.split('?')[0]
  return (path === '' ? '/' : path).slice(0, 120)
}

function describeShape(req) {
  const params = getSearchParams(req)
  const parts = []
  for (const name of ['limit', 'offset', 'cursor', 'sort', 'fields', 'with_total', 'id', 'publisher_id', 'author_person_id', 'first_publish_year']) {
    if (!params.has(name)) continue
    const raw = params.get(name)
    const value = typeof raw === 'string' ? raw.trim() : ''
    parts.push(`${name}=${/^\d{1,7}$/.test(value) ? value : value === '' ? 'empty' : 'given'}`)
  }
  return parts.length > 0 ? parts.join('&') : '-'
}

function describeMessage(error) {
  const raw = error && typeof error.message === 'string' ? error.message : String(error || '')
  return raw.replace(/[\r\n\t]+/g, ' ').slice(0, 160)
}

async function finishMetering(metering, statusCode) {
  if (!metering) return
  await metering.finish({ statusCode, cacheHit: false })
}

export function createBooksHandler(options = {}) {
  const dbOption = options.db || null
  const routeName = 'v1/books'

  return async function handler(req, res) {
    const startedAt = Date.now()
    let metering = null
    const shape = booksShapeOf(req)
    if (shape.kind === 'unknown') {
      if (handlePreflight(req, res)) return undefined
      return failWith(res, 404, 'NOT_FOUND')
    }
    try {
      const method = String((req && req.method) || 'GET').toUpperCase()
      if (handlePreflight(req, res)) return undefined
      if (method !== 'GET') {
        if (typeof res.setHeader === 'function') res.setHeader('Allow', 'GET')
        return failWith(res, 405, 'METHOD_NOT_ALLOWED')
      }

      const authResult = await checkApiKeyAsync(req, {})
      if (!authResult.ok) return failWith(res, authResult.status, authResult.reason)
      if (authResult.via === AUTH_VIA.KEY) {
        const owner = await checkKeyOwner(authResult.userId, {})
        if (!owner.ok) return failWith(res, owner.status, owner.reason)
      }

      if (!isCloudBaseConfigured()) return failWith(res, 503, 'NOT_CONFIGURED')

      const withinQuota = await enforceRateLimit(req, res, extractApiKey(req))
      if (!withinQuota) return undefined

      metering = startMetering({ req, authResult, routeName, startedAt })

      const cacheKey = cacheKeyOf(routeName, req, authFingerprint(extractApiKey(req)))
      const cached = readCache(cacheKey)
      if (cached !== null) {
        markHit()
        console.log(
          `[api/${routeName}] ok cache=hit ms=${Date.now() - startedAt} params=${describeShape(req)}`
        )
        await metering.finish({ statusCode: 200, cacheHit: true })
        return ok(res, cached)
      }
      markMiss()

      const data = await withDeadline(
        (async () => {
          const db = dbOption || getDb()
          if (shape.kind === 'item') return runSingle(req, db, shape.id)
          return runList(req, db)
        })(),
        READ_DEADLINE_MS
      )
      writeCache(cacheKey, data)
      console.log(
        `[api/${routeName}] ok cache=miss ms=${Date.now() - startedAt} params=${describeShape(req)}`
      )
      await metering.finish({ statusCode: 200, cacheHit: false })
      return ok(res, data)
    } catch (error) {
      if (error instanceof InvalidParamError) {
        await finishMetering(metering, 400)
        return fail(res, 400, 'INVALID_PARAM', error.message)
      }
      if (error instanceof NotFoundError) {
        await finishMetering(metering, 404)
        return fail(res, 404, 'NOT_FOUND', error.message)
      }
      if (error instanceof NotConfiguredError) {
        await finishMetering(metering, 503)
        return failWith(res, 503, 'NOT_CONFIGURED')
      }
      console.error(
        `[api/${routeName}] INTERNAL_ERROR method=GET path=${describePath(req)} params=${describeShape(req)} error=${(error && error.name) || 'Error'} code=${describeError(error)} message=${describeMessage(error)}`
      )
      await finishMetering(metering, 500)
      return failWith(res, 500, 'INTERNAL_ERROR')
    }
  }
}

export default createBooksHandler()
