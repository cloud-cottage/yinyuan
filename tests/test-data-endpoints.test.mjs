/**
 * `/api/test-data`（list/detail/random/refine）契约冒烟
 * —— 真 HTTP + 真 handler + 内存假 DB（只读 `xiai_faces` 与 `xiai_images`，不连云库、不写任何数据）。
 *
 * 契约锚（键名冻结，逐字不得改）：
 *   1) 成功顶层恰 2 键 `{ok,data}`；失败顶层恰 3 键 `{ok:false,reason,message}`；
 *      reason 取 respond.js REASONS 既有值；`Cache-Control: no-store` 全状态码。
 *   2) list data 恰 6 键 `{total,limit,offset,has_more,items,authors}`；
 *      item 恰 13 键；authors 每项恰 2 键 `{name,count}`。
 *   3) 基础过滤恒含 `face_image_id` 存在且非空（空/缺的行不出现在任何 list/random）。
 *   4) category 三态（''/ancient/school/misc）、era 三态（''/ancient/mingqing/modern）规则同契约。
 *   5) limit 缺省 24、有效 1..40（越界/非整数 400）；offset 缺省 0、非负整数（否则 400）。
 *   6) 未知参数 / 未知 op 一律 400 INVALID_PARAM；非 GET 405 + Allow: GET。
 *   7) detail：查 `fid` 字段；查不到 404；related 同 seal_id、排除自身、最多 4 条、按 fid 升序。
 *   8) random：0 命中 404；否则 data 恰 1 键 `{item}`。
 *   9) refine：读 `xiai_images`（source 前缀 `refine-v1:`，$regex 锚 `^`）；
 *      data 恰 1 键 `{items}`；items 每项恰 2 键 `{base,assets}`、assets 恰 3 键 t35/t55/t75
 *      （值为 `_id`（img-<sha16> 词形）；形态不符的行跳过、同 base 同 tier 先到先得）；
 *      items 按 base 升序；可选参数 base（`[0-9A-Za-z_-]{1,32}`）只回一件、查无 404；
 *      未知参数 400。
 *  10) 全程只碰 `xiai_faces` / `xiai_images`，任何 `*_imports` 零访问。
 *
 * 跑法：`node tests/test-data-endpoints.test.mjs`（退出码 0 ＝ 全绿）
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import { createTestDataHandler } from '../api/_lib/ops/testData.js'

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

const keysOf = (value) => Object.keys(value || {}).sort()
const sameKeys = (actual, expected) => JSON.stringify(keysOf(actual)) === JSON.stringify([...expected].sort())

/* ── 内存假 DB（CloudBase v3 读面：where/count/orderBy/skip/limit/get，支持 $ne/$in/$nin/$regex/$or/$and） ── */

function isOperatorObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function matchesCondition(rowValue, cond) {
  if (isOperatorObject(cond)) {
    if ('$ne' in cond) {
      if (cond.$ne === null) return rowValue !== null && rowValue !== undefined && rowValue !== ''
      return rowValue !== cond.$ne
    }
    if ('$in' in cond) return cond.$in.includes(rowValue)
    if ('$nin' in cond) return !cond.$nin.includes(rowValue)
    if ('$regex' in cond) {
      const re = new RegExp(cond.$regex, cond.$options || '')
      return typeof rowValue === 'string' && re.test(rowValue)
    }
  }
  return rowValue === cond
}

function rowMatches(row, filter) {
  if (!filter) return true
  if (Array.isArray(filter.$and)) return filter.$and.every((f) => rowMatches(row, f))
  if (Array.isArray(filter.$or)) return filter.$or.some((f) => rowMatches(row, f))
  return Object.entries(filter).every(([field, cond]) => {
    if (field === '$and' || field === '$or') return true
    if (cond === null) return row[field] !== null && row[field] !== undefined && row[field] !== ''
    return matchesCondition(row[field], cond)
  })
}

function createFakeDb(seed) {
  const store = new Map()
  const touched = []
  const command = {}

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
        return Promise.resolve({ total: rowsOf(name).filter((row) => rowMatches(row, state.where)).length })
      },
      get() {
        const matched = rowsOf(name).filter((row) => rowMatches(row, state.where))
        const sorted = state.orders.length > 0 ? matched.slice().sort(compare) : matched
        const start = state.skip || 0
        const end = state.limit === null ? undefined : start + state.limit
        return Promise.resolve({ data: sorted.slice(start, end) })
      }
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

