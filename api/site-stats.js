/**
 * /api/site-stats —— 站点规模与充实度统计（**公开只读**，供营销入口 `/docs` 顶部小卡片）。
 *
 * ★ 双入口职责：本文件同时是 `/api/seal-image` 的分发入口（Hobby 单部署 12 函数上限，
 *   见 `vercel.json` 的 `/api/seal-image` → `/api/site-stats?__op=seal-image` rewrite 与文件末尾分发层）。
 *
 * ★ 公开面：**不鉴权、不参与限流**（Kevin 2026-12-24 裁定），docs 页可直拉。
 * ★ 缓存口径（本仓唯一例外）：`/api/v1/*` 一律 `Cache-Control: no-store` 的红线**不变**；
 *   本端点 200 面改发**边缘周更** `public, s-maxage=604800, stale-while-revalidate=86400`
 *   （卡片语义＝「约一周刷新一次」，边缘兜住即不会每次访问都打库）。
 *   **失败面仍 `no-store`**：瞬时 500 若被边缘缓存一周会把临时故障固化。
 *   进程内**不设**短缓存（边缘已兜住，重复打库无收益）。
 * ★ 取数：全部为**集群端 count**（带条件的也走 `where` + count），**不把全量文档拉回内存数**；
 *   无条件计数复用 `dataset.js::countDocs`（有界重试 + 逐操作计时）；带条件计数在本文件
 *   走同口径薄壳（`runRead` 未导出 ⇒ 复用 `resilience.js` 的 `withTransientRetry` ＋
 *   `cloudbase.js` 的瞬时错句柄作废，与 `dataset.js::runRead` 逐条同款）。
 * ★ 信封：成功 200 顶层恰 `{ ok:true, data }`；失败顶层恰 `{ ok:false, reason, message }`，
 *   `reason` 只取 `respond.js::REASONS` 的既有七值，`message` 取 `respond.js::MESSAGES`
 *   （简体中文，不含集合名 / 字段名 / env 名 / 堆栈）。
 *   本文件**自带 `sendJson`** 而不复用 `respond.js::sendJson`：后者恒发 `no-store`，
 *   与本端点的边缘周更头冲突；除 `Cache-Control` 外其余头与信封逐字同款。
 *
 * data（三块，键名冻结）：
 *   - `generated_at` 本次统计时刻的 ISO 字符串（UTC）
 *   - `fields`       六个规模数：seals / faces / persons / books / publishers / images
 *                    （xiai_seals / xiai_faces / xiai_persons / xiai_books / xiai_publishers / xiai_images 的 count）
 *   - `typed`        八个「已录入」计数（字段非空：存在且不为 null / 空串 / 空数组）：
 *                    seals_with_seal_name / seals_with_transcription / seals_with_author /
 *                    seals_with_dynasty /
 *                    faces_with_seal_name / faces_with_transcription / faces_with_author /
 *                    faces_with_dynasty
 *                    （释文 / 作者实际基本都录在印面里，故玺印侧计数普遍是短板；卡片第二行
 *                     按「玺印 + 印面」合并口径渲染，不逐集合拆开 —— 见 ApiDocsPage.vue）
 *   - `dynasty_values` 朝代值域条数（15 类契约口径，见 `_lib/dynasty-contract.js`）
 */
import { getDb, invalidateDb, isCloudBaseConfigured } from './_lib/cloudbase.js'
import { CORS_ALLOW_ORIGIN, handlePreflight } from './_lib/cors.js'
import { DYNASTY_CONTRACT_SIZE } from './_lib/dynasty-contract.js'
import { countDocs } from './_lib/dataset.js'
import { MESSAGES, NotConfiguredError, REASONS } from './_lib/respond.js'
import { READ_DEADLINE_MS, describeError, isTransientError, withDeadline, withTransientRetry } from './_lib/resilience.js'
import { createSealImageHandler } from './_lib/ops/sealImage.js'
import { createTestDataHandler } from './_lib/ops/testData.js'

/**
 * 200 面的边缘缓存指令（7 天边缘周更 + 1 天 stale-while-revalidate）。
 * ★ 只此一处字面；`/api/v1/*` 的 `no-store` 红线不因本端点而改。
 */
export const EDGE_CACHE_CONTROL = 'public, s-maxage=604800, stale-while-revalidate=86400'

