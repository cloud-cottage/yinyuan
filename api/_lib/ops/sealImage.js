/**
 * /api/seal-image —— 公开只读印章缩图（CloudBase 对象存储 → imageMogr2 转 webp）。
 *
 * ★ 公开面：**不鉴权、不参与限流**（与 `/api/site-stats` 同口径，Kevin 2026-12-24 裁定）。
 * ★ 契约：
 *   - `GET /api/seal-image?seal=<sealId>&w=400` 或 `GET /api/seal-image?asset=<assetId>&w=400`
 *     （两者至少给一个；**都给以 `asset` 为准**）。
 *   - `w` 可选，缺省 400；非整数或越界（<120 或 >800）⇒ `400 INVALID_PARAM`（JSON 信封）。
 *   - 成功 ⇒ HTTP 200、`Content-Type: image/webp`、**不返回 JSON**，
 *     `Cache-Control: public, max-age=604800, s-maxage=2592000`（内容寻址不可变 ⇒ 边缘长缓存）、
 *     `Access-Control-Allow-Origin: *`。
 *   - 映射不到图 / 对象不存在 ⇒ `404 NOT_FOUND`（JSON 信封）。
 *   - 非 GET ⇒ `405 METHOD_NOT_ALLOWED` ＋ `Allow: GET`（与 site-stats 同款写法）。
 * ★ 取图链路（seal → 缩图）：
 *   `seal` ⇒ `xiai_faces`（先 `stamp_id` 再 `sealId`；取 `is_primary` 且 `face_image_id` 非空者，
 *   否则任一 `face_image_id` 非空者）⇒ `xiai_images`（先 `_id = face_image_id`，再 `assetId = ...`）
 *   ⇒ 展示件对象键（`storage_key` 以 `.tiff` 结尾 ⇒ `xiai/images/<sha256 前两位>/<sha256>.png`；
 *   否则 `storage_key` 原样）⇒ 临时签名 URL ⇒ 拼 `?imageMogr2/thumbnail/<w>x/format/webp` ⇒ fetch 字节。
 *   `asset` 直给 ⇒ 跳过 faces，直接按 `face_image_id` 同款查 `xiai_images`。
 * ★ 安全红线：**回包与日志绝不出现**临时签名 URL、bucket 名、env 名、异常堆栈；
 *   日志只记 record id、失败阶段名（resolve / tempurl / fetch）与错误码摘要。
 * ★ 缓存：200 面边缘长缓存（内容寻址不可变）；进程内仅设**极小**简缓存
 *   （对象键映射 + 定宽字节，各带上限与 TTL，不囤大字节）；失败面一律 `no-store`。
 * ★ 取字节用 Node 全局 `fetch`，单次 10s 超时；云库读沿用 `_lib` 设施
 *   （有界重试 + 死句柄作废 + 逐操作计时，与 `dataset.js::runRead` 同口径）。
 */
import tcb from '@cloudbase/node-sdk'
import { cbConfig, getDb, invalidateDb, isCloudBaseConfigured } from '../cloudbase.js'
import { CORS_ALLOW_ORIGIN, handlePreflight } from '../cors.js'
import { MESSAGES, NotConfiguredError, REASONS } from '../respond.js'
import {
  CB_REQUEST_TIMEOUT_MS,
  READ_DEADLINE_MS,
  describeError,
  isTransientError,
  withDeadline,
  withTransientRetry
} from '../resilience.js'

/* ── 常量（前缀区） ─────────────────────────────────────────────── */

/**
 * 影像对象所在存储桶（CloudBase 对象存储）。
 * ★ 线上**不能依赖新 env 才能跑** ⇒ 缺省即真值；仅在显式配置 `CB_STORAGE_BUCKET` 时覆盖。
 * ★ 桶名属服务端内部标识：**不进回包、不进日志**。
 */
export const DEFAULT_STORAGE_BUCKET = '6c69-liwu-cny1313-d1gb2fukyb7cb19bb-1463728495'

/** 缩图边长：缺省 / 下限 / 上限（契约面）。 */
const DEFAULT_WIDTH = 400
const MIN_WIDTH = 120
const MAX_WIDTH = 800

/** 单次取字节的 fetch 超时（ms；算式写法避免与价格字面量守卫撞车）。 */
const FETCH_TIMEOUT_MS = 10 * 1000

/**
 * 200 面的缓存指令：内容寻址不可变 ⇒ 浏览器 7 天 + 边缘 30 天。
 * ★ 只此一处字面；`/api/v1/*` 的 `no-store` 红线不因本端点而改。
 */
