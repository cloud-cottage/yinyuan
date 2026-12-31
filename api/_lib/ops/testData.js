/**
 * `api/_lib/ops/testData.js` —— /test 内测页后端数据面（公开只读）。
 *
 * ★ 单 handler：`createTestDataHandler`（列表 / 单条 / 随机 / refine 三档，云库只读），
 *   经 `/api/site-stats` 的 `__op` 分发层接入（`/api/test-data` → `?__op=test-data`）。
 * ★ 列表 / 详情 / 随机**只读 `xiai_faces`**（绝不碰任何 `*_imports` 集合）；
 *   `op=refine` 读 `xiai_images`（source 前缀 `refine-v1:` 的 refine 三档成品行）。
 * ★ 响应信封与缓存口径：**恒 `no-store`**（改用 `respond.js` 的 ok/fail，不用 site-stats
 *   自带的边缘周更 `sendJson`）；成功顶层恰 `{ ok, data }`，失败顶层恰 `{ ok, reason, message }`；
 *   reason 只取 `respond.js::REASONS` 既有值，message 取 `MESSAGES`（缺 `INVALID_PARAM`
 *   键时回落 `MESSAGES.INTERNAL_ERROR` —— 与 `failWith` 同款）。
 * ★ 安全红线：回包与日志绝不出现临时签名 URL、桶名、env 名、堆栈。
 */
import { getDb, isCloudBaseConfigured } from '../cloudbase.js'
import { handlePreflight } from '../cors.js'
import { MESSAGES, REASONS, failWith, ok as okEnvelope } from '../respond.js'

/* ── 常量 ───────────────────────────────────────────────────────── */

const ANCIENT_DYNASTIES = ['商周暨春秋', '戰國', '秦', '漢', '魏晉', '隋唐', '宋元']
const SCHOOL_DYNASTIES = ['明早中期', '晚明', '清初', '清中期', '晚清', '民國', '新中國', '當代']
const MODERN_DYNASTIES = ['民國', '新中國', '當代']

const MAX_Q_LEN = 32
const DEFAULT_LIMIT = 24
const MIN_LIMIT = 1
const MAX_LIMIT = 40
const MAX_FID_LEN = 40
const AUTHORS_MAX = 20
const AUTHORS_SAMPLE = 100

/** refine 三档成品行（`xiai_images.source` 前缀 + 档位值域，契约冻结）。 */
const REFINE_SOURCE_PREFIX = 'refine-v1:'
const REFINE_SOURCE_RE = /^refine-v1:([^:]+):(t35|t55|t75)$/
const REFINE_TIERS = Object.freeze(['t35', 't55', 't75'])
const REFINE_ROW_LIMIT = 300
const REFINE_BASE_RE = /^[0-9A-Za-z_-]{1,32}$/

const LIST_ALLOWED_PARAMS = new Set(['op', 'q', 'category', 'era', 'dynasty', 'author', 'limit', 'offset', '__op'])
const DETAIL_ALLOWED_PARAMS = new Set(['op', 'fid', '__op'])
const RANDOM_ALLOWED_PARAMS = new Set(['op', 'category', 'era', '__op'])
const REFINE_ALLOWED_PARAMS = new Set(['op', 'base', '__op'])

const ITEM_KEYS = Object.freeze([
  'fid',
  'seal_id',
  'seal_name',
  'transcription',
  'author',
  'dynasty',
  'seal_type',
  'seal_class',
  'face_style',
  'text_len',
  'image_asset',
  'width_mm',
  'height_mm'
])

/* ── 响应（恒 no-store，失败信封恰 3 键） ─────────────────────────── */

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.end(JSON.stringify(payload))
}

function fail(res, status, reason) {
  failWith(res, status, reason)
}

/* ── 参数门 ─────────────────────────────────────────────────────── */

function buildQuery(req) {
  const url = req && typeof req.url === 'string' ? req.url : ''
  const queryAt = url.indexOf('?')
  return new URLSearchParams(queryAt === -1 ? '' : url.slice(queryAt + 1))
}

function hasUnknownParam(query, allowed) {
  for (const key of query.keys()) {
    if (!allowed.has(key)) return true
  }
  return false
}

