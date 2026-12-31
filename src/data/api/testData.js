/**
 * ============================================================================
 * 内测页数据适配层 —— `GET /api/test-data` 的前端唯一实现
 *
 * 端点（回包契约已冻结，与后端并行实现方对齐）：
 *   GET /api/test-data?op=list&q=&category=&era=&dynasty=&author=&limit=&offset=
 *     200 `{ ok:true, data:{ total, limit, offset, has_more, items, authors } }`
 *        data 恰 6 键；authors 每项恰 2 键 `name` / `count`；
 *        items 每项恰 13 键（见 normalizeFace）。
 *   GET /api/test-data?op=detail&fid=
 *     200 `{ ok:true, data:{ item, related } }`（data 恰 2 键；related 为数组，每项同 13 键）
 *   GET /api/test-data?op=random&category=
 *     200 `{ ok:true, data:{ item } }`（data 恰 1 键）
 *   GET /api/test-data?op=refine&base=
 *     200 `{ ok:true, data:{ items } }`；items 每项恰 2 键 `{ base, assets }`，
 *     assets 恰 3 键 `t35` / `t55` / `t75`（xiai_images 的 `img-<sha16>` 资产 id），
 *     base 升序；`base` 可选（缺省全量），查无 404
 *   失败信封 `{ ok:false, reason, message }`（任何 HTTP ≥ 400 或 ok:false ⇒ 结构化失败）
 *
 *   GET /api/seal-image?asset=<image_asset>&w=<n>   印章缩图（w=400 卡片 / 800 详情 / 200 缩略）
 *
 * 纪律（与 src/data/api/seals.js 同口径）：
 *   ① 本层零演示数据、零回落：服务端说什么就是什么；失败一律**抛结构化 Error**
 *      （`ok:false` + `reason` + `message` + 请求读数），**不得静默折成空数组**；
 *   ② 字段只做白名单投影（13 键逐键显式化）；服务端缺值按契约：字符串空串、数值 null；
 *   ③ 本页接口在 `/api/test-data`（根路径），与本仓其余适配层的 `/api/v1` 基址不同
 *      ⇒ 不复用 auth.js 的 request()（它会拼 API_BASE_URL），此处自写小型 fetch 封装；
 *   ④ 图像 URL 只做字符串拼接（同源相对路径），不发请求、不校验存在性。
 * ============================================================================
 */

/** 数据端点（根路径，逐字）。 */
export const TEST_DATA_PATH = '/api/test-data'

/** 印章缩图端点（根路径，逐字）。 */
export const SEAL_IMAGE_PATH = '/api/seal-image'

/** item 的 13 键封闭字段面（顺序即契约顺序）。 */
export const FACE_FIELDS = Object.freeze([
  'fid', 'seal_id', 'seal_name', 'transcription', 'author', 'dynasty',
  'seal_type', 'seal_class', 'face_style', 'text_len',
  'image_asset', 'width_mm', 'height_mm',
])

/** list 回包 data 的 6 键封闭字段面。 */
export const LIST_DATA_FIELDS = Object.freeze([
  'total', 'limit', 'offset', 'has_more', 'items', 'authors',
])

/** category 值域（古璽 / 流派印 / 近现代篆刻，与查字页 era 页签同一套桶）。 */
export const TEST_CATEGORY = Object.freeze({ ANCIENT: 'ancient', SCHOOL: 'school', MODERN: 'modern' })

/** era 值域（古玺 / 明清流派印 / 近现代篆刻）。 */
export const TEST_ERA = Object.freeze({ ANCIENT: 'ancient', MINGQING: 'mingqing', MODERN: 'modern' })

/** 本地 reason（网络层失败 / 响应不可解析；非服务端枚举）。 */
export const TEST_LOCAL_REASON = Object.freeze({
  NETWORK_ERROR: 'NETWORK_ERROR',
  INVALID_RESPONSE: 'INVALID_RESPONSE',
})

