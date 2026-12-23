/**
 * `/api/v1/seals`（A25 列表 ＋ A26 单条）公开只读端点契约冒烟
 * —— **真 HTTP ＋ 真 handler ＋ 内存假 DB**（不连云库、不打生产、不写任何数据）。
 *
 * ★ B2b 改口径后的锚（旧断言钉的是 camelCase 与旧分页形状，属合法过期；本文件已换成加严形态）：
 *   1) 公开面：无会话 / 无 key ⇒ 200；成功顶层**恰 2 键** `{ok:true,data}`；`Cache-Control: no-store`
 *   2) 键面封闭：item **恰 17 键**（snake_case 镜像库字段 ＝ `ITEM_FIELDS`）；
 *      `assets[]` 每元素**恰 5 键**（＝ `ASSET_FIELDS`）；**不得**出现 `sealId` / `sealName` 等旧 camel 键；
 *      不得出现 `provenance` / `uploaded_by` 等永不下发键
 *   3) 集合 data：未传 `with_total` ⇒ **恰 4 键** `{items,limit,next_cursor,has_more}`；
 *      `with_total=1` ⇒ 追加 `total`
 *   4) 分页：cursor 为主（`next_cursor` 空串 ＝ 没有下一页、`has_more` 由多取一行判定）；
 *      offset 兼容；`limit=500` 截断到 200（不报错）；`limit=0` ⇒ 空 items
 *   5) 参数错（全 400 `INVALID_PARAM`）：`limit=abc` / `offset=-1` / 未知参数 / 非法 `sort` /
 *      非法 `fields` / `cursor` 与 `offset` 同给 / 非法 cursor / `with_total=0` / 未知 `op`
 *   6) 单条：`?id=`（rewrite 通道）与 URL 段（直调通道）都 200 且 data ＝ 单个资源对象（不是包 items）；
 *      影像尺寸取得则给数值、取不到则 `null`（不编造）；不存在 ⇒ 404 `NOT_FOUND`
 *   7) 方法门：`POST` / `DELETE` ⇒ 405 ＋ `Allow: GET`
 *   8) 失败信封顶层**恰 3 键** `{ok:false,reason,message}`；message 简体中文、不含集合名/字段名/env 名
 *   9) 数据源白名单：全程 **只碰** `xiai_seals` / `xiai_faces`，任何 `*_imports` 集合零访问
 *
 * 跑法：`node tests/seals-endpoints.test.mjs`（退出码 0 ＝ 全绿）
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  ASSET_FIELDS,
  ITEM_FIELDS,
  createSealsCatchAllHandler,
  projectSeal,
  sealShapeOf
} from '../api/_lib/ops/console-seals.js'

let passCount = 0
let failCount = 0
const failures = []

function ok(name, condition, detail) {
  if (condition) {
    passCount += 1
    console.log(`✓ ${name}`)
    return
  }
  failCount += 1
  failures.push(name)
  console.log(`✗ ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`)
}

function eq(name, actual, expected) {
  ok(name, Object.is(actual, expected), { actual, expected })
}

function section(title) {
  console.log(`\n── ${title} ${'─'.repeat(Math.max(0, 58 - title.length))}`)
}

/** 键面判定工具（17 键 / 5 键封闭、旧 camel 键、永不下发键）。 */
const OLD_CAMEL_KEYS = [
  'sealId',
  'sealCode',
  'sealName',
  'sealType',
  'sealStyle',
  'sizeMm',
  'rightsStatus',
  'reviewStatus',
  'createdAt',
  'updatedAt',
  'assetId'
]
const FORBIDDEN_KEYS = [
  'uploaded_by',
  'created_by',
  'provenance',
  'idem_key',
  'author_match',
  'storage_key',
  'binary_migrated',
  'marked_at',
  'marked_by',
  'record_json'
]

const keysOf = (value) => Object.keys(value || {}).sort()
const sameKeys = (actual, expected) => JSON.stringify(keysOf(actual)) === JSON.stringify([...expected].sort())