function parseIntParam(raw, { min, max, minRequired }) {
  const text = String(raw).trim()
  if (!/^-?\d+$/.test(text)) return null
  const value = Number(text)
  if (!Number.isSafeInteger(value)) return null
  if (minRequired && value < min) return null
  if (!minRequired && value < min) return null
  if (max !== undefined && value > max) return null
  return value
}

function parseCategory(raw) {
  const value = raw === null ? '' : String(raw).trim()
  if (value === '') return { kind: 'all' }
  if (value === 'ancient') return { kind: 'ancient' }
  if (value === 'school') return { kind: 'school' }
  if (value === 'misc') return { kind: 'misc' }
  return null
}

function parseEra(raw) {
  const value = raw === null ? '' : String(raw).trim()
  if (value === '') return { kind: 'all' }
  if (value === 'ancient') return { kind: 'ancient' }
  if (value === 'mingqing') return { kind: 'mingqing' }
  if (value === 'modern') return { kind: 'modern' }
  return null
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/* ── 行投影（item 恰 13 键） ────────────────────────────────────── */

function toIntOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null
}

function toNumOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function str(value) {
  return typeof value === 'string' ? value : ''
}

/** xiai 侧「无图」哨兵值（占位资产名）：不外发 ⇒ 按空资产处理，前端落 CSS 占位、不发图请求。 */
const PLACEHOLDER_ASSET = 'img-placeholder-seal-no-image'

function projectItem(row) {
  const textLen = toIntOrNull(row.text_len)
  const rawAsset = str(row.face_image_id)
  return {
    fid: str(row.fid) || str(row._id),
    seal_id: str(row.sealId) || str(row.stamp_id),
    seal_name: str(row.seal_name),
    transcription: str(row.transcription),
    author: str(row.author),
    dynasty: str(row.dynasty),
    seal_type: str(row.seal_type),
    seal_class: str(row.seal_class),
    face_style: str(row.face_style),
    text_len: textLen === null ? null : textLen,
    image_asset: rawAsset === PLACEHOLDER_ASSET ? '' : rawAsset,
    width_mm: toNumOrNull(row.face_width_mm),
    height_mm: toNumOrNull(row.face_height_mm)
  }
}

/* ── 过滤条件组装（只读 xiai_faces） ────────────────────────────── */

function buildFilters(query, { includeAuthor }) {
  const and = [{ face_image_id: { $ne: null } }]

  const q = query.get('q') === null ? '' : String(query.get('q')).trim()
  if (q.length > MAX_Q_LEN) return null

  const category = parseCategory(query.get('category'))
  if (category === null) return null
  const era = parseEra(query.get('era'))
  if (era === null) return null

  const dynasty = query.get('dynasty') === null ? '' : String(query.get('dynasty')).trim()
  const author = query.get('author') === null ? '' : String(query.get('author')).trim()

  // 三个大分类（古璽 / 流派印 / 雜項）＝ 确定性、互斥、全覆盖：
  //   **大類（seal_class）优先**（值域封闭三值 古璽 / 流派印 / 雜項；2026-12-30 已把 6346 行朝代/大類皆空的面赋值 `古璽`）；
  //   大類为空串 `''` 时才按朝代回退（先秦～宋元 ⇒ 古璽；明清～民國/當代 ⇒ 流派印；其余 ⇒ 雜項）。
  if (category.kind === 'ancient') {
    and.push({
      $or: [
        { seal_class: '古璽' },
        { seal_class: '', dynasty: { $in: ANCIENT_DYNASTIES } }
      ]
    })
  } else if (category.kind === 'school') {
    and.push({
      $or: [
        { seal_class: '流派印' },
        { seal_class: '', dynasty: { $in: SCHOOL_DYNASTIES } }
      ]
    })
  } else if (category.kind === 'misc') {
    and.push({
      $or: [
        { seal_class: '雜項' },
        { seal_class: '', dynasty: { $nin: [...ANCIENT_DYNASTIES, ...SCHOOL_DYNASTIES] } }
      ]
    })
  }

  // era 三态（与 category 同口径：大類优先，空串按朝代回退）：
  //   ancient  ⇒ 古璽 bucket；mingqing ⇒ 流派印 bucket；modern ⇒ 朝代 民國/新中國/當代（时间片）。
  //   2026-12-30 赋值后 6346 行 dynasty 为空，旧「纯朝代」过滤会让古璽面在搜索里查不到（搜索「坏的」根因之一）。
  if (era.kind === 'ancient') {
    and.push({
      $or: [
        { seal_class: '古璽' },
        { seal_class: '', dynasty: { $in: ANCIENT_DYNASTIES } }
      ]
    })
  } else if (era.kind === 'mingqing') {
    and.push({
      $or: [
        { seal_class: '流派印' },
        { seal_class: '', dynasty: { $in: SCHOOL_DYNASTIES } }
      ]
    })
  } else if (era.kind === 'modern') {
    and.push({ dynasty: { $in: MODERN_DYNASTIES } })
  }

  if (dynasty !== '') and.push({ dynasty })
  if (author !== '') and.push({ author })

  return { and, q }
}

