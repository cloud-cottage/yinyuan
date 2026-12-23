/**
 * ★ 2026-10-19 函数合并（21→8）：本模块自 `api/v1/seals.js` 迁入 `api/_lib/ops/`（下划线目录不注册为 Serverless Function）；对外 URL / 日志路由名逐字不变，入口改为 `api/console/index.js（op=seals）` 按 `?op=` 分派。
 * `/api/v1/seals` —— A25（列表）＋ A26（单条）**公开只读**端点，营销面用，**无需会话**。
 *
 * ★ 数据源白名单（硬约束）：只读正式集合 `xiai_seals`（79 行）＋ `xiai_faces`（79 行）；
 *   **不读** `xiai_seal_imports` / `xiai_face_imports` 等任何 `*_imports` 暂存集合。
 *   这一条是「对客只取正式集合」口径（§7.11-2 / §7.12-1）在本端点的落点，可判负。
 *
 * ★ 路由形态（与 `api/v1/keys` 同一套结论）：本仓的动态段文件（方括号文件 / `:path*`）
 *   在 Vercel **不注册**，故 `/api/v1/seals/{id}` 由平台层 rewrite 折成 query：
 *     vercel.json：`/api/v1/seals`      ⇒ `/api/console?op=seals`
 *     vercel.json：`/api/v1/seals/:id`  ⇒ `/api/console?op=seals&id=:id`
 *   本文件是**单入口分派**：`?id=` 优先 ⇒ 单条；否则（`req.url` 0 段）⇒ 列表。
 *   同时兼容「URL 里带段」的直调（本地自检 / 不经 rewrite 的直调），两条通道落到同一 set of handlers。
 *   路由前缀参数 `op` 由 rewrite 追加（取值恒 `seals`）⇒ 视为路由参数放过（其它取值 ⇒ 400）。
 *
 * ★ 对外信封（统一 `respond` 口径，`sendJson` 统一挂 `Cache-Control: no-store` 与 CORS）：
 *   GET 列表 200 `{ ok:true, data:{ items, limit, next_cursor, has_more [, total] } }`
 *   GET 单条 200 `{ ok:true, data:{ …Seal } }`（单条**不是**包 items，仍为单个资源对象）
 *   不存在  404 `{ ok:false, reason:'NOT_FOUND', message:'玺印条目不存在。' }`（**不得 500**）
 *   非 GET  405 ＋ `Allow: GET`
 *   云库未配 503 `NOT_CONFIGURED`（`NotConfiguredError` 由 `createRouteHandler` 统一转）
 *   参数错  400 `INVALID_PARAM`（未知参数 / `limit=abc` / `cursor` 与 `offset` 同给 / 非法 sort·fields）
 *   成功顶层恰 2 键（`ok` / `data`），失败顶层恰 3 键（`ok` / `reason` / `message`）。
 *
 * ★ 分页口径（`_lib/pagination.js::parseCollectionPaging`，与 faces / inscriptions / books 同一套）：
 *   - cursor 为主（不透明串；回包 `next_cursor` 空串 ⇒ 没有下一页），`has_more` 由「多取一行」判定
 *   - `offset` 保留兼容；`cursor` 与 `offset` 同时给 ⇒ 400 INVALID_PARAM
 *   - `limit` 缺省 50、上限 200（超出**截断不报错**）、非负整数否则 400
 *   - `with_total=1` 时 data 追加 `total`（仅在此时计数；其它取值 ⇒ 400）
 *   - `sort` 白名单 `_id` / `created_at` / `updated_at`（负号前缀降序；缺省 `_id` 升序）；越界 ⇒ 400
 *   - `fields` 逗号分隔白名单（＝本文件 17 键；恒带 `id` 别名）；越界 ⇒ 400
 *   - 未知查询参数一律 400 INVALID_PARAM（严格白名单）
 *   - 筛选白名单（等值过滤，条件下推到库）：`dynasty` / `seal_type`；空串视为「未给该条件」
 *
 * ★ 字段面（★ B2b 改口径：由 camelCase 旧契约整体换到**新标准**）：item **17 键封闭**、
 *   全部 snake_case 镜像库字段，对象恒带 `id` 别名：
 *     id / seal_code / seal_name / transcription / dynasty / author / material / shape /
 *     seal_type / seal_style / size_mm / bbox / rights_status / review_status /
 *     created_at / updated_at / assets
 *   `assets[]` 每元素 **5 键封闭**：`asset_id` / `kind` / `seq` / `width` / `height`。
 *   空值口径：字符串空串、数组空数组、数值 `null`（**如实**，绝不编造）：
 *   - 库内 `seal_name` / `transcription` 各仅 2/79 非空、`author` / `shape` / `seal_type` 全空 ⇒ 原样回 `""`；
 *   - `seal_code` 取自 `provenance.record_json.sealCode`，取不到 ⇒ `""`；`rights_status` 同源，取不到 ⇒ `""`；
 *   - 影像尺寸取自本方玺印 `provenance.record_json.assets[]` 的 `width` / `height`（同 kind+seq 唯一命中才采用），
 *     命不中 ⇒ `null`（不猜、不按比例推算）；
 *   - `assets[]` 的 `asset_id` / `kind` 取自 `xiai_faces`（`face_image_id` ⇒ FACE、`edge_image_ids[]` ⇒ EDGE）。
 *   永不下发：`uploaded_by` / `created_by` / `provenance` / `idem_key` / `author_match` / `storage_key` /
 *   `binary_migrated` / `marked_*` 以及任何 `*_imports` 集合。
 */
