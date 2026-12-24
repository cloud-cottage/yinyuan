/**
 * ============================================================================
 * 玺印适配层（A25 / A26）—— `GET /api/v1/seals` 的前端唯一实现
 *
 * ★ 公开只读面（服务端已上线，2026-10-19 函数合并后经 `api/console/index.js` `?op=seals`
 *   分派，对外 URL 逐字不变）：`GET /api/v1/seals`（含 `/seals/{id}`）无会话即 200
 *   （营销首页样例区是未登录页面）⇒ 本层一律 `authed: false`（标成 `true` 会在本地直接
 *   401、请求根本不发，未登录访客只看到「读取失败」）。
 *
 * 端点（`/seals/{id}` 由 vercel.json rewrite 折成 `?id=`，URL 形态对外可用）：
 *   GET /api/v1/seals?limit=&offset=&with_total=1
 *                                      200 `{ ok:true, data:{ items:[Seal], limit, next_cursor,
 *                                            has_more, total } }`（`total` 仅 `with_total=1` 时下发）
 *   GET /api/v1/seals/{id}             200 `{ ok:true, data:{…Seal} }`
 *   400 INVALID_PARAM / 404 NOT_FOUND「玺印条目不存在。」/ 405 / 503 NOT_CONFIGURED
 *
 * ★ 查询参数严格白名单：未知参数一律 400 ⇒ 本层只发 `limit` / `offset` / `with_total=1`
 *   （三者都在白名单内）。**不得**再拼任何白名单外参数。
 *
 * ★ 分页参数映射（页面契约不变）：页面传 `{page,pageSize}` ⇒ 本层换算
 *   `offset=(page-1)*pageSize`、`limit=pageSize`；服务端 `limit` 缺省 50、上限 200
 *   （超出**截断不报错**）⇒ 以**响应里的** `limit` 为准回给页面，`offset` 用本次请求值
 *   （新回包 data 只有 `items/limit/next_cursor/has_more[, total]`，**不再回 offset**）。
 *   服务端不回 `page/pageSize/totalPages`，由本层按响应读数回算（与 mock 分页信封同形，
 *   D2 护栏：`{items,total,page,pageSize,totalPages}`，不得为裸数组）。
 *
 * ★ 页面筛选（`{keyword,dynasty,material,sealType}`）：服务端本端点只支持 `dynasty` /
 *   `seal_type` 两个等值筛选项，且本层入参口径（自由文本 keyword / material 等）与之不同义
 *   ⇒ 本层**丢弃**（「形状不支持就丢弃、不透传」纪律，与 `ledger.js` 同口径），不做客户端
 *   半量过滤（只对当页过滤会给出错误的总数）。待服务端支持同义参数后在此层补映射（页面零改动）。
 *
 * ★ 字段面（★ B2b 新标准：`fc0c759` 起线格式由 camelCase 整体换到 **snake_case**）：
 *   服务端 item 17 键封闭 `id / seal_code / seal_name / transcription / dynasty / author /
 *   material / shape / seal_type / seal_style / size_mm / bbox / rights_status /
 *   review_status / created_at / updated_at / assets`，`assets[]` 每元素 5 键封闭
 *   `asset_id / kind / seq / width / height`。空值如实（`""` / `[]` / `null`）。
 *   本层只做**线格式改名**（snake → 对外 camel）与逐字段白名单透传，**不造字段、不补默认值**；
 *   对外内部模型与 mock 契约一字不改。`id` 与 `sealId` 同值（服务端只下发 `id`，本层两字段同取）。
 * ============================================================================
 */
import { request } from './auth.js'

/** 端点路径（相对 `API_BASE_URL`）。 */
export const SEALS_PATH = '/seals'

/** 页面缺省每页条数（与 mock `listSeals` 缺省值同值，避免两条渲染路径的分页手感不同）。 */
export const SEAL_PAGE_SIZE_DEFAULT = 12

/** 服务端分页上限（超限由服务端截断，本层以响应为准）。 */
export const SEAL_PAGE_SIZE_MAX = 200