/** 状态码 → 兜底 reason（服务端未给 reason 时）。 */
const REASON_BY_STATUS = Object.freeze({
  400: 'INVALID_PARAM',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'NOT_CONFIGURED',
})

/** 造结构化失败（与 auth.js createApiError 同形读数；本层独立、不拼 /api/v1 基址）。 */
export function createTestApiError(options = {}) {
  const {
    status = 0, reason, payload = null, endpoint = '', method = 'GET', cause = null,
  } = options
  const finalReason = (payload && typeof payload.reason === 'string' && payload.reason !== '')
    ? payload.reason
    : (reason || REASON_BY_STATUS[status] || 'HTTP_ERROR')
  const message = (payload && typeof payload.message === 'string' && payload.message !== '')
    ? payload.message
    : (finalReason === TEST_LOCAL_REASON.NETWORK_ERROR
      ? '网络不可用：无法连接到服务端，请检查网络后重试。'
      : `请求失败（HTTP ${status}）。`)
  const error = new Error(message)
  error.name = 'TestApiError'
  error.ok = false
  error.reason = finalReason
  error.code = finalReason
  error.httpStatus = status
  error.endpoint = endpoint
  error.method = method
  error.body = payload
  if (cause) error.cause = cause
  return error
}

/**
 * 小型 fetch 封装（只服务本页数据端点；根路径、无鉴权）。
 * @param {string} path 形如 `/api/test-data?op=list`（已含查询串）
 * @param {{fetchImpl?:Function}} [options]
 * @returns {Promise<object>} 成功 ⇒ 服务端 `payload`（`{ok:true, data:…}`）
 * @throws 结构化 Error（`ok:false` + reason + message + 请求读数）
 */
export async function fetchTestApi(path, options = {}) {
  const endpoint = path
  const doFetch = options.fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') {
    throw createTestApiError({ status: 0, reason: TEST_LOCAL_REASON.NETWORK_ERROR, endpoint })
  }
  let response = null
  try {
    response = await doFetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
    })
  } catch (cause) {
    throw createTestApiError({ status: 0, reason: TEST_LOCAL_REASON.NETWORK_ERROR, endpoint, cause })
  }
  let payload = null
  let parseError = null
  try {
    payload = await response.json()
  } catch (cause) {
    parseError = cause
  }
  if (parseError || payload === null || typeof payload !== 'object') {
    throw createTestApiError({
      status: response.status, reason: TEST_LOCAL_REASON.INVALID_RESPONSE, endpoint, cause: parseError,
    })
  }
  if (response.status >= 400 || payload.ok === false) {
    throw createTestApiError({ status: response.status, payload, endpoint })
  }
  return payload
}

/* ---------------------------------------------------------------------------
 * 字段投影（13 键逐键显式化；字符串缺值空串、数值缺值 null，不造值）
 * ------------------------------------------------------------------------- */

function stringOrEmpty(value) {
  return typeof value === 'string' ? value : ''
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** 印章条目白名单投影（13 键封闭）。结构不符（非对象）⇒ null，由调用方决定失败面。 */
export function normalizeFace(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    fid: stringOrEmpty(raw.fid),
    seal_id: stringOrEmpty(raw.seal_id),
    seal_name: stringOrEmpty(raw.seal_name),
    transcription: stringOrEmpty(raw.transcription),
    author: stringOrEmpty(raw.author),
    dynasty: stringOrEmpty(raw.dynasty),
    seal_type: stringOrEmpty(raw.seal_type),
    seal_class: stringOrEmpty(raw.seal_class),
    face_style: stringOrEmpty(raw.face_style),
    text_len: numberOrNull(raw.text_len),
    image_asset: stringOrEmpty(raw.image_asset),
    width_mm: numberOrNull(raw.width_mm),
    height_mm: numberOrNull(raw.height_mm),
  }
}

/** authors 每项恰 2 键 `name` / `count`。 */
export function normalizeAuthor(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    name: stringOrEmpty(raw.name),
    count: numberOrNull(raw.count) ?? 0,
  }
}

