/**
 * ============================================================================
 * 站点统计适配层 —— `GET /api/site-stats` 的前端唯一实现（供 `/docs` 顶部卡片）
 *
 * 端点（公开只读、不鉴权、不参与限流）：
 *   GET /api/site-stats   200 `{ ok:true, data:{ generated_at, fields, typed, dynasty_values } }`
 *   405 METHOD_NOT_ALLOWED / 503 NOT_CONFIGURED / 500 INTERNAL_ERROR
 *   （200 面带 7 天边缘周更 `Cache-Control`；本层请求仍 `cache:'no-store'`，
 *     与同目录 `request()` 同款 —— 缓不缓存由服务端与边缘说了算，本层不替它决定。）
 *
 * 职责（只三件）：
 *   ① 解**服务端信封** `{ok,data}` → 页面拿到扁平的 `{ generated_at, fields, typed, dynasty_values }`；
 *   ② 数值字段**逐字取值**：缺 / 非数 ⇒ `null`（**不补 0** —— 补了就会在界面上冒充「库里真有 0 条」）；
 *   ③ 失败即**结构化失败**（沿用 `auth.js::createApiError` 的 `ok:false + reason + httpStatus`），
 *      **不回落任何本地 mock / 演示数字**（本目录无 mock 机制，也不自创）。
 *
 * ★ 路径口径：本端点挂在 API **根**下（`/api/site-stats`），**不在 `/api/v1` 版本面**
 *   ⇒ 由 `API_BASE_URL` 去掉尾部 `/v1` 得到根再拼（`/api/v1` → `/api`；
 *   `VITE_API_BASE_URL` 为绝对地址时同样成立）。
 * ★ 零密钥：端点公开，本文件不读任何 token / key / 会话。
 * ============================================================================
 */
import { API_BASE_URL } from '@/config/env.js'
import { LOCAL_REASON, createApiError } from './auth.js'

/** API 根（`API_BASE_URL` 去尾 `/v1` 版本段）。 */
export const API_ROOT = String(API_BASE_URL || '').replace(/\/+$/, '').replace(/\/v1$/, '')

/** 端点路径（相对源；公开只读，无任何凭据）。 */
export const SITE_STATS_PATH = `${API_ROOT}/site-stats`

/** 有限数：缺 / 非数 ⇒ null（不补 0，理由见文件头 ②）。 */
function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** `generated_at`：非空字符串 ⇒ 原样；否则 null（不猜时点）。 */
function isoOrNull(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/**
 * 服务端 `payload.data` → 页面契约形状（缺块即整块置 null，不造值）。
 * @param {object|null} raw `payload.data`
 * @returns {object|null} null ＝ 结构不符（调用方按失败处理）
 */
export function normalizeSiteStats(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const fields = raw.fields && typeof raw.fields === 'object' ? raw.fields : null
  const typed = raw.typed && typeof raw.typed === 'object' ? raw.typed : null
  if (!fields || !typed) return null
  return {
    generated_at: isoOrNull(raw.generated_at),
    fields: {
      seals: numberOrNull(fields.seals),
      faces: numberOrNull(fields.faces),
      persons: numberOrNull(fields.persons),
      books: numberOrNull(fields.books),
      publishers: numberOrNull(fields.publishers),
      images: numberOrNull(fields.images),
    },
    typed: {
      seals_with_seal_name: numberOrNull(typed.seals_with_seal_name),
      seals_with_transcription: numberOrNull(typed.seals_with_transcription),
      seals_with_author: numberOrNull(typed.seals_with_author),
      seals_with_dynasty: numberOrNull(typed.seals_with_dynasty),
      faces_with_seal_name: numberOrNull(typed.faces_with_seal_name),
      faces_with_transcription: numberOrNull(typed.faces_with_transcription),
      faces_with_author: numberOrNull(typed.faces_with_author),
      faces_with_dynasty: numberOrNull(typed.faces_with_dynasty),
    },
    dynasty_values: numberOrNull(raw.dynasty_values),
  }
}

/**
 * 取站点统计（本模组唯一的 fetch，与同目录 `request()` 同一套信封 / 错误口径）。
 *
 * @param {{fetchImpl?:Function}} [options] 仅供自检注入 fetch
 * @returns {Promise<object>} 见 `normalizeSiteStats`
 * @throws 结构化失败（`ok:false` + `reason` + `httpStatus`；网络层 `NETWORK_ERROR`、
 *         不可解析 `INVALID_RESPONSE`），**不回落假数据**
 */
export async function getSiteStats(options = {}) {
  const method = 'GET'
  const endpoint = SITE_STATS_PATH
  const doFetch = options.fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') {
    throw createApiError({ status: 0, reason: LOCAL_REASON.NETWORK_ERROR, endpoint, method })
  }

  const init = {
    method,
    headers: { Accept: 'application/json' },
    // 与 `request()` 同款：不带 Cookie（公开端点，无会话可带）。
    credentials: 'omit',
    cache: 'no-store',
  }

  let response = null
  try {
    response = await doFetch(endpoint, init)
  } catch (cause) {
    throw createApiError({ status: 0, reason: LOCAL_REASON.NETWORK_ERROR, endpoint, method, cause })
  }

  let payload = null
  let parseError = null
  try {
    payload = await response.json()
  } catch (cause) {
    parseError = cause
  }
  if (parseError || payload === null || typeof payload !== 'object') {
    throw createApiError({
      status: response.status,
      reason: LOCAL_REASON.INVALID_RESPONSE,
      endpoint,
      method,
      cause: parseError,
    })
  }

  if (response.status >= 400 || payload.ok === false) {
    throw createApiError({ status: response.status, payload, endpoint, method })
  }

  const data = normalizeSiteStats(payload.data)
  if (!data) {
    throw createApiError({ status: response.status, reason: LOCAL_REASON.INVALID_RESPONSE, endpoint, method })
  }
  return data
}