import { cbHandleAgeMs, getDb, invalidateDb } from '../cloudbase.js'
import { fetchWhereIn, readId, readNumber, readString } from '../dataset.js'
import { encodeCursor, getSearchParams, parseCollectionPaging } from '../pagination.js'
import { InvalidParamError, failWith } from '../respond.js'
import { describeError, isTransientError, withTransientRetry } from '../resilience.js'
import { createRouteHandler } from '../routeHandler.js'

/** 影像类型（spec §3.9 `ImageAsset.kind`）。 */
const ASSET_KIND = Object.freeze({ FACE: 'FACE', EDGE: 'EDGE', IMPRESSION: 'IMPRESSION' })

const COLLECTION = 'xiai_seals'
const FACE_COLLECTION = 'xiai_faces'

/** 对外 item 键面（17 键封闭；顺序即默认投影顺序）。 */
export const ITEM_FIELDS = Object.freeze([
  'id',
  'seal_code',
  'seal_name',
  'transcription',
  'dynasty',
  'author',
  'material',
  'shape',
  'seal_type',
  'seal_style',
  'size_mm',
  'bbox',
  'rights_status',
  'review_status',
  'created_at',
  'updated_at',
  'assets'
])

const ITEM_FIELD_SET = new Set(ITEM_FIELDS)

/** 对外 asset 键面（5 键封闭）。 */
export const ASSET_FIELDS = Object.freeze(['asset_id', 'kind', 'seq', 'width', 'height'])

const SORTABLE_FIELD_SET = new Set(['_id', 'created_at', 'updated_at'])

/** 筛选白名单（查询参数名 ⇒ 库内键名，等值过滤并下推到库）。 */
const FILTERS = Object.freeze([
  { param: 'dynasty', key: 'dynasty' },
  { param: 'seal_type', key: 'seal_type' }
])

/** 路由前缀参数（rewrite 追加，取值恒 `seals`）。 */
const ROUTE_PARAM = 'op'
const ROUTE_PARAM_VALUE = 'seals'

const LIST_ALLOWED_PARAMS = [
  'limit',
  'offset',
  'cursor',
  'sort',
  'fields',
  'with_total',
  ROUTE_PARAM,
  ...FILTERS.map((filter) => filter.param)
]
const ITEM_ALLOWED_PARAMS = ['id', 'fields', ROUTE_PARAM]

/* ── 空值口径工具（字符串空串 / 数值 null，如实） ───────────────── */

function str(value) {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  return String(value)
}

function num(value) {
  return readNumber(value)
}