/* ── 内存假 DB（CloudBase v3 读面子集：count / where+orderBy+skip+limit / where+limit） ── */

const IN = Symbol('in')

function createFakeDb(seed) {
  const store = new Map()
  const touched = []
  const command = { in: (values) => ({ [IN]: Array.isArray(values) ? values.slice() : [] }) }

  function rowsOf(name) {
    if (!touched.includes(name)) touched.push(name)
    if (!store.has(name)) throw new Error(`missing collection: ${name}`)
    return store.get(name)
  }

  function chain(name) {
    const state = { where: null, orders: [], skip: 0, limit: null }
    const compare = (a, b) => {
      for (const order of state.orders) {
        const av = a[order.field]
        const bv = b[order.field]
        const cmp = av < bv ? -1 : av > bv ? 1 : 0
        if (cmp !== 0) return order.dir === 'desc' ? -cmp : cmp
      }
      return 0
    }
    const api = {
      where(filter) {
        state.where = filter
        return api
      },
      orderBy(field, dir) {
        state.orders.push({ field, dir })
        return api
      },
      skip(n) {
        state.skip = n
        return api
      },
      limit(n) {
        state.limit = n
        return api
      },
      count() {
        return Promise.resolve({ total: filterRows(rowsOf(name)).length })
      },
      get() {
        const matched = filterRows(rowsOf(name))
        const sorted = state.orders.length > 0 ? matched.slice().sort(compare) : matched
        const start = state.skip || 0
        const end = state.limit === null ? undefined : start + state.limit
        return Promise.resolve({ data: sorted.slice(start, end) })
      }
    }
    function filterRows(list) {
      if (!state.where) return list.slice()
      return list.filter((row) =>
        Object.entries(state.where).every(([field, expected]) => {
          if (expected && typeof expected === 'object' && expected[IN]) {
            return expected[IN].includes(row[field])
          }
          return row[field] === expected
        })
      )
    }
    return api
  }

  return {
    touched,
    db: {
      command,
      collection(name) {
        return chain(name)
      }
    },
    seed(name, rows) {
      store.set(name, rows)
    }
  }
}

/* ── 夹具：4 方玺印（真实库同类形状：snake_case ＋ provenance.record_json） ── */

function sealRow({
  id,
  sealName = '',
  dynasty = '',
  material = 'UNKNOWN',
  assets = [],
  type = '',
  createdAt = '2026-09-20T10:08:36+08:00'
}) {
  return {
    _id: `xf-${id}`,
    id,
    seal_name: sealName,
    transcription: sealName,
    dynasty,
    author: '',
    material,
    shape: '',
    seal_type: type,
    seal_style: '朱文',
    review_status: 'DRAFT',
    created_at: createdAt,
    updated_at: createdAt,
    provenance: {
      record_json: JSON.stringify({
        schemaVersion: 'yinsuo.feicui.seal.v1',
        sealCode: null,
        sealName: sealName || null,
        dynasty: dynasty || null,
        sizeMm: null,
        bbox: { x1: 190, y1: 192, x2: 344, y2: 340, unit: 'pt' },
        rightsStatus: 'UNKNOWN',
        reviewStatus: 'DRAFT',
        assets
      })
    }
  }
}