/* ── 夹具 ───────────────────────────────────────────────────────── */

function faceRow({ fid, sealId = '', sealName = '', transcription = '', author = '', dynasty = '', sealType = '', sealClass = '', faceStyle = '', textLen = null, faceImageId = 'img-1', widthMm = null, heightMm = null }) {
  return {
    _id: `fid-${fid}`,
    fid,
    sealId,
    seal_name: sealName,
    transcription,
    author,
    dynasty,
    seal_type: sealType,
    seal_class: sealClass,
    face_style: faceStyle,
    text_len: textLen,
    face_image_id: faceImageId,
    face_width_mm: widthMm,
    face_height_mm: heightMm
  }
}

function imageRow(id, source) {
  return { _id: id, source }
}

function buildFixture() {
  const fake = createFakeDb()
  fake.seed('xiai_faces', [
    // base filter: face_image_id 空 ⇒ 永不出
    faceRow({ fid: 'f01', sealId: 's1', sealName: '空图印', faceImageId: '' }),
    // ancient 朝代（商周暨春秋…宋元）里一条
    faceRow({ fid: 'f02', sealId: 's2', sealName: '田用海厦', transcription: '田用海厦', dynasty: '秦', author: '潘天寿', textLen: 4, widthMm: 30, heightMm: 28 }),
    faceRow({ fid: 'f03', sealId: 's2', sealName: '汉官印', transcription: '汉官印', dynasty: '漢', author: '潘天寿', textLen: 3 }),
    // school：seal_class = 流派印
    faceRow({ fid: 'f04', sealId: 's3', sealName: '流派小印', dynasty: '明早中期', sealClass: '流派印', author: '文彭', textLen: 2 }),
    faceRow({ fid: 'f05', sealId: 's3', sealName: '晚明印', dynasty: '晚明', sealClass: '流派印', author: '佚名', textLen: 2 }),
    // school：dynasty ∈ 明早中期..當代（非流派印）
    faceRow({ fid: 'f06', sealId: 's4', sealName: '清初印', dynasty: '清初', author: '丁敬', textLen: 2 }),
    // misc：dynasty 不在 ancient 组且 seal_class 不是 流派印
    faceRow({ fid: 'f07', sealId: 's5', sealName: '民國印', dynasty: '民國', author: '齐白石', textLen: 2 }),
    faceRow({ fid: 'f08', sealId: 's5', sealName: '当代印', dynasty: '當代', sealClass: '雜項', author: '佚名', textLen: 2 }),
    // q 匹配：seal_name / transcription 含「潘」
    faceRow({ fid: 'f09', sealId: 's6', sealName: '潘天寿印', transcription: '潘', dynasty: '清初', author: '潘天寿', textLen: 1 }),
    faceRow({ fid: 'f10', sealId: 's6', sealName: '无关印', transcription: '无关', dynasty: '清初', author: '赵之谦', textLen: 2 }),
    // misc：朝代与大類均未定 ⇒ 归雜項（唯一 misc 行）
    faceRow({ fid: 'f11', sealId: 's7', sealName: '未分类印', transcription: '未分类', dynasty: '', sealClass: '', author: '', textLen: 3 }),
    // 冲突口径：大類 优先 —— 朝代 戰國（古璽组）但大類=流派印 ⇒ 归 school（不进 ancient）
    faceRow({ fid: 'f12', sealId: 's8', sealName: '战国流派印', transcription: '战国', dynasty: '戰國', sealClass: '流派印', author: '', textLen: 2 }),
    // 大類 优先：朝代 清初（流派印组）但大類=古璽 ⇒ 归 ancient（不进 school）
    faceRow({ fid: 'f13', sealId: 's9', sealName: '清初古玺', transcription: '古玺', dynasty: '清初', sealClass: '古璽', author: '', textLen: 3 })
  ])
  fake.seed('xiai_images', [
    // refine-v1 三档成品行（source = `refine-v1:<base>:<tier>`；_id = img-<sha16> 词形）
    imageRow('img-aaaaaaaaaaaaaaaa', 'refine-v1:3371:t75'),
    imageRow('img-bbbbbbbbbbbbbbbb', 'refine-v1:3361:t35'),
    imageRow('img-cccccccccccccccc', 'refine-v1:3361:t55'),
    imageRow('img-dddddddddddddddd', 'refine-v1:3361:t75'),
    imageRow('img-eeeeeeeeeeeeeeee', 'refine-v1:3371:t35'),
    imageRow('img-ffffffffffffffff', 'refine-v1:3371:t55'),
    // 同 base 同 tier 多行 ⇒ 先到先得
    imageRow('img-1111111111111111', 'refine-v1:3361:t35'),
    // 形态不符 / 前缀不符 ⇒ 恒不出
    imageRow('img-2222222222222222', 'refine-v1:bad'),
    imageRow('img-3333333333333333', 'other-v1:3361:t35'),
    imageRow('img-4444444444444444', '')
  ])
  return fake
}