/* ── 取数（原逻辑一字不改，仅换对外键名） ───────────────────────── */

/**
 * 本方玺印的汇入记录（`provenance.record_json`，同集合内的 JSON 字符串）。
 * 解析失败 / 缺失 ⇒ `null`（后续字段一律如实缺省，不猜）。
 */
function recordOf(doc) {
  const raw = doc && doc.provenance && doc.provenance.record_json
  if (typeof raw !== 'string' || raw.trim() === '') return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch (error) {
    return null
  }
}

/** 记录里的 `sizeMm`（`{width,height}` 均为数值才算数）。 */
function sizeMmOf(record) {
  const src = record && record.sizeMm
  if (!src || typeof src !== 'object') return null
  const width = readNumber(src.width)
  const height = readNumber(src.height)
  if (width === null || height === null) return null
  return { width, height }
}

/** 记录里的 `bbox`（原样透出，仅接受对象）。 */
function bboxOf(record) {
  const src = record && record.bbox
  if (!src || typeof src !== 'object' || Array.isArray(src)) return null
  return src
}

/**
 * 影像尺寸：在 `record_json.assets[]` 里按 `kind` + `seq` 找**唯一**命中项。
 * 命中多项（同一 kind 多张）或没有命中 ⇒ `width` / `height` 皆 `null`（**不编造**）。
 */
function sizeOfAsset(record, kind, seq) {
  const assets = record && Array.isArray(record.assets) ? record.assets : []
  const candidates = assets.filter((asset) => {
    if (!asset || typeof asset !== 'object') return false
    if (readString(asset.kind) !== kind) return false
    const assetSeq = readNumber(asset.seq)
    return assetSeq === null ? seq === 0 : assetSeq === seq
  })
  if (candidates.length !== 1) return { width: null, height: null }
  return { width: readNumber(candidates[0].width), height: readNumber(candidates[0].height) }
}

/** 单个影像（对外 5 键封闭：`asset_id` / `kind` / `seq` / `width` / `height`）。 */
function projectAsset(assetId, kind, seq, record) {
  const size = sizeOfAsset(record, kind, seq)
  return { asset_id: assetId, kind, seq, width: size.width, height: size.height }
}

/**
 * 影像 ID 尾号即源件序号（库内 ID 形态 `img-fx10-FACE-3` ⇒ seq 3）。
 * 解析不出数字 ⇒ 用 `fallback`（不猜具体值以外的东西）。
 */
function seqOfAssetId(assetId, fallback) {
  const matched = /-(\d+)$/.exec(assetId || '')
  return matched ? Number(matched[1]) : fallback
}

/**
 * 影像清单：`xiai_faces` 行给出 ID 与类型，尺寸按「同 kind + 同 seq」回查本方 `record_json.assets[]`。
 * 同一 `asset_id` 只出现一次（去重，保持首次出现序）。
 */
function assetsOf(sealDoc, faceDocs) {
  const record = recordOf(sealDoc)
  const out = []
  const seen = new Set()
  const push = (assetId, kind, fallbackSeq) => {
    if (assetId === null || assetId === '' || seen.has(assetId)) return
    seen.add(assetId)
    out.push(projectAsset(assetId, kind, seqOfAssetId(assetId, fallbackSeq), record))
  }
  for (const face of faceDocs || []) {
    push(readString(face.face_image_id), ASSET_KIND.FACE, 0)
    const edges = Array.isArray(face.edge_image_ids) ? face.edge_image_ids : []
    edges.forEach((edgeId) => push(readString(edgeId), ASSET_KIND.EDGE, 0))
  }
  return out
}

/**
 * 玺印投影（17 键封闭面；恒带 `id` 别名）。
 * @param {object} doc `xiai_seals` 行
 * @param {object[]} faceDocs 本方 `xiai_faces` 行
 */