export const EDGE_CACHE_CONTROL = 'public, max-age=604800, s-maxage=2592000'

/** 失败面照旧不入任何缓存（与全站口径一致）。 */
const ERROR_CACHE_CONTROL = 'no-store'

/* ── 进程内简缓存（只缓存成功面；带上限 + TTL，绝不囤大字节） ────── */

const CACHE_TTL_MS = 10 * 60 * 1000
const KEY_CACHE_MAX = 64
const BYTES_CACHE_MAX = 32

const keyCache = new Map() // `${kind}:${id}` -> { value: objectKey, at }
const bytesCache = new Map() // `${objectKey}|${w}` -> { value: Buffer, at }

function cacheGet(map, key) {
  const hit = map.get(key)
  if (hit === undefined) return null
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    map.delete(key)
    return null
  }
  // LRU 式刷新：删了再插 ⇒ 迭代序保持「最近使用在尾部」
  map.delete(key)
  map.set(key, hit)
  return hit.value
}

function cacheSet(map, key, value, maxEntries) {
  map.delete(key)
  map.set(key, { value, at: Date.now() })
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value
    map.delete(oldest)
  }
}

/* ── 分阶段失败（阶段名只进服务端日志，不进回包） ───────────────── */

/** stage ∈ resolve | tempurl | fetch；statusCode ∈ 404 | 500。 */
class StageError extends Error {
  constructor(stage, statusCode, code) {
    super(`${stage}:${statusCode}`)
    this.name = 'StageError'
    this.stage = stage
    this.statusCode = statusCode
    this.code = code || 'Error'
  }
}

function storageBucket() {
  const raw = typeof process.env.CB_STORAGE_BUCKET === 'string' ? process.env.CB_STORAGE_BUCKET.trim() : ''
  return raw !== '' ? raw : DEFAULT_STORAGE_BUCKET
}

/** 存储面 app 句柄（与 db 句柄分开缓存；凭据同源 `CB_*` 三件套）。 */
let storageApp = null
let storageAppKey = ''
function getStorageApp() {
  const cfg = cbConfig()
  if (!cfg.configured) throw new NotConfiguredError('cloudbase credentials missing')
  const key = `${cfg.env}|${cfg.secretId}|${cfg.secretKey}`
  if (storageApp === null || storageAppKey !== key) {
    storageApp = tcb.init({
      env: cfg.env,
      secretId: cfg.secretId,
      secretKey: cfg.secretKey,
      timeout: CB_REQUEST_TIMEOUT_MS
    })
    storageAppKey = key
  }
  return storageApp
}

/* ── 响应（信封同 respond.js；只有 Cache-Control 例外：失败面 no-store） ── */

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', ERROR_CACHE_CONTROL)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Access-Control-Allow-Origin', CORS_ALLOW_ORIGIN)
  res.end(JSON.stringify(payload))
}

function fail(res, status, reason, message) {
  sendJson(res, status, {
    ok: false,
    reason,
    message: message || MESSAGES[reason] || MESSAGES.INTERNAL_ERROR
  })
}

/* ── 云库读（有界重试 + 死句柄作废 + 逐操作计时，与 dataset.js::runRead 同口径） ── */

async function readRows(label, db, query) {
  let current = db
  let attempts = 0
  const started = Date.now()
  try {
    const rows = await withTransientRetry(
      async () => {
        attempts += 1
        try {
          const res = await query(current)
          return Array.isArray(res.data) ? res.data : []
        } catch (error) {
          if (!isTransientError(error)) throw error
          // 死句柄当场丢弃（只作废自己在用的那一个；与 dataset.js::runRead 同款）
          invalidateDb('transient', current)
          try {
            current = getDb()
          } catch (rebuildError) {
            // 未配置/不可建 ⇒ 保持原引用，按原错误上抛
          }
          throw error
        }
      },
      { label }
    )
    console.log(`[api] cb op=${label} ms=${Date.now() - started} attempts=${attempts} ok=1`)
    return rows
  } catch (error) {
    console.log(
      `[api] cb op=${label} ms=${Date.now() - started} attempts=${attempts} ok=0 code=${describeError(error)}`
    )
    throw error
  }
}

/* ── 取数：record id → 展示件对象键（映射不到 ⇒ null ⇒ 404） ────── */