function composeFilter(built) {
  return built.and.length === 1 ? built.and[0] : { $and: built.and }
}

function dbRegex(text) {
  return { $regex: text, $options: 'i' }
}

/* ── list：基础过滤 + 稳定分页 + authors 聚合 ────────────────────── */

async function readList(db, query) {
  const limitRaw = query.get('limit')
  const limit = limitRaw === null ? DEFAULT_LIMIT : parseIntParam(limitRaw, { min: MIN_LIMIT, max: MAX_LIMIT, minRequired: true })
  if (limit === null) return { error: REASONS.INVALID_PARAM }

  const offsetRaw = query.get('offset')
  const offset = offsetRaw === null ? 0 : parseIntParam(offsetRaw, { min: 0, minRequired: true })
  if (offset === null) return { error: REASONS.INVALID_PARAM }

  const built = buildFilters(query, { includeAuthor: true })
  if (built === null) return { error: REASONS.INVALID_PARAM }
  const { and, q } = built
  const filter = composeFilter(built)

  const qFilter = q === '' ? {} : { $or: [{ seal_name: dbRegex(escapeRegExp(q)) }, { transcription: dbRegex(escapeRegExp(q)) }] }
  const fullFilter = q === '' ? filter : { $and: [filter, qFilter] }

  const collection = db.collection('xiai_faces')
  const totalRes = await collection.where(fullFilter).count()
  const total = typeof totalRes.total === 'number' ? totalRes.total : 0

  const rowsRes = await collection
    .where(fullFilter)
    .orderBy('fid', 'asc')
    .skip(offset)
    .limit(limit)
    .get()
  const items = (rowsRes.data || []).map(projectItem)

  // authors 聚合：应用 q、category、era、dynasty，但不应用 author 过滤
  const builtNoAuthor = buildFilters(query, { includeAuthor: false })
  const filterNoAuthor = composeFilter(builtNoAuthor)
  const fullFilterNoAuthor = q === '' ? filterNoAuthor : { $and: [filterNoAuthor, qFilter] }
  const authorsRes = await collection.where(fullFilterNoAuthor).orderBy('fid', 'asc').limit(AUTHORS_SAMPLE).get()
  const authorCount = new Map()
  for (const row of authorsRes.data || []) {
    const name = str(row.author).trim()
    if (name === '' || name === '佚名') continue
    authorCount.set(name, (authorCount.get(name) || 0) + 1)
  }
  const authors = [...authorCount.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, AUTHORS_MAX)

  return {
    data: {
      total,
      limit,
      offset,
      has_more: offset + items.length < total,
      items,
      authors
    }
  }
}

/* ── detail / random ────────────────────────────────────────────── */

async function readDetail(db, query) {
  const fidRaw = query.get('fid')
  const fid = fidRaw === null ? '' : String(fidRaw).trim()
  if (fid === '' || fid.length > MAX_FID_LEN) return { error: REASONS.INVALID_PARAM }

  const collection = db.collection('xiai_faces')
  const res = await collection.where({ fid }).limit(1).get()
  const row = res.data && res.data[0]
  if (!row) return { error: REASONS.NOT_FOUND }

  const item = projectItem(row)
  let related = []
  const sealId = str(row.sealId) || str(row.stamp_id)
  if (sealId !== '') {
    const relatedRes = await collection
      .where({ sealId, face_image_id: { $ne: null }, fid: { $ne: fid } })
      .orderBy('fid', 'asc')
      .limit(4)
      .get()
    related = (relatedRes.data || []).map(projectItem)
  }

  return { data: { item, related, detail: projectDetail(row) } }
}