export function projectSeal(doc, faceDocs = []) {
  const src = doc && typeof doc === 'object' && !Array.isArray(doc) ? doc : {}
  const record = recordOf(src)
  return {
    id: str(readId(src)),
    seal_code: record ? str(record.sealCode) : '',
    seal_name: str(src.seal_name),
    transcription: str(src.transcription),
    dynasty: str(src.dynasty),
    author: str(src.author),
    material: str(src.material),
    shape: str(src.shape),
    seal_type: str(src.seal_type),
    seal_style: str(src.seal_style),
    size_mm: sizeMmOf(record),
    bbox: bboxOf(record),
    rights_status: record ? str(record.rightsStatus) : '',
    review_status: str(src.review_status),
    created_at: str(src.created_at),
    updated_at: str(src.updated_at),
    assets: assetsOf(src, faceDocs)
  }
}

/** `fields` 投影（恒带 `id` 别名）。 */
function applyFields(item, fields) {
  if (!fields) return item
  const out = { id: item.id }
  for (const name of fields) {
    if (name === 'id') continue
    out[name] = item[name]
  }
  return out
}

/* ── 查询参数解析（sort / fields / 筛选 / 白名单） ───────────────── */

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
    where[filter.key] = value
  }
  return where
}

/** 路由前缀参数 `op`：仅接受 `seals`（rewrite 追加），其它取值 ⇒ 400。 */
function assertRouteParam(params) {
  if (!params.has(ROUTE_PARAM)) return
  const value = params.get(ROUTE_PARAM)
  if (String(value === null ? '' : value).trim() !== ROUTE_PARAM_VALUE) {
    throw new InvalidParamError('存在不受支持的查询参数。')
  }
}

function assertOnlyParams(params, allowed) {
  const allowedSet = new Set(allowed)
  for (const name of params.keys()) {
    if (!allowedSet.has(name)) throw new InvalidParamError('存在不受支持的查询参数。')
  }
}

/* ── 数据读取（有界重试 ＋ 逐操作计时；只读面） ─────────────────── */

let opSeq = 0
function logOp({ label, ms, attempts, ok, code, rebuilt, reason }) {
  opSeq += 1
  console.log(
    `[api] cb op=${label} ms=${ms} attempts=${attempts} opSeq=${opSeq} first=${opSeq === 1 ? 1 : 0}` +
      ` handleAgeMs=${cbHandleAgeMs()} ok=${ok ? 1 : 0}${code ? ` code=${code}` : ''}` +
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

/** 条件计数（只读；仅在 with_total=1 时调用）。 */
async function readCount(db, collection, where) {
  return runDbRead(`count:${collection}`, db, async (handle) => {
    let ref = handle.collection(collection)
    if (Object.keys(where).length > 0) ref = ref.where(where)
    const res = await ref.count()
    return typeof res.total === 'number' ? res.total : 0
  })
}

/** 查询串单值（`req.url` 优先、兼容 `req.query`；数组取首个）。 */
function queryValue(req, name) {
  const raw = getSearchParams(req).get(name)
  return typeof raw === 'string' ? raw.trim() : ''
}

/** `/api/v1/seals` 之后的路径段（去空段、%-解码；解码失败保留原文）。 */
function pathSegments(req) {
  const pathname = String((req && req.url) || '').split('?')[0]
  const marker = '/seals'
  const at = pathname.indexOf(marker)
  if (at === -1) return []
  return pathname
    .slice(at + marker.length)
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch (error) {
        return segment
      }
    })
}

/**
 * 请求形态：`'list'`（无 id）／`'item'`（`?id=` 或 URL 单段）／`'unknown'`（其余段数）。
 * @returns {'list'|'item'|'unknown'}
 */
export function sealShapeOf(req) {
  const fromQuery = queryValue(req, 'id')
  if (fromQuery !== '') return 'item'
  const segments = pathSegments(req)
  if (segments.length === 0) return 'list'
  if (segments.length === 1) return 'item'
  return 'unknown'
}

/** 请求的玺印 id（`?id=` 优先，其次 URL 段）。 */
export function sealIdOf(req) {
  const fromQuery = queryValue(req, 'id')
  if (fromQuery !== '') return fromQuery
  const segments = pathSegments(req)
  return segments.length === 1 ? segments[0] : ''
}