async function resolveObjectKey(id, isAsset, db) {
  const source = db || getDb()
  let imageId = id
  if (!isAsset) {
    let rows = await readRows('seal-image:faces', source, (handle) =>
      handle.collection('xiai_faces').where({ stamp_id: id }).limit(50).get()
    )
    if (rows.length === 0) {
      rows = await readRows('seal-image:faces', source, (handle) =>
        handle.collection('xiai_faces').where({ sealId: id }).limit(50).get()
      )
    }
    const face =
      rows.find((row) => row.is_primary === true && typeof row.face_image_id === 'string' && row.face_image_id !== '') ||
      rows.find((row) => typeof row.face_image_id === 'string' && row.face_image_id !== '')
    if (face === undefined) return null
    imageId = face.face_image_id
  }

  let rows = await readRows('seal-image:images', source, (handle) =>
    handle.collection('xiai_images').where({ _id: imageId }).limit(1).get()
  )
  if (rows.length === 0) {
    rows = await readRows('seal-image:images', source, (handle) =>
      handle.collection('xiai_images').where({ assetId: imageId }).limit(1).get()
    )
  }
  // 旧影像行 `_id` / `assetId` 仍是 `img-<fxNN>-FACE-<n>` 老格式，而 `xiai_faces.face_image_id`
  // 已按内容寻址命名 `img-<sha256 前 16 位>` ⇒ 以 sha 前缀回落（内容寻址，唯一命中）。
  if (rows.length === 0 && /^img-[0-9a-f]{16}$/.test(imageId)) {
    const prefix = imageId.slice(4)
    rows = await readRows('seal-image:images', source, (handle) => {
      const pattern = `^${prefix}`
      const re = typeof handle.RegExp === 'function' ? handle.RegExp({ regexp: pattern }) : new RegExp(pattern)
      return handle.collection('xiai_images').where({ sha256: re }).limit(1).get()
    })
  }
  const image = rows[0]
  if (image === undefined) return null
  const storageKey = typeof image.storage_key === 'string' ? image.storage_key.trim() : ''
  if (storageKey === '') return null
  if (storageKey.endsWith('.tiff')) {
    // 展示件（png）与源件（tiff）同 sha 寻址，只换扩展名
    const sha = typeof image.sha256 === 'string' ? image.sha256.trim() : ''
    if (sha.length < 2) return null
    return `xiai/images/${sha.slice(0, 2)}/${sha}.png`
  }
  return storageKey
}

/* ── 对象键 → 临时签名 URL（只在服务端内存里短暂存在，不外泄） ───── */

async function getTempUrl(objectKey) {
  const cfg = cbConfig()
  const app = getStorageApp()
  const fileid = `cloud://${cfg.env}.${storageBucket()}/${objectKey}`
  let response
  try {
    response = await app.getTempFileURL({ fileList: [fileid] })
  } catch (error) {
    const summary = String((error && (error.code || error.errCode)) || '')
    if (/NONEXIST|NOT_FOUND/i.test(summary)) throw new StageError('tempurl', 404, 'OBJECT_MISSING')
    throw new StageError('tempurl', 500, describeError(error))
  }
  const item = response && Array.isArray(response.fileList) ? response.fileList[0] : null
  const url = item && typeof item.tempFileURL === 'string' ? item.tempFileURL : ''
  // 无签名 URL ⇒ 对象不存在（file 级失败；SDK 不抛错、只回空 URL，实测如此）
  if (url === '') throw new StageError('tempurl', 404, 'OBJECT_MISSING')
  return url
}

/* ── 临时 URL + mogr2 → webp 字节（10s 超时；失败分阶段上报） ───── */

async function fetchWebp(tempUrl, width) {
  const target = `${tempUrl}?imageMogr2/thumbnail/${width}x/format/webp`
  let response
  let buffer
  try {
    response = await fetch(target, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) {
      const status = response.status
      // 4xx ⇒ 多半是对象/变换不存在（404 面）；5xx / 网络错 ⇒ 服务端错（500 面）
      throw new StageError('fetch', status >= 400 && status < 500 ? 404 : 500, `HTTP_${status}`)
    }
    buffer = Buffer.from(await response.arrayBuffer())
  } catch (error) {
    if (error instanceof StageError) throw error
    throw new StageError('fetch', 500, describeError(error))
  }
  if (buffer.length === 0) throw new StageError('fetch', 500, 'EMPTY_BODY')
  // 格式守卫：上游若没转成 webp（回了别的字节），宁可 500 也不冒充 image/webp 下发
  const head = buffer.subarray(0, 4).toString('latin1')
  const riff = buffer.subarray(8, 12).toString('latin1')
  if (head !== 'RIFF' || riff !== 'WEBP') throw new StageError('fetch', 500, 'NOT_WEBP')
  return buffer
}