/**
 * 详情附加面（`op=detail` 的 `detail` 对象，30 键；缺值统一 '' / null / false）。
 * 只做白名单投影：沿用 xiai_faces 行的原字段，不外发 system 键（`_id` / `meta` / `schema` 等）。
 */
const DETAIL_FIELDS = Object.freeze([
  'fid', 'seal_id', 'seal_name', 'transcription', 'transcription_chs', 'author', 'dynasty',
  'seal_type', 'seal_class', 'face_style', 'text_len',
  'width_mm', 'height_mm', 'face_px_w', 'face_px_h', 'image_px_w', 'image_px_h',
  'image_asset', 'image_bytes', 'image_sha256',
  'seal_no', 'book_id', 'page', 'pdf_page', 'plate_page',
  'source', 'local_link', 'extracted_at', 'visibility', 'marked',
])

function projectDetail(row) {
  const rawAsset = str(row.face_image_id)
  return {
    fid: str(row.fid) || str(row._id),
    seal_id: str(row.sealId) || str(row.stamp_id),
    seal_name: str(row.seal_name),
    transcription: str(row.transcription),
    transcription_chs: str(row.transcription_chs),
    author: str(row.author),
    dynasty: str(row.dynasty),
    seal_type: str(row.seal_type),
    seal_class: str(row.seal_class),
    face_style: str(row.face_style),
    text_len: toIntOrNull(row.text_len),
    width_mm: toNumOrNull(row.face_width_mm),
    height_mm: toNumOrNull(row.face_height_mm),
    face_px_w: toNumOrNull(row.face_width),
    face_px_h: toNumOrNull(row.face_height),
    image_px_w: toNumOrNull(row.width),
    image_px_h: toNumOrNull(row.height),
    image_asset: rawAsset === PLACEHOLDER_ASSET ? '' : rawAsset,
    image_bytes: toNumOrNull(row.image_bytes),
    image_sha256: str(row.image_sha256),
    seal_no: str(row.seal_no),
    book_id: str(row.book_id),
    page: toNumOrNull(row.page),
    pdf_page: toNumOrNull(row.pdf_page),
    plate_page: toNumOrNull(row.plate_page),
    source: str(row.source),
    local_link: str(row.local_link),
    extracted_at: str(row.extracted_at),
    visibility: str(row.visibility),
    marked: row.marked === true,
  }
}

async function readRandom(db, query) {
  const built = buildFilters(query, { includeAuthor: true })
  if (built === null) return { error: REASONS.INVALID_PARAM }
  const { q } = built
  const filter = composeFilter(built)
  const qFilter = q === '' ? {} : { $or: [{ seal_name: dbRegex(escapeRegExp(q)) }, { transcription: dbRegex(escapeRegExp(q)) }] }
  const fullFilter = q === '' ? filter : { $and: [filter, qFilter] }

  const collection = db.collection('xiai_faces')
  const totalRes = await collection.where(fullFilter).count()
  const total = typeof totalRes.total === 'number' ? totalRes.total : 0
  if (total === 0) return { error: REASONS.NOT_FOUND }

  const offset = Math.floor(Math.random() * total)
  const res = await collection
    .where(fullFilter)
    .orderBy('fid', 'asc')
    .skip(offset)
    .limit(1)
    .get()
  const row = res.data && res.data[0]
  if (!row) return { error: REASONS.NOT_FOUND }
  return { data: { item: projectItem(row) } }
}

/* ── refine：xiai_images 的 refine-v1 三档成品行 → 按 base 分组 ──── */

/**
 * `xiai_images` 行的 source 解析：`refine-v1:<base>:<tier>`。
 * 形态不符 ⇒ null（行照常跳过，不整批失败）。
 */
function parseRefineSource(source) {
  const m = REFINE_SOURCE_RE.exec(source)
  if (m === null) return null
  return { base: m[1], tier: m[2] }
}

/** 一件的三档资产（assets 恰 3 键，按 REFINE_TIERS 顺序；缺失档为 ''）。 */
function refineGroup(base) {
  const assets = {}
  for (const tier of REFINE_TIERS) assets[tier] = ''
  return { base, assets }
}