function buildFixture() {
  const fake = createFakeDb()
  fake.seed('xiai_seals', [
    sealRow({
      id: '66',
      sealName: '田用海厦',
      dynasty: '秦汉',
      type: 'OFFICIAL',
      assets: [{ kind: 'FACE', seq: 0, width: 307, height: 296, bytes: 23762 }]
    }),
    sealRow({ id: '67', sealName: '', dynasty: '', assets: [] }),
    sealRow({
      id: '1',
      sealName: '',
      dynasty: '',
      assets: [
        { kind: 'FACE', seq: 0, width: 123, height: 122 },
        { kind: 'EDGE', seq: 0, width: 88, height: 41 }
      ]
    }),
    // 源件序号写在影像 ID 尾号里（库内真实形态 `img-fx10-FACE-3`）
    sealRow({
      id: '3',
      sealName: '',
      dynasty: '',
      type: 'NAME',
      assets: [{ kind: 'FACE', seq: 5, width: 140, height: 136 }]
    })
  ])
  fake.seed('xiai_faces', [
    { _id: 'fc-66', id: 'fc-66', sealId: '66', kind: 'FACE', face_image_id: 'img-fx66-FACE-0', edge_image_ids: [] },
    { _id: 'fc-67', id: 'fc-67', sealId: '67', kind: 'FACE', face_image_id: 'img-fx67-FACE-0', edge_image_ids: [] },
    { _id: 'fc-3', id: 'fc-3', sealId: '3', kind: 'FACE', face_image_id: 'img-fx3-FACE-5', edge_image_ids: [] },
    {
      _id: 'fc-1',
      id: 'fc-1',
      sealId: '1',
      kind: 'FACE',
      face_image_id: 'img-fx1-FACE-0',
      edge_image_ids: ['img-fx1-EDGE-0']
    }
  ])
  // 诱饵：导入暂存集合（白名单外，读即判负）——故意造一条「更像完整数据」的行
  fake.seed('xiai_seal_imports', [sealRow({ id: '999', sealName: '导入行', dynasty: '唐' })])
  return fake
}

function makeServer(fake) {
  const handler = createSealsCatchAllHandler({ db: fake.db })
  const server = http.createServer((req, res) => handler(req, res))
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

async function request(port, path, options = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: options.method || 'GET',
    headers: { ...(options.headers || {}) }
  })
  const text = await response.text()
  let body = null
  try {
    body = JSON.parse(text)
  } catch (error) {
    body = null
  }
  return { status: response.status, headers: response.headers, body, text }
}

/* ── 用例 ───────────────────────────────────────────────────────── */