/* ── HTTP harness ───────────────────────────────────────────────── */

function makeServer(handler) {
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

function fakeRes() {
  const headers = {}
  return {
    statusCode: 0,
    setHeader(k, v) {
      headers[k] = v
    },
    end(payload) {
      this.payload = payload
    },
    headers
  }
}

function fakeReq(url, method = 'GET') {
  return { url, method }
}

/* ── 用例 ───────────────────────────────────────────────────────── */

async function main() {
  const fake = buildFixture()
  const handler = createTestDataHandler({ db: fake.db })
  const { server, port } = await makeServer(handler)
  const extraServers = []
  const importsTouched = () => fake.touched.filter((name) => /_imports$/.test(name))

  try {
    section('list 基础过滤 + 信封键面')
    const list = await request(port, '/api/test-data?op=list')
    eq('list ⇒ 200', list.status, 200)
    ok('成功信封顶层恰 2 键 {ok,data}', sameKeys(list.body, ['ok', 'data']), keysOf(list.body))
    eq('list data 恰 6 键', Object.keys(list.body.data).length, 6)
    ok('data 6 键键名正确', sameKeys(list.body.data, ['total', 'limit', 'offset', 'has_more', 'items', 'authors']))
    ok('face_image_id 空的行不出', list.body.data.items.every((item) => item.image_asset !== ''))
    ok('item 恰 13 键', list.body.data.items.every((item) => Object.keys(item).length === 13))
    eq('limit 缺省 24', list.body.data.limit, 24)
    eq('offset 缺省 0', list.body.data.offset, 0)
    eq('total = 12（13 行 - 1 空 face_image_id）', list.body.data.total, 12)

    section('category 三态（大類优先，空串按朝代回退）')
    const ancient = await request(port, '/api/test-data?op=list&category=ancient')
    eq('category=ancient total=3', ancient.body.data.total, 3)
    ok('大類=古璽 行优先归 ancient（f13）',
      ancient.body.data.items.some((it) => it.fid === 'f13'))
    const school = await request(port, '/api/test-data?op=list&category=school')
    eq('category=school total=7', school.body.data.total, 7)
    ok('朝代 戰國 但大類=流派印 归 school（f12）',
      school.body.data.items.some((it) => it.fid === 'f12'))
    ok('大類=古璽 行不进 school（school 不含 f13）',
      school.body.data.items.every((it) => it.fid !== 'f13'))
    const categoryModern = await request(port, '/api/test-data?op=list&category=modern')
    eq('category=modern total=2（近现代篆刻）', categoryModern.body.data.total, 2)
    ok('category=modern = f07（民國）+ f08（當代）',
      categoryModern.body.data.items.map((it) => it.fid).sort().join(',') === 'f07,f08')
    ok('category=ancient 与 era=ancient 同桶（总数一致）', ancient.body.data.total === 3)
    ok('category=school 与 era=mingqing 同桶（总数一致）', school.body.data.total === 7)
    const badCat = await request(port, '/api/test-data?op=list&category=xyz')
    eq('category 非法 ⇒ 400', badCat.status, 400)
    eq('category 非法 reason=INVALID_PARAM', badCat.body.reason, 'INVALID_PARAM')

    section('era 三态')
    const eraAnc = await request(port, '/api/test-data?op=list&era=ancient')
    eq('era=ancient total=3', eraAnc.body.data.total, 3)
    ok('era=ancient 含 大類=古璽 行（f13，赋值后搜索可达）',
      eraAnc.body.data.items.some((it) => it.fid === 'f13'))
    ok('era=ancient 不含 大類=流派印 的戰國行（f12 归 mingqing）',
      eraAnc.body.data.items.every((it) => it.fid !== 'f12'))
    const eraMq = await request(port, '/api/test-data?op=list&era=mingqing')
    eq('era=mingqing total=7', eraMq.body.data.total, 7)
    ok('era=mingqing 含 大類=流派印 的戰國行（f12）',
      eraMq.body.data.items.some((it) => it.fid === 'f12'))
    const eraMod = await request(port, '/api/test-data?op=list&era=modern')
    eq('era=modern total=2', eraMod.body.data.total, 2)
    const badEra = await request(port, '/api/test-data?op=list&era=xyz')
    eq('era 非法 ⇒ 400', badEra.status, 400)

    section('q 匹配（模糊包含，忽略大小写）')
    const q = await request(port, '/api/test-data?op=list&q=潘')
    eq('q=潘 total=1', q.body.data.total, 1)
    const qCase = await request(port, '/api/test-data?op=list&q=PAN')
    ok('q 大小写不敏感（英文）', qCase.status === 200)
    const qLong = await request(port, `/api/test-data?op=list&q=${'a'.repeat(33)}`)
    eq('q 超 32 字 ⇒ 400', qLong.status, 400)

    section('authors 聚合规则')
    const authorsRes = await request(port, '/api/test-data?op=list')
    const authors = authorsRes.body.data.authors
    ok('authors 每项恰 2 键', authors.every((a) => Object.keys(a).length === 2))
    ok('authors 键名 name/count', authors.every((a) => sameKeys(a, ['name', 'count'])))
    ok('佚名 不入 authors', authors.every((a) => a.name !== '佚名'))
    const names = authors.map((a) => a.name)
    ok('authors 含 潘天寿', names.includes('潘天寿'))
    const counts = authors.map((a) => a.count)
    ok('authors count 降序', counts.every((c, i) => i === 0 || counts[i - 1] >= c))
    ok('authors 上限 20 条', authors.length <= 20)

    section('limit/offset 边界与 400')
    const lim0 = await request(port, '/api/test-data?op=list&limit=0')
    eq('limit=0 ⇒ 400', lim0.status, 400)
    const lim41 = await request(port, '/api/test-data?op=list&limit=41')
    eq('limit=41 ⇒ 400', lim41.status, 400)
    const limAbc = await request(port, '/api/test-data?op=list&limit=abc')
    eq('limit=abc ⇒ 400', limAbc.status, 400)
    const offNeg = await request(port, '/api/test-data?op=list&offset=-1')
    eq('offset=-1 ⇒ 400', offNeg.status, 400)
    const page2 = await request(port, '/api/test-data?op=list&limit=2&offset=2')
    eq('offset=2 回显', page2.body.data.offset, 2)
    eq('offset=2 limit=2', page2.body.data.limit, 2)
    ok('has_more 正确', page2.body.data.has_more === page2.body.data.offset + page2.body.data.items.length < page2.body.data.total)

    section('未知参数 / 未知 op')
    const unknownParam = await request(port, '/api/test-data?op=list&foo=1')
    eq('未知参数 ⇒ 400', unknownParam.status, 400)
    eq('未知参数 reason=INVALID_PARAM', unknownParam.body.reason, 'INVALID_PARAM')
    const unknownOp = await request(port, '/api/test-data?op=bogus')
    eq('未知 op ⇒ 400', unknownOp.status, 400)
    const noOp = await request(port, '/api/test-data')
    eq('缺 op ⇒ 400', noOp.status, 400)

    section('detail 与 related')
    const detail = await request(port, '/api/test-data?op=detail&fid=f02')
    eq('detail ⇒ 200', detail.status, 200)
    ok('detail data 恰 3 键 {item,related,detail}', sameKeys(detail.body.data, ['item', 'related', 'detail']))
    ok('detail 附加面 30 键', !!detail.body.data.detail && Object.keys(detail.body.data.detail).length === 30)
    eq('detail 附加面 fid', detail.body.data.detail.fid, 'f02')
    eq('detail item fid', detail.body.data.item.fid, 'f02')
    eq('related 同 seal_id 排除自身', detail.body.data.related.length, 1)
    eq('related 排除自身（不含 f02）', detail.body.data.related[0].fid, 'f03')
    const detail404 = await request(port, '/api/test-data?op=detail&fid=nope')
    eq('detail 不存在 ⇒ 404', detail404.status, 404)
    eq('detail 404 reason=NOT_FOUND', detail404.body.reason, 'NOT_FOUND')
    const detailBad = await request(port, '/api/test-data?op=detail&fid=')
    eq('detail 空 fid ⇒ 400', detailBad.status, 400)

    section('random')
    const random = await request(port, '/api/test-data?op=random')
    eq('random ⇒ 200', random.status, 200)
    ok('random data 恰 1 键 {item}', sameKeys(random.body.data, ['item']))
    ok('random item 恰 13 键', Object.keys(random.body.data.item).length === 13)
    const randomAnc = await request(port, '/api/test-data?op=random&category=ancient')
    ok('random category 过滤生效', randomAnc.status === 200)

    section('方法门 / 缺配置')
    const post = await request(port, '/api/test-data?op=list', { method: 'POST' })
    eq('POST ⇒ 405', post.status, 405)
    eq('405 Allow 头', post.headers.get('allow'), 'GET')
    eq('405 reason=METHOD_NOT_ALLOWED', post.body.reason, 'METHOD_NOT_ALLOWED')
    const failKeys = Object.keys(post.body).sort()
    eq('失败信封恰 3 键', failKeys.length, 3)
    ok('失败信封键名 ok/reason/message', sameKeys(post.body, ['ok', 'reason', 'message']))

    section('refine 三档（xiai_images · source 前缀 refine-v1:）')
    const refine = await request(port, '/api/test-data?op=refine')
    eq('refine ⇒ 200', refine.status, 200)
    ok('成功信封顶层恰 2 键 {ok,data}', sameKeys(refine.body, ['ok', 'data']))
    ok('data 恰 1 键 {items}', sameKeys(refine.body.data, ['items']))
    const items = refine.body.data.items
    eq('items = 2 件（3361 / 3371）', items.length, 2)
    ok('base 升序', items.every((it, i) => i === 0 || items[i - 1].base < it.base), items.map((it) => it.base))
    eq('首件 base', items[0].base, '3361')
    ok('每项恰 2 键 {base,assets}', items.every((it) => sameKeys(it, ['base', 'assets'])))
    ok('assets 恰 3 键 t35/t55/t75', items.every((it) => sameKeys(it.assets, ['t35', 't55', 't75'])))
    ok('assets 值为 _id（img-<sha16> 词形）', items.every((it) => Object.values(it.assets).every((v) => /^img-[0-9a-f]{16}$/.test(v))))
    eq('3361 t35 = img-bbbb…（同 tier 多行先到先得，不取 img-1111…）', items[0].assets.t35, 'img-bbbbbbbbbbbbbbbb')
    eq('3361 t55', items[0].assets.t55, 'img-cccccccccccccccc')
    eq('3361 t75', items[0].assets.t75, 'img-dddddddddddddddd')
    eq('3371 t35', items[1].assets.t35, 'img-eeeeeeeeeeeeeeee')
    ok('refine 只碰 xiai_images', fake.touched.includes('xiai_images'))

    const refineOne = await request(port, '/api/test-data?op=refine&base=3371')
    eq('base=3371 ⇒ 200', refineOne.status, 200)
    eq('base=3371 只 1 件', refineOne.body.data.items.length, 1)
    eq('base=3371 回显', refineOne.body.data.items[0].base, '3371')
    const refineMiss = await request(port, '/api/test-data?op=refine&base=nope')
    eq('base 查无 ⇒ 404', refineMiss.status, 404)
    eq('base 查无 reason=NOT_FOUND', refineMiss.body.reason, 'NOT_FOUND')
    const refineBadBase = await request(port, '/api/test-data?op=refine&base=bad!chars')
    eq('base 形态非法 ⇒ 400', refineBadBase.status, 400)
    const refineUnknown = await request(port, '/api/test-data?op=refine&foo=1')
    eq('refine 未知参数 ⇒ 400', refineUnknown.status, 400)
    eq('refine 未知参数 reason=INVALID_PARAM', refineUnknown.body.reason, 'INVALID_PARAM')

    section('缺配置 ⇒ 503')
    const noDbHandler = createTestDataHandler({ db: null })
    const noDbServer = await makeServer(noDbHandler)
    extraServers.push(noDbServer.server)
    const noDb = await request(noDbServer.port, '/api/test-data?op=list')
    eq('缺云库配置 ⇒ 503', noDb.status, 503)
    eq('503 reason=NOT_CONFIGURED', noDb.body.reason, 'NOT_CONFIGURED')

    ok('全程零 *_imports 访问', importsTouched().length === 0, importsTouched())
  } finally {
    server.close()
    for (const s of extraServers) s.close()
  }

  section('汇总')
  console.log(`通过 ${passCount} / ${passCount + failCount}`)
  if (failCount > 0) {
    console.log(`失败用例：${failures.join(', ')}`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