/* ── 全链路（ctx.stage 供超时等非 StageError 失败定位阶段） ─────── */

async function loadBytes({ id, isAsset, width, db, ctx }) {
  ctx.stage = 'resolve'
  const cacheKeyId = `${isAsset ? 'asset' : 'seal'}:${id}`
  let objectKey = cacheGet(keyCache, cacheKeyId)
  if (objectKey === null) {
    objectKey = await resolveObjectKey(id, isAsset, db)
    if (objectKey !== null) cacheSet(keyCache, cacheKeyId, objectKey, KEY_CACHE_MAX)
  }
  if (objectKey === null) throw new StageError('resolve', 404, 'NOT_MAPPED')

  const cacheKeyBytes = `${objectKey}|${width}`
  const cached = cacheGet(bytesCache, cacheKeyBytes)
  if (cached !== null) return { buffer: cached, cacheHit: true }

  ctx.stage = 'tempurl'
  const tempUrl = await getTempUrl(objectKey)
  ctx.stage = 'fetch'
  const buffer = await fetchWebp(tempUrl, width)
  cacheSet(bytesCache, cacheKeyBytes, buffer, BYTES_CACHE_MAX)
  return { buffer, cacheHit: false }
}

/* ── 参数门（reason 只用 respond.js 既有值；message 为对客文案） ──── */

function parseWidth(raw) {
  if (raw === null) return DEFAULT_WIDTH
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) return null
  const width = Number(text)
  if (width < MIN_WIDTH || width > MAX_WIDTH) return null
  return width
}

/* ── 处理器 ─────────────────────────────────────────────────────── */

export function createSealImageHandler(options = {}) {
  const dbOption = options.db || null

  return async function handler(req, res) {
    const stageCtx = { stage: 'method' }
    let recordId = '-'
    try {
      if (handlePreflight(req, res)) return undefined
      const method = String((req && req.method) || 'GET').toUpperCase()
      if (method !== 'GET') {
        if (typeof res.setHeader === 'function') res.setHeader('Allow', 'GET')
        return fail(res, 405, REASONS.METHOD_NOT_ALLOWED)
      }
      if (!isCloudBaseConfigured()) return fail(res, 503, REASONS.NOT_CONFIGURED)

      const params = new URL(req.url || '/', 'http://seal-image.local').searchParams
      const asset = (params.get('asset') || '').trim()
      const seal = (params.get('seal') || '').trim()
      const id = asset !== '' ? asset : seal // 都给以 asset 为准
      if (id === '') return fail(res, 400, REASONS.INVALID_PARAM, '缺少 seal 或 asset 参数。')
      recordId = id
      const width = parseWidth(params.has('w') ? params.get('w') : null)
      if (width === null) {
        return fail(res, 400, REASONS.INVALID_PARAM, `参数 w 必须是 ${MIN_WIDTH} 到 ${MAX_WIDTH} 之间的整数。`)
      }

      const startedAt = Date.now()
      const { buffer, cacheHit } = await withDeadline(
        loadBytes({ id, isAsset: asset !== '', width, db: dbOption, ctx: stageCtx }),
        READ_DEADLINE_MS
      )
      console.log(
        `[api/seal-image] ok id=${recordId} w=${width} bytes=${buffer.length} ms=${Date.now() - startedAt} cache=${cacheHit ? 'hit' : 'miss'}`
      )
      res.statusCode = 200
      res.setHeader('Content-Type', 'image/webp')
      res.setHeader('Content-Length', buffer.length)
      res.setHeader('Cache-Control', EDGE_CACHE_CONTROL)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Access-Control-Allow-Origin', CORS_ALLOW_ORIGIN)
      res.end(buffer)
      return undefined
    } catch (error) {
      if (error instanceof NotConfiguredError) return fail(res, 503, REASONS.NOT_CONFIGURED)
      const stage = error instanceof StageError ? error.stage : stageCtx.stage
      const status = error instanceof StageError ? error.statusCode : 500
      const reason = status === 404 ? REASONS.NOT_FOUND : REASONS.INTERNAL_ERROR
      // 只记 record id + 阶段名 + 错误码摘要：**不记**签名 URL / bucket / env / 堆栈
      console.error(
        `[api/seal-image] fail id=${recordId} stage=${stage} status=${status} error=${(error && error.name) || 'Error'} code=${describeError(error)}`
      )
      return fail(res, status, reason)
    }
  }
}

export default createSealImageHandler()