async function main() {
  const fake = buildFixture()
  const { server, port } = await makeServer(fake)
  const importsTouched = () => fake.touched.filter((name) => /_imports$/.test(name))

  try {
    section('公开面（无会话 / 无 key）')
    const list = await request(port, '/api/v1/seals')
    eq('无会话 GET 列表 ⇒ 200', list.status, 200)
    ok('成功信封顶层恰 2 键 {ok,data}', sameKeys(list.body, ['ok', 'data']), keysOf(list.body))
    eq('成功信封 ok=true', list.body.ok, true)
    ok('未传 with_total ⇒ data 恰 4 键 {items,limit,next_cursor,has_more}', sameKeys(list.body.data, [
      'items',
      'limit',
      'next_cursor',
      'has_more'
    ]), keysOf(list.body.data))
    ok('未传 with_total ⇒ 不下发 total', !Object.prototype.hasOwnProperty.call(list.body.data, 'total'))
    ok('items 为数组且 4 条', Array.isArray(list.body.data.items) && list.body.data.items.length === 4)
    eq('缺省 limit=50', list.body.data.limit, 50)
    eq('不足一页 ⇒ has_more=false', list.body.data.has_more, false)
    eq('无下一页 ⇒ next_cursor 为空串', list.body.data.next_cursor, '')
    eq('Cache-Control: no-store', list.headers.get('cache-control'), 'no-store')
    eq('CORS 头恒 *', list.headers.get('access-control-allow-origin'), '*')

    section('键面封闭（snake_case 17 键 / assets 5 键 / 禁旧 camel 键）')
    const keysAre17 = list.body.data.items.every((item) => keysOf(item).length === 17)
    ok('每个 item 恰 17 键', keysAre17, list.body.data.items.map((item) => keysOf(item).length))
    ok('item 键集合 ＝ ITEM_FIELDS（17 键封闭）', list.body.data.items.every((item) => sameKeys(item, ITEM_FIELDS)), keysOf(list.body.data.items[0]))
    ok('ITEM_FIELDS 声明 17 键', ITEM_FIELDS.length === 17, ITEM_FIELDS.length)
    const camelLeaks = []
    for (const item of list.body.data.items) {
      for (const key of OLD_CAMEL_KEYS) if (Object.prototype.hasOwnProperty.call(item, key)) camelLeaks.push(key)
      for (const asset of item.assets) {
        for (const key of OLD_CAMEL_KEYS) if (Object.prototype.hasOwnProperty.call(asset, key)) camelLeaks.push(`assets.${key}`)
      }
    }
    ok('item / assets 不含任何旧 camel 键', camelLeaks.length === 0, camelLeaks)
    const forbiddenLeaks = []
    for (const item of list.body.data.items) {
      for (const key of FORBIDDEN_KEYS) if (Object.prototype.hasOwnProperty.call(item, key)) forbiddenLeaks.push(key)
    }
    ok('item 不含永不下发键（provenance / uploaded_by 等）', forbiddenLeaks.length === 0, forbiddenLeaks)
    const allAssets = list.body.data.items.flatMap((item) => item.assets)
    ok('assets 元素恰 5 键', allAssets.length > 0 && allAssets.every((asset) => keysOf(asset).length === 5), allAssets.map(keysOf))
    ok('ASSET_FIELDS 声明 5 键', ASSET_FIELDS.length === 5, ASSET_FIELDS.length)
    ok('assets 元素键集合 ＝ ASSET_FIELDS', allAssets.every((asset) => sameKeys(asset, ASSET_FIELDS)), keysOf(allAssets[0]))
    ok('assets 不含 assetId 旧键', allAssets.every((asset) => !Object.prototype.hasOwnProperty.call(asset, 'assetId')))

    section('分页（cursor 为主 / offset 兼容）')
    const limited = await request(port, '/api/v1/seals?limit=2')
    eq('limit=2 ⇒ 2 条', limited.body.data.items.length, 2)
    eq('limit=2 回显 limit', limited.body.data.limit, 2)
    eq('还有下一页 ⇒ has_more=true', limited.body.data.has_more, true)
    ok('还有下一页 ⇒ next_cursor 非空串', typeof limited.body.data.next_cursor === 'string' && limited.body.data.next_cursor !== '', limited.body.data.next_cursor)
    const page2 = await request(port, `/api/v1/seals?limit=2&cursor=${encodeURIComponent(limited.body.data.next_cursor)}`)
    eq('以 next_cursor 翻第二页 ⇒ 200', page2.status, 200)
    eq('第二页 2 条', page2.body.data.items.length, 2)
    eq('第二页 has_more=false', page2.body.data.has_more, false)
    eq('第二页 next_cursor 空串', page2.body.data.next_cursor, '')
    const idsOfPage1 = limited.body.data.items.map((item) => item.id)
    const idsOfPage2 = page2.body.data.items.map((item) => item.id)
    ok('两页 id 不重叠（翻页不重不漏）', idsOfPage1.every((id) => !idsOfPage2.includes(id)), { idsOfPage1, idsOfPage2 })
    const truncated = await request(port, '/api/v1/seals?limit=500')
    eq('limit=500 ⇒ 截断到 200（不报错）', truncated.body.data.limit, 200)
    eq('limit=500 仍 200', truncated.status, 200)
    const zeroLimit = await request(port, '/api/v1/seals?limit=0')
    eq('limit=0 ⇒ 空 items', zeroLimit.body.data.items.length, 0)
    eq('limit=0 ⇒ has_more=false', zeroLimit.body.data.has_more, false)
    const beyond = await request(port, '/api/v1/seals?offset=99')
    eq('offset 越界 ⇒ 空 items', beyond.body.data.items.length, 0)
    eq('offset 越界 ⇒ has_more=false', beyond.body.data.has_more, false)
    const offsetCompat = await request(port, '/api/v1/seals?offset=2&limit=2')
    eq('offset 兼容通道可用', offsetCompat.body.data.items.length, 2)
    eq('offset=2 取 _id 升序第三条（xf-66 ⇒ id=66）', offsetCompat.body.data.items[0].id, '66')
    const withTotal = await request(port, '/api/v1/seals?with_total=1&limit=2')
    eq('with_total=1 ⇒ 200', withTotal.status, 200)
    ok('with_total=1 ⇒ data 恰 5 键（追加 total）', sameKeys(withTotal.body.data, [
      'items',
      'limit',
      'next_cursor',
      'has_more',
      'total'
    ]), keysOf(withTotal.body.data))
    eq('with_total=1 ⇒ total 为集合真实条数', withTotal.body.data.total, 4)
    eq('with_total=1 ⇒ limit=2 仍只回 2 条', withTotal.body.data.items.length, 2)

    section('参数错（未知参数 / 非法 sort / 非法 fields / cursor 与 offset 同给）')
    const badLimit = await request(port, '/api/v1/seals?limit=abc')
    eq('limit=abc ⇒ 400', badLimit.status, 400)
    eq('limit=abc reason', badLimit.body.reason, 'INVALID_PARAM')
    const badOffset = await request(port, '/api/v1/seals?offset=-1')
    eq('offset=-1 ⇒ 400', badOffset.status, 400)
    eq('offset=-1 reason', badOffset.body.reason, 'INVALID_PARAM')
    const unknownParam = await request(port, '/api/v1/seals?foo=1')
    eq('未知查询参数 ⇒ 400', unknownParam.status, 400)
    eq('未知查询参数 reason', unknownParam.body.reason, 'INVALID_PARAM')
    ok('失败信封顶层恰 3 键 {ok,reason,message}', sameKeys(unknownParam.body, ['ok', 'reason', 'message']), keysOf(unknownParam.body))
    eq('失败信封 ok=false', unknownParam.body.ok, false)
    ok('失败 message 为中文且不含内部标识', typeof unknownParam.body.message === 'string' &&
      /[\u4e00-\u9fa5]/.test(unknownParam.body.message) &&
      !/xiai_|seals|dynasty|CB_|^\s*at\s/m.test(unknownParam.body.message), unknownParam.body.message)
    const badSort = await request(port, '/api/v1/seals?sort=seal_name')
    eq('sort 白名单外（seal_name）⇒ 400', badSort.status, 400)
    eq('sort=seal_name reason', badSort.body.reason, 'INVALID_PARAM')
    const badSort2 = await request(port, '/api/v1/seals?sort=-sealId')
    eq('sort 旧 camel 键 ⇒ 400', badSort2.status, 400)
    const badFields = await request(port, '/api/v1/seals?fields=not_a_field')
    eq('fields 白名单外 ⇒ 400', badFields.status, 400)
    eq('fields 非法 reason', badFields.body.reason, 'INVALID_PARAM')
    const badFields2 = await request(port, '/api/v1/seals?fields=sealName')
    eq('fields 旧 camel 键 ⇒ 400', badFields2.status, 400)
    const bothPaging = await request(port, '/api/v1/seals?cursor=off:2&offset=2')
    eq('cursor 与 offset 同给 ⇒ 400', bothPaging.status, 400)
    eq('cursor 与 offset 同给 reason', bothPaging.body.reason, 'INVALID_PARAM')
    const badCursor = await request(port, '/api/v1/seals?cursor=abc')
    eq('非法 cursor ⇒ 400', badCursor.status, 400)
    const badTotal = await request(port, '/api/v1/seals?with_total=0')
    eq('with_total=0 ⇒ 400', badTotal.status, 400)
    const badOp = await request(port, '/api/v1/seals?op=config')
    eq('op 非 seals ⇒ 400', badOp.status, 400)
    const routeParamList = await request(port, '/api/v1/seals?op=seals')
    eq('路由前缀 op=seals ⇒ 200（rewrite 形态）', routeParamList.status, 200)

    section('筛选 / sort / fields（白名单内可用）')
    const byDynasty = await request(port, '/api/v1/seals?dynasty=' + encodeURIComponent('秦汉'))
    eq('dynasty 筛选 ⇒ 1 条', byDynasty.body.data.items.length, 1)
    eq('dynasty 筛选命中 id=66', byDynasty.body.data.items[0].id, '66')
    const byType = await request(port, '/api/v1/seals?seal_type=NAME')
    eq('seal_type 筛选 ⇒ 1 条', byType.body.data.items.length, 1)
    eq('seal_type 筛选命中 id=3', byType.body.data.items[0].id, '3')
    const filterTotal = await request(port, '/api/v1/seals?dynasty=' + encodeURIComponent('秦汉') + '&with_total=1')
    eq('筛选 + with_total=1 ⇒ total 为筛选后条数', filterTotal.body.data.total, 1)
    const emptyFilter = await request(port, '/api/v1/seals?dynasty=')
    eq('筛选值空串 ⇒ 视为未给该条件（仍 4 条）', emptyFilter.body.data.items.length, 4)
    const missFilter = await request(port, '/api/v1/seals?dynasty=' + encodeURIComponent('不存在朝代'))
    eq('筛选无命中 ⇒ 空 items', missFilter.body.data.items.length, 0)
    const sortByCreated = await request(port, '/api/v1/seals?sort=-created_at')
    eq('sort=-created_at 白名单内 ⇒ 200', sortByCreated.status, 200)
    eq('sort=-created_at 仍 4 条', sortByCreated.body.data.items.length, 4)
    const sortByIdDesc = await request(port, '/api/v1/seals?sort=-_id')
    eq('sort=-_id 白名单内 ⇒ 200', sortByIdDesc.status, 200)
    eq('sort=-_id 首条为 _id 最大者（xf-67）', sortByIdDesc.body.data.items[0].id, '67')
    const sortedAsc = await request(port, '/api/v1/seals?sort=_id')
    eq('sort=_id 升序首条（xf-1）', sortedAsc.body.data.items[0].id, '1')
    const projectedFields = await request(port, '/api/v1/seals?fields=seal_name,dynasty')
    ok('fields 白名单投影 ⇒ 恰 3 键（恒带 id）', projectedFields.body.data.items.every((item) => sameKeys(item, ['id', 'seal_name', 'dynasty'])), keysOf(projectedFields.body.data.items[0]))
    const fieldsOnlyId = await request(port, '/api/v1/seals?fields=seal_name')
    ok('fields 只给非 id 字段 ⇒ 仍恒带 id', sameKeys(fieldsOnlyId.body.data.items[0], ['id', 'seal_name']), keysOf(fieldsOnlyId.body.data.items[0]))
    eq('fields 投影取值如实', projectedFields.body.data.items.find((item) => item.id === '66').seal_name, '田用海厦')

    section('单条（rewrite 通道 ?id= ／ 直调通道 URL 段）')
    const byQuery = await request(port, '/api/v1/seals?id=66')
    eq('?id=66 ⇒ 200', byQuery.status, 200)
    ok('单条成功信封顶层恰 2 键', sameKeys(byQuery.body, ['ok', 'data']), keysOf(byQuery.body))
    ok('单条 data 恰 17 键（单资源对象，非包 items）', keysOf(byQuery.body.data).length === 17 && byQuery.body.data.items === undefined, keysOf(byQuery.body.data))
    eq('单条 id', byQuery.body.data.id, '66')
    eq('单条无旧 camel 键 sealId', Object.prototype.hasOwnProperty.call(byQuery.body.data, 'sealId'), false)
    eq('seal_name 如实', byQuery.body.data.seal_name, '田用海厦')
    eq('dynasty 如实', byQuery.body.data.dynasty, '秦汉')
    eq('seal_code 取不到 ⇒ 空串', byQuery.body.data.seal_code, '')
    eq('size_mm 取不到 ⇒ null', byQuery.body.data.size_mm, null)
    eq('bbox 如实透出（x1）', byQuery.body.data.bbox.x1, 190)
    eq('rights_status 取自 record_json', byQuery.body.data.rights_status, 'UNKNOWN')
    eq('assets[0].asset_id 取自 xiai_faces', byQuery.body.data.assets[0].asset_id, 'img-fx66-FACE-0')
    eq('assets[0].kind', byQuery.body.data.assets[0].kind, 'FACE')
    eq('assets[0].seq', byQuery.body.data.assets[0].seq, 0)
    eq('assets[0].width 取真值', byQuery.body.data.assets[0].width, 307)
    eq('assets[0].height 取真值', byQuery.body.data.assets[0].height, 296)
    const byPath = await request(port, '/api/v1/seals/66')
    eq('URL 段直调 ⇒ 200（同一条）', byPath.status, 200)
    eq('两条通道同一实体', byPath.body.data.id, byQuery.body.data.id)
    const viaConsole = await request(port, '/api/console?op=seals&id=66')
    eq('rewrite 形态 /api/console?op=seals&id=66 ⇒ 200', viaConsole.status, 200)
    eq('rewrite 形态同一条', viaConsole.body.data.id, '66')
    const viaConsoleList = await request(port, '/api/console?op=seals')
    eq('rewrite 形态 /api/console?op=seals ⇒ 列表 200', viaConsoleList.status, 200)
    eq('rewrite 形态列表 data 恰 4 键', keysOf(viaConsoleList.body.data).length, 4)

    const multi = await request(port, '/api/v1/seals/1')
    eq('多影像：FACE + EDGE 两件', multi.body.data.assets.length, 2)
    eq('EDGE 尺寸取真值', multi.body.data.assets[1].width, 88)
    eq('EDGE kind', multi.body.data.assets[1].kind, 'EDGE')

    const noSize = await request(port, '/api/v1/seals/67')
    eq('尺寸取不到 ⇒ width null（不编造）', noSize.body.data.assets[0].width, null)
    eq('尺寸取不到 ⇒ height null（不编造）', noSize.body.data.assets[0].height, null)
    eq('空字段如实回空串', noSize.body.data.seal_name, '')
    eq('空字段 seal_code 如实回空串', noSize.body.data.seal_code, '')

    const seqEncoded = await request(port, '/api/v1/seals/3')
    eq('ID 尾号即源件序号 ⇒ seq', seqEncoded.body.data.assets[0].seq, 5)
    eq('按同 kind+seq 命中尺寸（width）', seqEncoded.body.data.assets[0].width, 140)
    eq('按同 kind+seq 命中尺寸（height）', seqEncoded.body.data.assets[0].height, 136)

    const itemFields = await request(port, '/api/v1/seals?id=66&fields=seal_name')
    ok('单条 fields 投影 ⇒ 恰 2 键（恒带 id）', sameKeys(itemFields.body.data, ['id', 'seal_name']), keysOf(itemFields.body.data))
    const itemBadFields = await request(port, '/api/v1/seals?id=66&fields=bogus')
    eq('单条 fields 白名单外 ⇒ 400', itemBadFields.status, 400)
    const itemBadParam = await request(port, '/api/v1/seals?id=66&sort=_id')
    eq('单条带 sort ⇒ 400（单条只吃 id/fields）', itemBadParam.status, 400)
    eq('单条带 sort reason', itemBadParam.body.reason, 'INVALID_PARAM')

    section('不存在 / 多段路径 / 方法门')
    const missing = await request(port, '/api/v1/seals/does-not-exist')
    eq('不存在 ⇒ 404', missing.status, 404)
    eq('不存在 reason=NOT_FOUND', missing.body.reason, 'NOT_FOUND')
    ok('404 信封顶层恰 3 键', sameKeys(missing.body, ['ok', 'reason', 'message']), keysOf(missing.body))
    eq('404 message 逐字', missing.body.message, '玺印条目不存在。')
    const deep = await request(port, '/api/v1/seals/66/extra')
    eq('多段路径 ⇒ 404', deep.status, 404)
    const posted = await request(port, '/api/v1/seals', { method: 'POST' })
    eq('POST ⇒ 405', posted.status, 405)
    eq('405 带 Allow: GET', posted.headers.get('allow'), 'GET')
    eq('405 reason', posted.body.reason, 'METHOD_NOT_ALLOWED')
    const deleted = await request(port, '/api/v1/seals', { method: 'DELETE' })
    eq('DELETE ⇒ 405', deleted.status, 405)
    eq('DELETE 405 带 Allow: GET', deleted.headers.get('allow'), 'GET')
    const put = await request(port, '/api/v1/seals/66', { method: 'PUT' })
    eq('PUT 单条 ⇒ 405', put.status, 405)

    section('数据源白名单')
    ok('全程未读任何 *_imports 集合', importsTouched().length === 0, importsTouched())
    ok('只碰 xiai_seals / xiai_faces', fake.touched.every((name) => name === 'xiai_seals' || name === 'xiai_faces'), fake.touched)

    section('纯函数：投影与形态分派')
    const projected = projectSeal({}, [])
    ok('投影空行恰 17 键（键面封闭）', keysOf(projected).length === 17 && sameKeys(projected, ITEM_FIELDS), keysOf(projected))
    eq('投影空行 id 为空串', projected.id, '')
    eq('投影空行 seal_name 为空串（空值口径）', projected.seal_name, '')
    eq('投影空行 seal_code 为空串', projected.seal_code, '')
    eq('投影空行 size_mm 为 null', projected.size_mm, null)
    eq('投影空行 bbox 为 null', projected.bbox, null)
    ok('投影空行 assets 为空数组', Array.isArray(projected.assets) && projected.assets.length === 0)
    eq('形态：无 id ⇒ list', sealShapeOf({ url: '/api/v1/seals' }), 'list')
    eq('形态：?id= ⇒ item', sealShapeOf({ url: '/api/v1/seals?id=66' }), 'item')
    eq('形态：/seals/66 ⇒ item', sealShapeOf({ url: '/api/v1/seals/66' }), 'item')
    eq('形态：/seals/66/x ⇒ unknown', sealShapeOf({ url: '/api/v1/seals/66/x' }), 'unknown')

    section('云库未配置 ⇒ 503 NOT_CONFIGURED（fail-closed，不回落 mock）')
    {
      // 临时清空本进程的云库凭据，走「未配置」真实分支；结束后原样复原（不改磁盘、不落任何值）
      const saved = {}
      for (const name of ['CB_ENV', 'CB_SECRET_ID', 'CB_SECRET_KEY']) {
        saved[name] = process.env[name]
        delete process.env[name]
      }
      const bare = createSealsCatchAllHandler()
      const bareServer = http.createServer((req, res) => bare(req, res))
      const barePort = await new Promise((resolve) => {
        bareServer.listen(0, '127.0.0.1', () => resolve(bareServer.address().port))
      })
      try {
        const notConfigured = await request(barePort, '/api/v1/seals')
        eq('未配置 ⇒ 503', notConfigured.status, 503)
        eq('未配置 reason', notConfigured.body.reason, 'NOT_CONFIGURED')
        eq('未配置也带 no-store', notConfigured.headers.get('cache-control'), 'no-store')
      } finally {
        await new Promise((resolve) => bareServer.close(resolve))
        for (const name of Object.keys(saved)) {
          if (saved[name] !== undefined) process.env[name] = saved[name]
        }
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }

  console.log(`\n${passCount} passed, ${failCount} failed`)
  if (failCount > 0) {
    console.log(`failures: ${failures.join(' | ')}`)
    process.exit(1)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