function intOrZero(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

/** 数值或 null（服务端「命中才采用、命不中 ⇒ null」的尺寸读数如实透传）。 */
function numberOrNull(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function stringOrNull(value) {
  return typeof value === 'string' ? value : null
}

/**
 * 页面分页参数 → 端点 `limit` / `offset`。
 * 页面传 `{page,pageSize}`（首页样例区）；也兼容直接给 `{limit,offset}`。
 * 缺省每页 `SEAL_PAGE_SIZE_DEFAULT` 条（= mock 缺省 12）、页码从 1 起。
 */
export function pagingOf(page = {}) {
  const src = page && typeof page === 'object' ? page : {}
  const pageSizeGiven = Number(src.pageSize)
  const limitGiven = Number(src.limit)
  const pageGiven = Number(src.page)
  const offsetGiven = Number(src.offset)
  const pageSize = Number.isFinite(pageSizeGiven) && pageSizeGiven > 0
    ? Math.floor(pageSizeGiven)
    : (Number.isFinite(limitGiven) && limitGiven > 0 ? Math.floor(limitGiven) : SEAL_PAGE_SIZE_DEFAULT)
  const offset = Number.isFinite(offsetGiven) && offsetGiven >= 0
    ? Math.floor(offsetGiven)
    : Math.max(0, (Number.isFinite(pageGiven) && pageGiven > 0 ? Math.floor(pageGiven) : 1) - 1) * pageSize
  return { limit: pageSize, offset }
}

/**
 * 单个影像资源白名单（线格式 `{asset_id,kind,seq,width,height}`；尺寸命不中 ⇒ null）。
 * 对外仍输出 `assetId`。缺 `asset_id` ⇒ null（调用方过滤；**不造 ID**）。
 */
export function normalizeAsset(raw) {
  if (!raw || typeof raw !== 'object') return null
  const assetId = stringOrNull(raw.asset_id)
  if (assetId === null) return null
  return {
    assetId,
    kind: stringOrNull(raw.kind),
    seq: raw.seq === null || raw.seq === undefined ? null : intOrZero(raw.seq),
    width: numberOrNull(raw.width),
    height: numberOrNull(raw.height),
  }
}

/**
 * 玺印条目白名单投影（线格式 snake_case → 对外 camelCase；字段逐一显式化）。
 * 服务端没有的字段不造，缺 ⇒ null / []，如实。结构不符（非对象）⇒ null，由调用方决定空态 / 失败面。
 */
export function normalizeSeal(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = stringOrNull(raw.id)
  return {
    id,
    /** 服务端新标准只下发 `id`（无 `sealId` 别名）⇒ 同值取用。 */
    sealId: id,
    sealCode: stringOrNull(raw.seal_code),
    sealName: stringOrNull(raw.seal_name),
    transcription: stringOrNull(raw.transcription),
    dynasty: stringOrNull(raw.dynasty),
    author: stringOrNull(raw.author),
    material: stringOrNull(raw.material),
    shape: stringOrNull(raw.shape),
    sealType: stringOrNull(raw.seal_type),
    sealStyle: stringOrNull(raw.seal_style),
    sizeMm: raw.size_mm && typeof raw.size_mm === 'object' ? { ...raw.size_mm } : null,
    bbox: raw.bbox && typeof raw.bbox === 'object' ? { ...raw.bbox } : null,
    rightsStatus: stringOrNull(raw.rights_status),
    reviewStatus: stringOrNull(raw.review_status),
    createdAt: stringOrNull(raw.created_at),
    updatedAt: stringOrNull(raw.updated_at),
    assets: Array.isArray(raw.assets) ? raw.assets.map(normalizeAsset).filter(Boolean) : [],
  }
}

/**
 * A25 —— 玺印检索（分页列表）。
 * @param {{keyword?:string, dynasty?:string, material?:string, sealType?:string}} [_filter]
 *        服务端无对应查询参数 ⇒ **丢弃**（见文件头）
 * @param {{page?:number, pageSize?:number, limit?:number, offset?:number}} [page]
 * @param {{fetchImpl?:Function}} [options]
 * @returns {Promise<{items:Array<object>, total:number, limit:number, offset:number,
 *                    page:number, pageSize:number, totalPages:number, isPlaceholder:boolean}>}
 */
export async function listSeals(_filter = {}, page = {}, options = {}) {
  const { limit, offset } = pagingOf(page)
  // 严格白名单：只发 limit / offset / with_total=1（三者均在 LIST_ALLOWED_PARAMS 内）。
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    with_total: '1',
  })
  const { payload } = await request(`${SEALS_PATH}?${query.toString()}`, {
    method: 'GET', authed: false, ...options,
  })
  const data = (payload && payload.data) || {}
  const items = Array.isArray(data.items) ? data.items.map(normalizeSeal).filter(Boolean) : []
  const servedLimit = intOrZero(data.limit) || limit
  // 新回包 data 只有 `items/limit/next_cursor/has_more[, total]`，**不再回 offset** ⇒ 用本次请求值。
  const servedOffset = offset
  const total = intOrZero(data.total)
  return {
    items,
    total,
    limit: servedLimit,
    offset: servedOffset,
    /** 服务端不回页码，按响应读数回算（offset 越界 ⇒ items 空、页号仍如实）。 */
    page: Math.floor(servedOffset / servedLimit) + 1,
    pageSize: servedLimit,
    totalPages: Math.max(1, Math.ceil(total / servedLimit)),
    /** api 数据为真实值；mock 同形信封里的占位标记在 api 模式恒为 false。 */
    isPlaceholder: false,
  }
}

/**
 * A26 —— 玺印详情（单条）。
 * 空入参**本地即拒**（不发请求）：服务端把空 `?id=` 判成列表形态，本地拒才能与 mock
 * 同码（`NOT_FOUND`「玺印条目不存在」）；`id` 逐字 `encodeURIComponent`（不改写）。
 * 404 由 `request()` 按服务端信封抛 `NOT_FOUND`（与 mock 同码）。
 */
export async function getSeal(sealId, options = {}) {
  const id = typeof sealId === 'string' ? sealId.trim() : String(sealId ?? '').trim()
  if (!id) {
    const error = new Error('玺印条目不存在')
    error.code = 'NOT_FOUND'
    throw error
  }
  const { payload } = await request(`${SEALS_PATH}/${encodeURIComponent(id)}`, {
    method: 'GET', authed: false, ...options,
  })
  const seal = normalizeSeal(payload && payload.data)
  if (!seal) {
    const error = new Error('玺印条目不存在')
    error.code = 'NOT_FOUND'
    throw error
  }
  return seal
}