/**
 * refine 三档清单：`xiai_images` 里 source 前缀 `refine-v1:` 的行，
 * 解析 source 得 base / tier，按 base 分组（每件恰 `{ base, assets }` 2 键），
 * base 按字符串升序（与 `_id`（img-<sha16>）词形、前端稳定序一致）。
 *
 * ★ 可选参数 `base`：只回该件（形态 `[0-9A-Za-z_-]{1,32}`，否则 400）；
 *   无命中 ⇒ 404 NOT_FOUND。缺省全量。
 */
async function readRefine(db, query) {
  const baseRaw = query.get('base')
  const base = baseRaw === null ? '' : String(baseRaw).trim()
  if (base !== '' && !REFINE_BASE_RE.test(base)) return { error: REASONS.INVALID_PARAM }

  const filter = { source: { $regex: `^${REFINE_SOURCE_PREFIX}` } }
  const collection = db.collection('xiai_images')
  const rowsRes = await collection.where(filter).limit(REFINE_ROW_LIMIT).get()
  const rows = rowsRes.data || []

  const groups = new Map()
  for (const row of rows) {
    const parsed = parseRefineSource(str(row.source))
    if (parsed === null) continue
    if (base !== '' && parsed.base !== base) continue
    const id = str(row._id)
    if (id === '') continue
    let group = groups.get(parsed.base)
    if (group === undefined) {
      group = refineGroup(parsed.base)
      groups.set(parsed.base, group)
    }
    // 同 base 同 tier 多行 ⇒ 先到先得（上传幂等口径）
    if (group.assets[parsed.tier] === '') group.assets[parsed.tier] = id
  }

  const items = [...groups.values()].sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0))
  if (base !== '' && items.length === 0) return { error: REASONS.NOT_FOUND }
  return { data: { items } }
}

/* ── 处理器工厂 ─────────────────────────────────────────────────── */

export function createTestDataHandler(options = {}) {
  const dbOption = options.db || null

  return async function handler(req, res) {
    try {
      if (handlePreflight(req, res)) return undefined
      const method = String((req && req.method) || 'GET').toUpperCase()
      if (method !== 'GET') {
        if (typeof res.setHeader === 'function') res.setHeader('Allow', 'GET')
        return fail(res, 405, REASONS.METHOD_NOT_ALLOWED)
      }
      if (!dbOption && !isCloudBaseConfigured()) return fail(res, 503, REASONS.NOT_CONFIGURED)

      const query = buildQuery(req)
      const op = query.get('op') === null ? '' : String(query.get('op')).trim()

      if (op === 'list') {
        if (hasUnknownParam(query, LIST_ALLOWED_PARAMS)) return fail(res, 400, REASONS.INVALID_PARAM)
        const result = await readList(dbOption || getDb(), query)
        if (result.error) return fail(res, result.error === REASONS.NOT_FOUND ? 404 : 400, result.error)
        return okEnvelope(res, result.data)
      }
      if (op === 'detail') {
        if (hasUnknownParam(query, DETAIL_ALLOWED_PARAMS)) return fail(res, 400, REASONS.INVALID_PARAM)
        const result = await readDetail(dbOption || getDb(), query)
        if (result.error) return fail(res, result.error === REASONS.NOT_FOUND ? 404 : 400, result.error)
        return okEnvelope(res, result.data)
      }
      if (op === 'random') {
        if (hasUnknownParam(query, RANDOM_ALLOWED_PARAMS)) return fail(res, 400, REASONS.INVALID_PARAM)
        const result = await readRandom(dbOption || getDb(), query)
        if (result.error) return fail(res, result.error === REASONS.NOT_FOUND ? 404 : 400, result.error)
        return okEnvelope(res, result.data)
      }
      if (op === 'refine') {
        if (hasUnknownParam(query, REFINE_ALLOWED_PARAMS)) return fail(res, 400, REASONS.INVALID_PARAM)
        const result = await readRefine(dbOption || getDb(), query)
        if (result.error) return fail(res, result.error === REASONS.NOT_FOUND ? 404 : 400, result.error)
        return okEnvelope(res, result.data)
      }
      return fail(res, 400, REASONS.INVALID_PARAM)
    } catch (error) {
      console.error('[api/test-data] INTERNAL_ERROR', (error && error.name) || 'Error')
      return fail(res, 500, REASONS.INTERNAL_ERROR)
    }
  }
}