/** 按 `sealId` 分组 `xiai_faces` 行（键为字符串，空键丢弃）。 */
function groupFacesBySeal(faces) {
  const map = new Map()
  for (const face of faces) {
    const sealId = readString(face && face.sealId)
    if (sealId === null || sealId === '') continue
    if (!map.has(sealId)) map.set(sealId, [])
    map.get(sealId).push(face)
  }
  return map
}

const NOT_FOUND_BODY = { ok: false, reason: 'NOT_FOUND', message: '玺印条目不存在。' }

/**
 * 分页列表（A25）：data 公共 4 键 `{ items, limit, next_cursor, has_more }`，
 * `with_total=1` 时追加 `total`；items 已含每方影像。
 */
export function createSealsHandler(options = {}) {
  return createRouteHandler('v1/seals', {
    methods: ['GET'],
    db: options.db || null,
    run: async ({ req, db }) => {
      const params = getSearchParams(req)
      assertRouteParam(params)
      const paging = parseCollectionPaging(req, { allowedParams: LIST_ALLOWED_PARAMS })
      const sorts = parseSort(params)
      const fields = parseFields(params)
      const where = parseFilters(params)

      // 多取一行判 has_more（避免每次翻页都做全表 count）
      const probeLimit = paging.limit > 0 ? paging.limit + 1 : 0
      const [rows, total] = await Promise.all([
        readPage(db, COLLECTION, { where, sorts, offset: paging.offset, limit: probeLimit }),
        paging.withTotal ? readCount(db, COLLECTION, where) : Promise.resolve(null)
      ])

      const hasMore = paging.limit > 0 && rows.length > paging.limit
      const pageRows = hasMore ? rows.slice(0, paging.limit) : rows
      const ids = pageRows.map((row) => readId(row)).filter((id) => id !== null && id !== '')
      const faces = ids.length === 0 ? [] : await fetchWhereIn(db, FACE_COLLECTION, 'sealId', ids)
      const bySeal = groupFacesBySeal(faces)

      const data = {
        items: pageRows.map((row) =>
          applyFields(projectSeal(row, bySeal.get(readId(row)) || []), fields)
        ),
        limit: paging.limit,
        next_cursor: hasMore ? encodeCursor(paging.offset + paging.limit) : '',
        has_more: hasMore
      }
      if (paging.withTotal) data.total = total === null ? 0 : total
      return { status: 200, body: { ok: true, data } }
    }
  })
}

/** 单条（A26）：命中 ⇒ 200 单对象；未命中 ⇒ 404（**不 500**）；参数严格白名单。 */
export function createSealItemHandler(options = {}) {
  return createRouteHandler('v1/seals/{id}', {
    methods: ['GET'],
    db: options.db || null,
    run: async ({ req, db }) => {
      const params = getSearchParams(req)
      assertRouteParam(params)
      assertOnlyParams(params, ITEM_ALLOWED_PARAMS)
      const fields = parseFields(params)
      const id = sealIdOf(req)
      if (id === '') return { status: 404, body: NOT_FOUND_BODY }
      const rows = await fetchWhereIn(db, COLLECTION, 'id', [id], 1)
      const doc = rows[0]
      if (!doc) return { status: 404, body: NOT_FOUND_BODY }
      const faces = await fetchWhereIn(db, FACE_COLLECTION, 'sealId', [id])
      return { status: 200, body: { ok: true, data: applyFields(projectSeal(doc, faces), fields) } }
    }
  })
}

/**
 * 单入口分派器：`?id=` 优先 ⇒ 单条；否则列表；未识别段数 ⇒ 404（与全站兜底同信封）。
 * 两个子 handler 各自带方法门 ⇒ `Allow: GET` 与 405 文案一致。
 */
export function createSealsCatchAllHandler(options = {}) {
  const list = createSealsHandler(options)
  const item = createSealItemHandler(options)

  return async function handler(req, res) {
    const shape = sealShapeOf(req)
    if (shape === 'list') return list(req, res)
    if (shape === 'item') return item(req, res)
    return failWith(res, 404, 'NOT_FOUND')
  }
}

export default createSealsCatchAllHandler()