/** 详情附加面 30 键（顺序即表格渲染序；字段类型：字符串 / 数值 / 布尔）。 */
export const DETAIL_FIELDS = Object.freeze([
  'fid', 'seal_id', 'seal_name', 'transcription', 'transcription_chs', 'author', 'dynasty',
  'seal_type', 'seal_class', 'face_style', 'text_len',
  'width_mm', 'height_mm', 'face_px_w', 'face_px_h', 'image_px_w', 'image_px_h',
  'image_asset', 'image_bytes', 'image_sha256',
  'seal_no', 'book_id', 'page', 'pdf_page', 'plate_page',
  'source', 'local_link', 'extracted_at', 'visibility', 'marked',
])

const DETAIL_STRING_KEYS = Object.freeze([
  'fid', 'seal_id', 'seal_name', 'transcription', 'transcription_chs', 'author', 'dynasty',
  'seal_type', 'seal_class', 'face_style', 'image_asset', 'image_sha256',
  'seal_no', 'book_id', 'source', 'local_link', 'extracted_at', 'visibility',
])
const DETAIL_NUMBER_KEYS = Object.freeze([
  'text_len', 'width_mm', 'height_mm', 'face_px_w', 'face_px_h', 'image_px_w', 'image_px_h',
  'image_bytes', 'page', 'pdf_page', 'plate_page',
])

/** detail 白名单投影（30 键封闭）；结构不符 ⇒ null。 */
export function normalizeDetail(raw) {
  if (!raw || typeof raw !== 'object') return null
  const out = {}
  for (const key of DETAIL_FIELDS) {
    if (DETAIL_STRING_KEYS.includes(key)) out[key] = stringOrEmpty(raw[key])
    else if (DETAIL_NUMBER_KEYS.includes(key)) out[key] = numberOrNull(raw[key])
    else out[key] = raw[key] === true
  }
  return out
}

/* ---------------------------------------------------------------------------
 * 四个数据函数 + 一个图像 URL 拼接
 * ------------------------------------------------------------------------- */

/**
 * 列表（op=list）。
 * @param {{q?:string, category?:string, era?:string, dynasty?:string, author?:string,
 *          limit?:number, offset?:number}} [query]
 * @param {{fetchImpl?:Function}} [options]
 * @returns {Promise<{total:number, limit:number, offset:number, has_more:boolean,
 *                    items:Array<object>, authors:Array<object>}>}
 *          data 6 键照契约回传；本层不加不减键。
 */
export async function listFaces(query = {}, options = {}) {
  const params = new URLSearchParams({ op: 'list' })
  const put = (key, value) => {
    if (value === undefined || value === null || value === '') return
    params.set(key, String(value))
  }
  put('q', query.q)
  put('category', query.category)
  put('era', query.era)
  put('dynasty', query.dynasty)
  put('author', query.author)
  put('limit', query.limit)
  put('offset', query.offset)
  const payload = await fetchTestApi(`${TEST_DATA_PATH}?${params.toString()}`, options)
  const data = payload && payload.data
  if (!data || typeof data !== 'object') {
    throw createTestApiError({
      status: 200, reason: TEST_LOCAL_REASON.INVALID_RESPONSE, payload,
      endpoint: `${TEST_DATA_PATH}?${params.toString()}`,
    })
  }
  return {
    total: numberOrNull(data.total) ?? 0,
    limit: numberOrNull(data.limit) ?? 0,
    offset: numberOrNull(data.offset) ?? 0,
    has_more: Boolean(data.has_more),
    items: Array.isArray(data.items) ? data.items.map(normalizeFace).filter(Boolean) : [],
    authors: Array.isArray(data.authors) ? data.authors.map(normalizeAuthor).filter(Boolean) : [],
  }
}

/**
 * 详情（op=detail）。
 * @param {string} fid
 * @param {{fetchImpl?:Function}} [options]
 * @returns {Promise<{item:object, related:Array<object>, detail:object|null}>} data 恰 3 键（item / related / detail）
 */
