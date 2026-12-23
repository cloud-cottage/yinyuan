/**
 * /api/v1/authors —— 人物（作者）列表与单条，只读，对外 v1。
 *
 * 数据源（2026-12-23 起）：
 *   - 主源：CARD 主库 `getIndex(include_biehao:true)`（列表）/ `getPerson(person_id)`（单条）
 *   - 降级：CARD 失败（超时 / 非 2xx / ok=false / 缺 rows）时读 `xiai_person_snapshots` 的 attrs，
 *     `data.source`（列表）/ 单条对象 `source` 标为 `snapshot`；CARD 成功标 `card`
 *   - `id`（xiai 的 PR 码）：从 `xiai_persons` 按 `card_id` 映射得到，无则空串
 *
 * 分页（见 `_lib/pagination.js::parseCollectionPaging`）：
 *   - cursor 为主（不透明串，回包 `next_cursor` 空串 = 没有下一页、`has_more`）
 *   - offset 保留兼容；cursor 与 offset 同时给 ⇒ 400 INVALID_PARAM
 *   - limit 缺省 50、上限 200（超出截断不报错）、非负整数否则 400
 *   - `with_total=1` 时回包 data 追加 `total`
 *   - `sort` 白名单字段（负号前缀降序；缺省 `_id` 升序）；未知 ⇒ 400
 *   - `fields` 逗号分隔白名单（恒带 `id` 别名）；未知 ⇒ 400
 *   - 未知查询参数一律 400 INVALID_PARAM（白名单严格）
 *
 * 单条路由：`/api/v1/authors/:code` 由 `?id=` 承载（与 console-seals 同一约定；vercel.json 的
 *   rewrite 需另行补齐，本文件同时兼容 URL 单段直调）。
 *
 * 空值口径：字符串空串、数组空数组、数值 null。字段命名统一 snake_case（镜像库字段）。
 */
import { AUTH_VIA, checkApiKeyAsync, checkKeyOwner, extractApiKey } from '../_lib/auth.js'
import { getCardIndex, getCardPerson } from '../_lib/card.js'
import { getDb, isCloudBaseConfigured } from '../_lib/cloudbase.js'
import { handlePreflight } from '../_lib/cors.js'
import { fetchPage, fetchWhereIn } from '../_lib/dataset.js'
import { authFingerprint, cacheKeyOf, markHit, markMiss, readCache, writeCache } from '../_lib/instance-cache.js'
import { startMetering } from '../_lib/metering.js'
import { encodeCursor, getSearchParams, parseCollectionPaging } from '../_lib/pagination.js'
import { enforceRateLimit } from '../_lib/ratelimit.js'
import { READ_DEADLINE_MS, describeError, withDeadline } from '../_lib/resilience.js'
import { InvalidParamError, NotConfiguredError, fail, failWith, ok } from '../_lib/respond.js'

/** 对外资源字段（顺序即默认投影顺序；snake_case 镜像库字段）。 */
export const ITEM_FIELDS = Object.freeze([
  'id',
  'card_id',
  'name',
  'renowned_name',
  'family_name',
  'given_name',
  'family_name_cht',
  'given_name_cht',
  'courtesy_name',
  'art_name',
  'zhaihao',
  'zhaihao_alts',
  'biehao_text',
  'birth_year',
  'mature_year',
  'tags',
  'cbdb_id'
])

const ITEM_FIELD_SET = new Set(ITEM_FIELDS)
const SORTABLE_FIELD_SET = new Set([...ITEM_FIELDS, '_id'])

const LIST_ALLOWED_PARAMS = ['limit', 'offset', 'cursor', 'sort', 'fields', 'with_total']
const ITEM_ALLOWED_PARAMS = ['id', 'fields']

class NotFoundError extends Error {
  constructor(message) {
    super(message || '人物条目不存在。')
    this.name = 'NotFoundError'
  }
}

/* ── 空值口径工具 ───────────────────────────────────────────────── */

function str(value) {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  return String(value)
}

function cardIdOf(value) {
  return str(value).trim()
}