/** 失败面照旧不入任何缓存（与全站口径一致）。 */
const ERROR_CACHE_CONTROL = 'no-store'

/* ── 取数清单（键名＝对外 data 键；集合名只进代码与服务端日志，不进回包） ── */

const FIELD_SOURCES = Object.freeze([
  { key: 'seals', collection: 'xiai_seals' },
  { key: 'faces', collection: 'xiai_faces' },
  { key: 'persons', collection: 'xiai_persons' },
  { key: 'books', collection: 'xiai_books' },
  { key: 'publishers', collection: 'xiai_publishers' },
  { key: 'images', collection: 'xiai_images' }
])

const TYPED_SOURCES = Object.freeze([
  { key: 'seals_with_seal_name', collection: 'xiai_seals', field: 'seal_name' },
  { key: 'seals_with_transcription', collection: 'xiai_seals', field: 'transcription' },
  { key: 'seals_with_author', collection: 'xiai_seals', field: 'author' },
  { key: 'seals_with_dynasty', collection: 'xiai_seals', field: 'dynasty' },
  { key: 'faces_with_seal_name', collection: 'xiai_faces', field: 'seal_name' },
  { key: 'faces_with_transcription', collection: 'xiai_faces', field: 'transcription' },
  { key: 'faces_with_author', collection: 'xiai_faces', field: 'author' },
  { key: 'faces_with_dynasty', collection: 'xiai_faces', field: 'dynasty' }
])

/* ── 响应（信封同 respond.js；只有 Cache-Control 例外） ────────────── */

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', status === 200 ? EDGE_CACHE_CONTROL : ERROR_CACHE_CONTROL)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Access-Control-Allow-Origin', CORS_ALLOW_ORIGIN)
  res.end(JSON.stringify(payload))
}

function ok(res, data) {
  sendJson(res, 200, { ok: true, data })
}

function fail(res, status, reason) {
  sendJson(res, status, { ok: false, reason, message: MESSAGES[reason] || MESSAGES.INTERNAL_ERROR })
}

/* ── 读数（只读；有界重试 + 逐操作计时，与 dataset.js::runRead 同口径） ── */

let opSeq = 0
function logOp({ label, ms, attempts, ok: succeeded, code }) {
  opSeq += 1
  console.log(
    `[api] cb op=${label} ms=${ms} attempts=${attempts} opSeq=${opSeq} ok=${succeeded ? 1 : 0}` +
      `${code ? ` code=${code}` : ''}`
  )
}

/**
 * 带条件计数（集群端 count，条件＝「字段存在且不为 null / 空串 / 空数组」）。
 *
 * ★ 为什么不在 `dataset.js` 里加：本文件是唯一调用方，且该文件的 `runRead` 未导出；
 *   这里只做同口径薄壳 —— 有界重试（`withTransientRetry`）＋ 瞬时错当场作废旧句柄
 *   （`invalidateDb`，暖实例死连接修复）＋ 逐操作计时，行为与 `dataset.js::runRead` 一致。
 * ★ 条件写法 `and([neq(null), neq(''), neq([])])` 已与聚合写法
 *   `$exists + $nin[null,''] + $not{$size:0}` 对拍，五项读数逐字一致（2026-12-24 实测）。
 */