export async function getFaceDetail(fid, options = {}) {
  const id = typeof fid === 'string' ? fid.trim() : String(fid ?? '').trim()
  if (!id) {
    const error = createTestApiError({
      status: 400, reason: 'INVALID_PARAM', endpoint: `${TEST_DATA_PATH}?op=detail`,
      payload: { ok: false, reason: 'INVALID_PARAM', message: '缺少 fid。' },
    })
    throw error
  }
  const path = `${TEST_DATA_PATH}?op=detail&fid=${encodeURIComponent(id)}`
  const payload = await fetchTestApi(path, options)
  const data = payload && payload.data
  const item = data && normalizeFace(data.item)
  if (!item) {
    throw createTestApiError({
      status: 200, reason: TEST_LOCAL_REASON.INVALID_RESPONSE, payload, endpoint: path,
    })
  }
  return {
    item,
    related: Array.isArray(data.related) ? data.related.map(normalizeFace).filter(Boolean) : [],
    detail: normalizeDetail(data.detail),
  }
}

/**
 * 随机一枚（op=random，可加 category）。
 * @param {{category?:string}} [query]
 * @param {{fetchImpl?:Function}} [options]
 * @returns {Promise<{item:object}>} data 恰 1 键
 */
export async function randomFace(query = {}, options = {}) {
  const params = new URLSearchParams({ op: 'random' })
  if (query.category !== undefined && query.category !== null && query.category !== '') {
    params.set('category', String(query.category))
  }
  const path = `${TEST_DATA_PATH}?${params.toString()}`
  const payload = await fetchTestApi(path, options)
  const data = payload && payload.data
  const item = data && normalizeFace(data.item)
  if (!item) {
    throw createTestApiError({
      status: 200, reason: TEST_LOCAL_REASON.INVALID_RESPONSE, payload, endpoint: path,
    })
  }
  return { item }
}

/**
 * refine 三档清单（op=refine，可加 base 只取一件）。
 * @param {{base?:string}} [query]
 * @param {{fetchImpl?:Function}} [options]
 * @returns {Promise<Array<{base:string, assets:{t35:string, t55:string, t75:string}}>>}
 *          items 每项恰 2 键；assets 恰 3 键（顺序 t35/t55/t75）；base 升序照服务端回传。
 */
export async function listRefine(query = {}, options = {}) {
  const params = new URLSearchParams({ op: 'refine' })
  if (query.base !== undefined && query.base !== null && String(query.base).trim() !== '') {
    params.set('base', String(query.base).trim())
  }
  const path = `${TEST_DATA_PATH}?${params.toString()}`
  const payload = await fetchTestApi(path, options)
  const data = payload && payload.data
  if (!data || !Array.isArray(data.items)) {
    throw createTestApiError({
      status: 200, reason: TEST_LOCAL_REASON.INVALID_RESPONSE, payload, endpoint: path,
    })
  }
  return data.items.map(normalizeRefineItem).filter(Boolean)
}

/** refine 一件的白名单投影（恰 2 键 base / assets；assets 恰 3 键，缺值空串）。 */
function normalizeRefineItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const assets = raw.assets && typeof raw.assets === 'object' ? raw.assets : {}
  return {
    base: stringOrEmpty(raw.base),
    assets: {
      t35: stringOrEmpty(assets.t35),
      t55: stringOrEmpty(assets.t55),
      t75: stringOrEmpty(assets.t75),
    },
  }
}

/**
 * 印章缩图 URL（只拼字符串，不发请求）。
 * `asset` 为空 ⇒ 返回空串，由调用方渲染纯 CSS 占位（不请求）。
 * @param {string} asset item.image_asset
 * @param {number} w 宽（卡片 400 / 详情 800 / 缩略 200）
 */
export function sealImageUrl(asset, w = 400) {
  const id = typeof asset === 'string' ? asset.trim() : ''
  if (!id) return ''
  const width = Number.isFinite(Number(w)) && Number(w) > 0 ? Math.trunc(Number(w)) : 400
  return `${SEAL_IMAGE_PATH}?asset=${encodeURIComponent(id)}&w=${width}`
}