function num(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function strArray(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter((item) => item !== undefined && item !== null && String(item).trim() !== '')
    .map((item) => String(item))
}

/* ── 资源投影 ───────────────────────────────────────────────────── */

/**
 * 把 CARD 行 / 快照 attrs 归一成对外资源对象（恒带 id、card_id 与 15 个字段）。
 * @param {{code:string, cardId:string, data:object}} input
 */
export function normalizeItem({ code, cardId, data }) {
  const src = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  return {
    id: str(code),
    card_id: str(cardId),
    name: str(src.name),
    renowned_name: str(src.renowned_name),
    family_name: str(src.family_name),
    given_name: str(src.given_name),
    family_name_cht: str(src.family_name_cht),
    given_name_cht: str(src.given_name_cht),
    courtesy_name: str(src.courtesy_name),
    art_name: str(src.art_name),
    zhaihao: str(src.zhaihao),
    zhaihao_alts: strArray(src.zhaihao_alts),
    biehao_text: str(src.biehao_text),
    birth_year: num(src.birth_year),
    mature_year: num(src.mature_year),
    tags: strArray(src.tags),
    cbdb_id: str(src.cbdb_id)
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

/* ── 查询参数解析（sort / fields / 严格白名单） ────────────────── */

function parseSort(params) {
  const raw = params.get('sort')
  if (raw === null) return [{ field: '_id', dir: 'asc' }]
  const text = raw.trim()
  if (text === '') return [{ field: '_id', dir: 'asc' }]
  const specs = []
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

function assertOnlyParams(params, allowed) {
  const allowedSet = new Set(allowed)
  for (const name of params.keys()) {
    if (!allowedSet.has(name)) throw new InvalidParamError('存在不受支持的查询参数。')
  }
}

/* ── 数据读取 ───────────────────────────────────────────────────── */

const SNAPSHOT_PAGE_SIZE = 200
const SNAPSHOT_MAX_ROWS = 5000
const PERSONS_IN_CHUNK = 200

/** 读全部快照行（分页循环，单页 200；上限 5000 防放大）。 */
async function loadAllSnapshots(db) {
  const all = []
  for (let offset = 0; offset < SNAPSHOT_MAX_ROWS; offset += SNAPSHOT_PAGE_SIZE) {
    const rows = await fetchPage(db, 'xiai_person_snapshots', offset, SNAPSHOT_PAGE_SIZE)
    all.push(...rows)
    if (rows.length < SNAPSHOT_PAGE_SIZE) break
  }
  return all
}

/** 按 card_id 集合从 xiai_persons 取 PR 码映射（chunk 200，防 in 参数过大）。 */
async function loadCodeMap(db, cardIds) {
  const map = new Map()
  const unique = [...new Set((cardIds || []).filter((id) => typeof id === 'string' && id !== ''))]
  for (let i = 0; i < unique.length; i += PERSONS_IN_CHUNK) {
    const chunk = unique.slice(i, i + PERSONS_IN_CHUNK)
    const rows = await fetchWhereIn(db, 'xiai_persons', 'card_id', chunk, 1000)
    for (const person of rows) {
      const cardId = cardIdOf(person && person.card_id)
      if (cardId === '') continue
      const code = str(person.code) || str(person.id) || str(person._id)
      if (code !== '') map.set(cardId, code)
    }
  }
  return map
}

/* ── 列表 ───────────────────────────────────────────────────────── */

function sortValueOf(record, field) {
  if (field === '_id' || field === 'card_id') return record.cardId
  if (field === 'id') return record.code || ''
  const value = record.data ? record.data[field] : undefined
  if (Array.isArray(value)) return value.map((v) => String(v)).join(',')
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value === undefined || value === null) return ''
  return String(value)
}

function compareSortValues(a, b) {
  if (a === b) return 0
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1
  if (a === '' || a === null || a === undefined) return 1
  if (b === '' || b === null || b === undefined) return -1
  const as = String(a)
  const bs = String(b)
  return as < bs ? -1 : as > bs ? 1 : 0
}

function compareRecords(a, b, sortSpecs) {
  for (const spec of sortSpecs) {
    const cmp = compareSortValues(sortValueOf(a, spec.field), sortValueOf(b, spec.field))
    if (cmp !== 0) return spec.dir === 'desc' ? -cmp : cmp
  }
  // 稳定兜底：card_id 升序，再 id 升序
  if (a.cardId !== b.cardId) return a.cardId < b.cardId ? -1 : 1
  const ac = a.code || ''
  const bc = b.code || ''
  return ac < bc ? -1 : ac > bc ? 1 : 0
}

async function runList(req, db) {
  const params = getSearchParams(req)
  const paging = parseCollectionPaging(req, { allowedParams: LIST_ALLOWED_PARAMS })
  const sortSpecs = parseSort(params)
  const fields = parseFields(params)

  const cardIndex = await getCardIndex()
  let source
  let records
  if (cardIndex.ok) {
    source = 'card'
    records = cardIndex.rows.map((row) => {
      const data = row && typeof row === 'object' && !Array.isArray(row) ? row : {}
      return { cardId: cardIdOf(data.person_id), data }
    })
  } else {
    source = 'snapshot'
    const snapshots = await loadAllSnapshots(db)
    records = snapshots.map((row) => {
      const attrs = row && row.attrs && typeof row.attrs === 'object' && !Array.isArray(row.attrs)
        ? row.attrs
        : {}
      const cardId = cardIdOf(row && row.person_id !== undefined ? row.person_id : row && row._id)
      return { cardId, data: attrs }
    })
  }

  // 按 id（PR 码）排序时需要全量映射；其它排序先排后按页映射
  const needsAllCodes = sortSpecs.some((spec) => spec.field === 'id')
  if (needsAllCodes) {
    const codeMap = await loadCodeMap(db, records.map((record) => record.cardId))
    for (const record of records) {
      record.code = codeMap.get(record.cardId) || ''
    }
  }

  records.sort((a, b) => compareRecords(a, b, sortSpecs))
  const total = records.length
  const page = recordingSlice(records, paging.offset, paging.limit)

  let pageCodeMap = null
  if (!needsAllCodes) {
    pageCodeMap = await loadCodeMap(db, page.map((record) => record.cardId))
  }

  const items = page.map((record) => {
    const code = needsAllCodes
      ? (record.code || '')
      : (pageCodeMap && pageCodeMap.get(record.cardId)) || ''
    const item = normalizeItem({ code, cardId: record.cardId, data: record.data })
    return applyFields(item, fields)
  })

  const hasMore = paging.limit > 0 && paging.offset + items.length < total
  const nextCursor = hasMore ? encodeCursor(paging.offset + paging.limit) : ''
  const data = {
    items,
    limit: paging.limit,
    next_cursor: nextCursor,
    has_more: hasMore,
    source
  }
  if (paging.withTotal) data.total = total
  return data
}

function recordingSlice(records, offset, limit) {
  if (limit <= 0) return []
  if (offset >= records.length) return []
  return records.slice(offset, offset + limit)
}

/* ── 单条 ───────────────────────────────────────────────────────── */

async function runSingle(req, db, code) {
  const params = getSearchParams(req)
  assertOnlyParams(params, ITEM_ALLOWED_PARAMS)
  const fields = parseFields(params)
  const wanted = str(code).trim()
  if (wanted === '') throw new NotFoundError('人物条目不存在。')

  // 先从 xiai_persons 解析 code ⇒ card_id
  let personRows = await fetchWhereIn(db, 'xiai_persons', 'code', [wanted], 1)
  let person = personRows[0] || null
  if (!person) {
    personRows = await fetchWhereIn(db, 'xiai_persons', 'id', [wanted], 1)
    person = personRows[0] || null
  }
  if (!person) throw new NotFoundError('人物条目不存在。')

  const cardId = cardIdOf(person.card_id)
  if (cardId === '') throw new NotFoundError('人物条目不存在。')
  const resolvedCode = str(person.code) || str(person.id) || str(person._id) || wanted

  // 再调 CARD getPerson
  const cardResult = await getCardPerson(cardId)
  if (cardResult.ok) {
    const item = normalizeItem({ code: resolvedCode, cardId, data: cardResult.person })
    return { ...applyFields(item, fields), source: 'card' }
  }

  // 降级：xiai_person_snapshots 同 person_id 的 attrs
  let snapRows = await fetchWhereIn(db, 'xiai_person_snapshots', 'person_id', [cardId], 1)
  let snap = snapRows[0] || null
  if (!snap) {
    snapRows = await fetchWhereIn(db, 'xiai_person_snapshots', '_id', [cardId], 1)
    snap = snapRows[0] || null
  }
  if (snap && snap.attrs && typeof snap.attrs === 'object' && !Array.isArray(snap.attrs)) {
    const item = normalizeItem({ code: resolvedCode, cardId, data: snap.attrs })
    return { ...applyFields(item, fields), source: 'snapshot' }
  }
  throw new NotFoundError('人物条目不存在。')
}

/* ── 路由形态（/authors/:code 由 ?id= 承载；兼容 URL 单段直调） ── */

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment)
  } catch (error) {
    return segment
  }
}