async function countWhere(db, collection, field) {
  let attempts = 0
  let current = db
  const started = Date.now()
  const label = `count:${collection}.${field}`
  try {
    const total = await withTransientRetry(
      async () => {
        attempts += 1
        try {
          const cmd = current.command
          const res = await current
            .collection(collection)
            .where({ [field]: cmd.and([cmd.neq(null), cmd.neq(''), cmd.neq([])]) })
            .count()
          return typeof res.total === 'number' ? res.total : 0
        } catch (error) {
          if (!isTransientError(error)) throw error
          // 死句柄当场丢弃（与 dataset.js::runRead 同款；只作废自己在用的那一个）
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
    logOp({ label, ms: Date.now() - started, attempts, ok: true })
    return total
  } catch (error) {
    logOp({ label, ms: Date.now() - started, attempts, ok: false, code: describeError(error) })
    throw error
  }
}

/**
 * 一次统计：六集合规模数 + 八项非空计数并行（每条都是集群端 count，各带自己的有界重试）。
 * `generated_at` 在**全部计数完成后**取时刻（＝这批读数的统计时点）。
 */
async function readStats(db) {
  const fields = {}
  const typed = {}
  await Promise.all([
    ...FIELD_SOURCES.map(async (source) => {
      fields[source.key] = await countDocs(db, source.collection)
    }),
    ...TYPED_SOURCES.map(async (source) => {
      typed[source.key] = await countWhere(db, source.collection, source.field)
    })
  ])
  return {
    generated_at: new Date().toISOString(),
    fields,
    typed,
    dynasty_values: DYNASTY_CONTRACT_SIZE
  }
}

/* ── 处理器 ─────────────────────────────────────────────────────── */

function describePath(req) {
  const url = req && typeof req.url === 'string' ? req.url : ''
  const path = url.split('?')[0]
  return (path === '' ? '/' : path).slice(0, 120)
}

export function createSiteStatsHandler(options = {}) {
  const dbOption = options.db || null

  return async function handler(req, res) {
    try {
      if (handlePreflight(req, res)) return undefined
      const method = String((req && req.method) || 'GET').toUpperCase()
      if (method !== 'GET') {
        if (typeof res.setHeader === 'function') res.setHeader('Allow', 'GET')
        return fail(res, 405, REASONS.METHOD_NOT_ALLOWED)
      }
      if (!isCloudBaseConfigured()) return fail(res, 503, REASONS.NOT_CONFIGURED)

      const startedAt = Date.now()
      const data = await withDeadline(readStats(dbOption || getDb()), READ_DEADLINE_MS)
      console.log(
        `[api/site-stats] ok ms=${Date.now() - startedAt} path=${describePath(req)}` +
          ` fields=${FIELD_SOURCES.map((s) => `${s.key}:${data.fields[s.key]}`).join(',')}` +
          ` typed=${TYPED_SOURCES.map((s) => `${s.key}:${data.typed[s.key]}`).join(',')}`
      )
      return ok(res, data)
    } catch (error) {
      if (error instanceof NotConfiguredError) return fail(res, 503, REASONS.NOT_CONFIGURED)
      console.error(
        `[api/site-stats] INTERNAL_ERROR path=${describePath(req)} error=${(error && error.name) || 'Error'} code=${describeError(error)}`
      )
      return fail(res, 500, REASONS.INTERNAL_ERROR)
    }
  }
}

/* ── 分发层（只在 default 导出这一层；`createSiteStatsHandler` 保持原样可直调） ──
 *
 * ★ 为什么有这层：Vercel Hobby 单部署限 12 个 Serverless Function，
 *   `/api/seal-image` 以 rewrite 并入本入口（见 `vercel.json`：
 *   `/api/seal-image` → `/api/site-stats?__op=seal-image`）。
 * ★ `__op` 只在本层读一次：恰为 `seal-image` ⇒ 转印章缩图 handler、
 *   恰为 `test-data` ⇒ 转内测页数据面 handler；
 *   其余任何值（含缺失 / 空）⇒ 逐字走原 site-stats 逻辑。
 *   site-stats 侧**完全不感知** `__op`：它只读 method 与 path（`describePath`
 *   已按 `?` 截断，不读 query），故不进其校验、日志与业务，回包键面不变。
 * ★ URL query 两形态都兼容：rewrite 目标 query 与原请求 query 由平台合并成
 *   一串（`?__op=seal-image&seal=AAAAB&w=440`）；直接带 `__op` 打本入口亦同。
 *   sealImage handler 自己按 `req.url` 解析 `seal` / `asset` / `w`，对 `__op` 不读。
 */
const siteStatsHandler = createSiteStatsHandler()
const sealImageHandler = createSealImageHandler()
const testDataHandler = createTestDataHandler()

function opOf(req) {
  const url = req && typeof req.url === 'string' ? req.url : ''
  const queryAt = url.indexOf('?')
  if (queryAt === -1) return ''
  return new URLSearchParams(url.slice(queryAt + 1)).get('__op') || ''
}

function isSealImageOp(req) {
  return opOf(req) === 'seal-image'
}

export default function handler(req, res) {
  const op = opOf(req)
  if (op === 'seal-image') return sealImageHandler(req, res)
  if (op === 'test-data') return testDataHandler(req, res)
  return siteStatsHandler(req, res)
}