export function authorsShapeOf(req) {
  const params = getSearchParams(req)
  const fromQuery = params.get('id')
  if (typeof fromQuery === 'string' && fromQuery.trim() !== '') {
    return { kind: 'item', code: fromQuery.trim() }
  }
  const pathname = String((req && req.url) || '').split('?')[0]
  const marker = '/authors'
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
  if (segments.length === 1) return { kind: 'item', code: segments[0] }
  return { kind: 'unknown' }
}

/* ── 处理器（沿用 createGetHandler 的同一套顺序与信封；额外支持单条 404） ── */

function describePath(req) {
  const url = req && typeof req.url === 'string' ? req.url : ''
  const path = url.split('?')[0]
  return (path === '' ? '/' : path).slice(0, 120)
}

function describeShape(req) {
  const params = getSearchParams(req)
  const parts = []
  for (const name of ['limit', 'offset', 'cursor', 'sort', 'fields', 'with_total', 'id']) {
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

export function createAuthorsHandler(options = {}) {
  const dbOption = options.db || null
  const routeName = 'v1/authors'

  return async function handler(req, res) {
    const startedAt = Date.now()
    let metering = null
    const shape = authorsShapeOf(req)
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
          if (shape.kind === 'item') return runSingle(req, db, shape.code)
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

export default createAuthorsHandler()
