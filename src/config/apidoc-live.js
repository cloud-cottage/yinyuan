/**
 * API 文档内容 —— 第三段：**3 接口明细**（七个只读端点逐节）＋ **4 对接提示**。
 *
 * 单一真源拆分：本文件与 `apidoc.js` / `apidoc-endpoints.js` 合计 3 个内容模块，
 * `apidoc.js` 负责汇总导出，页面只从 `@/config/apidoc.js` 读数据（本文件不直接对外）。
 *
 * 章节号约定（本文件只写这两章，不写其它编号）：
 *   - h2：`3 接口明细`、`4 对接提示`
 *   - h3：`3.1`～`3.7` 七个端点
 *   - `1 概述` 与 `2 通用约定`（2.1 分页 / 2.2 排序与字段投影 / 2.3 错误信封与错误码）
 *     由 `apidoc.js` / `apidoc-endpoints.js` 承担，本文件只引用、不复写。
 *
 * 口径来源（不在此处复述规范正文，只落对客文案）：
 *   规范 v1.43 §7.14-2（W-YS-9 结案）／ 判据 AC-137 ～ AC-142。
 *
 * 撰写纪律：
 *   - 对客措辞：只说「能拿到什么、怎么传参、返回什么、有什么限制」；不写集合名、
 *     内部字段与实现细节（规范 §7.14-2 ⑩）。
 *   - 字段清单与 `api/v1/*.js` 的对外封闭键面逐字一致：`dynasties` 四块 /
 *     `authors` 17 键 / `inscriptions` 16 键 / `seals` 17 键 / `faces` 17 键 /
 *     `books` 11 键 / `publishers` 13 键；字段名一律用响应里的原名，不改写、不自造别名。
 *   - `total` 为动态值：一律文字占位（`dynasties` 固定 15 除外），示例一律注明
 *     「示例值，实际以响应为准」；数值字段可能为 `null`。
 *
 * parts 片段类型：{ t } 纯文本 · { c } 行内代码
 * 块类型：h2 h3 p code quote ul ol table hr
 */

const BASE = 'https://yinyuan2026.vercel.app/api/v1'

/** 七个端点共用的鉴权头说明。 */
const authParts = [
  { t: '请求头须携带 ' },
  { c: 'Authorization: ApiKey <key>' },
  { t: '。若未携带该头，可改用 ' },
  { c: 'X-API-Key: <key>' },
  { t: '；两个头同时出现时以 ' },
  { c: 'Authorization' },
  { t: ' 为准。其中 ' },
  { c: '<key>' },
  { t: ' 请替换为你自己的 API key。' },
]

/** 七个端点共用的限流说明（每日 1000 次/键/自然日）。 */
const rateParts = [
  { t: '限流：每日 1000 次/键/自然日（Asia/Shanghai 00:00 重置），当日超出上限返回 ' },
  { c: '429 RATE_LIMITED' },
  { t: '，请次日再试。' },
]

/** 分页通则（只在章首写一次，各端点只列差异）。 */
const pagingParts = [
  { t: '除 ' },
  { c: '3.1 dynasties' },
  { t: ' 外的六个端点均分页：' },
  { c: 'cursor' },
  { t: ' 为主、' },
  { c: 'offset' },
  { t: ' 兼容，两者互斥（同时传入返回 ' },
  { c: '400 INVALID_PARAM' },
  { t: '）；' },
  { c: 'limit' },
  { t: ' 缺省 ' },
  { c: '50' },
  { t: '、上限 ' },
  { c: '200' },
  { t: '（超出按上限截断，不报错）。成功响应的 ' },
  { c: 'data' },
  { t: ' 恰含四键 ' },
  { c: 'items' },
  { t: '、' },
  { c: 'limit' },
  { t: '、' },
  { c: 'next_cursor' },
  { t: '、' },
  { c: 'has_more' },
  { t: '；请求带 ' },
  { c: 'with_total=1' },
  { t: ' 时多一个 ' },
  { c: 'total' },
  { t: '。' },
]

export const liveBlocks = [
  /* ================ 3 接口明细 ================ */
  { type: 'h2', t: '3 接口明细' },
  {
    type: 'p',
    parts: [
      { t: '本章逐节列出当前可调用的 7 个只读端点，基础地址：' },
      { c: BASE },
      { t: '。7 个端点的请求方法均为 ' },
      { c: 'GET' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '统一信封：成功响应顶层恰两键 ' },
      { c: 'ok=true' },
      { t: ' 与 ' },
      { c: 'data' },
      { t: '；失败响应顶层恰三键 ' },
      { c: 'ok=false' },
      { t: '、' },
      { c: 'reason' },
      { t: '、' },
      { c: 'message' },
      { t: '（失败响应不含 ' },
      { c: 'data' },
      { t: '）。' },
    ],
  },
  { type: 'p', parts: authParts },
  { type: 'p', parts: rateParts },
  { type: 'p', parts: pagingParts },
  {
    type: 'p',
    parts: [
      { t: '排序（' },
      { c: 'sort' },
      { t: '）与字段投影（' },
      { c: 'fields' },
      { t: '）的写法见 2.2。下文各端点只列本端点的差异：筛选参数、排序可用字段、是否支持单条查询与字段清单。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '字段清单为封闭集：每项恰好含下列键，不多不少；数值字段可能为 ' },
      { c: 'null' },
      { t: '，字符串字段可能为空字符串，数组字段无值时为空数组。' },
    ],
  },

  /* ---------------- 3.1 dynasties ---------------- */
  { type: 'h3', t: '3.1 dynasties：朝代值域' },
  {
    type: 'p',
    parts: [
      { t: '返回朝代值域（固定 15 个朝代）与各朝代的收录条数，可用于构建按朝代筛选的选项。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/dynasties' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：本端点不分页，' },
      { c: 'limit' },
      { t: ' 与 ' },
      { c: 'offset' },
      { t: ' 一律忽略，传入任意值都不报错，始终返回全部 15 项。' },
    ],
  },
  { type: 'p', parts: [{ t: '返回字段：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.total' }], [{ t: '朝代值域条数，固定为 15。' }]],
      [[{ c: 'data.items[]' }], [{ t: '朝代列表，按对外显示顺序排列，共 15 项。' }]],
      [[{ c: 'data.items[].seq' }], [{ t: '序号，1～15。' }]],
      [[{ c: 'data.items[].value' }], [{ t: '朝代名称。' }]],
      [
        [{ c: 'data.counts.faces' }],
        [{ t: '按朝代的印面条目数；键为朝代名称，只含条数大于 0 的朝代。' }],
      ],
      [
        [{ c: 'data.counts.seals' }],
        [{ t: '按朝代的玺印条目数；键为朝代名称，只含条数大于 0 的朝代。' }],
      ],
      [[{ c: 'data.unrecorded.faces' }], [{ t: '未记录朝代的印面条目数。' }]],
      [[{ c: 'data.unrecorded.seals' }], [{ t: '未记录朝代的玺印条目数。' }]],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/dynasties"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "total": 15,
    "items": [
      { "seq": 1, "value": "商周暨春秋" },
      { "seq": 2, "value": "戰國" }
    ],
    "counts": {
      "faces": { "戰國": 23 },
      "seals": { "戰國": 23 }
    },
    "unrecorded": { "faces": 56, "seals": 56 }
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列前 2 项，响应实际返回共 15 项；' },
      { c: 'counts' },
      { t: ' 与 ' },
      { c: 'unrecorded' },
      { t: ' 为示例值，实际以响应为准。' },
    ],
  },
  { type: 'hr' },

  /* ---------------- 3.2 authors ---------------- */
  { type: 'h3', t: '3.2 authors：印人（作者）名录' },
  {
    type: 'p',
    parts: [
      {
        t: '按分页返回印人（作者）名录；每页附带游标与是否还有下一页，并标明本次返回的数据来源（card 或 snapshot）。',
      },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/authors' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：按 2.1 通则，' },
      { c: 'cursor' },
      { t: ' 为主、' },
      { c: 'offset' },
      { t: ' 兼容、两者互斥；本端点支持 ' },
      { c: 'cursor' },
      { t: ' 翻页（回包 ' },
      { c: 'next_cursor' },
      { t: ' 为空串即没有下一页），并支持 ' },
      { c: 'with_total=1' },
      { t: ' 追加总条数 ' },
      { c: 'total' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '筛选：本端点没有筛选参数。排序 ' },
      { c: 'sort' },
      { t: ' 的可用字段为下表全部字段与 ' },
      { c: '_id' },
      { t: '（缺省 ' },
      { c: '_id' },
      { t: ' 升序，字段名前加 ' },
      { c: '-' },
      { t: ' 表示降序）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '单条查询：支持 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/authors?id=<id>' },
      { t: ' 与 URL 尾段 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/authors/<id>' },
      { t: ' 两种写法，命中返回 ' },
      { c: '200' },
      { t: ' 且 ' },
      { c: 'data' },
      { t: ' 为单个印人对象（不是列表），未命中返回 ' },
      { c: '404 NOT_FOUND' },
      { t: '，错误信封与错误码见 2.3。' },
    ],
  },
  { type: 'p', parts: [{ t: 'data 键：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.items[]' }], [{ t: '本页印人列表，每项 17 个字段，见下表。' }]],
      [[{ c: 'data.limit' }], [{ t: '本次生效的每页条数（缺省 50，上限 200）。' }]],
      [[{ c: 'data.next_cursor' }], [{ t: '下一页游标，不透明字符串；空串表示没有下一页。' }]],
      [[{ c: 'data.has_more' }], [{ t: '是否还有下一页，布尔。' }]],
      [
        [{ c: 'data.source' }],
        [{ t: '本次返回的数据来源标记，取值 ' }, { c: 'card' }, { t: ' 或 ' }, { c: 'snapshot' }, { t: '。' }],
      ],
      [
        [{ c: 'data.total' }],
        [{ t: '当前收录总条数（动态值），仅当请求带 with_total=1 时返回，以响应为准。' }],
      ],
    ],
  },
  { type: 'p', parts: [{ t: 'items[] 每项字段（封闭 17 键）：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'id' }], [{ t: '印人编号。' }]],
      [[{ c: 'card_id' }], [{ t: '外部对照编号，字符串；可能为空。' }]],
      [[{ c: 'name' }], [{ t: '姓名，字符串；可能为空。' }]],
      [[{ c: 'renowned_name' }], [{ t: '著称姓名，字符串；可能为空。' }]],
      [[{ c: 'family_name' }], [{ t: '姓，字符串；可能为空。' }]],
      [[{ c: 'given_name' }], [{ t: '名，字符串；可能为空。' }]],
      [[{ c: 'family_name_cht' }], [{ t: '姓（繁体写法），字符串；可能为空。' }]],
      [[{ c: 'given_name_cht' }], [{ t: '名（繁体写法），字符串；可能为空。' }]],
      [[{ c: 'courtesy_name' }], [{ t: '字，字符串；可能为空。' }]],
      [[{ c: 'art_name' }], [{ t: '号，字符串；可能为空。' }]],
      [[{ c: 'zhaihao' }], [{ t: '斋号，字符串；可能为空。' }]],
      [[{ c: 'zhaihao_alts' }], [{ t: '斋号的其它写法，数组；无值为空数组。' }]],
      [[{ c: 'biehao_text' }], [{ t: '别号，字符串；可能为空。' }]],
      [[{ c: 'birth_year' }], [{ t: '生年，数值；可能为 null。' }]],
      [[{ c: 'mature_year' }], [{ t: '成年年份，数值；可能为 null。' }]],
      [[{ c: 'tags' }], [{ t: '标签，数组；无值为空数组。' }]],
      [[{ c: 'cbdb_id' }], [{ t: '外部数据库对照编号，字符串；可能为空。' }]],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/authors?limit=20&with_total=1"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "PR000000001",
        "card_id": "900289963",
        "name": "郭照",
        "renowned_name": "",
        "family_name": "郭",
        "given_name": "照",
        "family_name_cht": "郭",
        "given_name_cht": "照",
        "courtesy_name": "容光",
        "art_name": "曉樓",
        "zhaihao": "",
        "zhaihao_alts": [],
        "biehao_text": "",
        "birth_year": 1827,
        "mature_year": null,
        "tags": [],
        "cbdb_id": ""
      }
    ],
    "limit": 20,
    "next_cursor": "<下一页游标，空串表示没有下一页>",
    "has_more": true,
    "source": "card",
    "total": <当前收录条数>
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列 1 项；' },
      { c: 'total' },
      { t: ' 为文字占位，实际以响应为准。' },
    ],
  },
  { type: 'hr' },

  /* ---------------- 3.3 inscriptions ---------------- */
  { type: 'h3', t: '3.3 inscriptions：印文条目' },
  {
    type: 'p',
    parts: [
      { t: '按分页返回印文条目，只含玺印条目、不含印面（印面见 ' },
      { c: '3.5 faces' },
      { t: '）；支持按朝代、类型、类别、作者筛选。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/inscriptions' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：按 2.1 通则（' },
      { c: 'cursor' },
      { t: ' 为主、' },
      { c: 'offset' },
      { t: ' 兼容、' },
      { c: 'with_total=1' },
      { t: ' 追加 ' },
      { c: 'total' },
      { t: '）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '筛选（等值匹配，可多条件并存，取值为空视为未给该条件）：' },
      { c: 'dynasty' },
      { t: '、' },
      { c: 'seal_type' },
      { t: '、' },
      { c: 'category' },
      { t: '、' },
      { c: 'author' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '排序 ' },
      { c: 'sort' },
      { t: ' 可用字段：' },
      { c: '_id' },
      { t: '、' },
      { c: 'created_at' },
      { t: '、' },
      { c: 'updated_at' },
      { t: '、' },
      { c: 'face_count' },
      { t: '、' },
      { c: 'view_count' },
      { t: '（缺省 ' },
      { c: '_id' },
      { t: ' 升序，字段名前加 ' },
      { c: '-' },
      { t: ' 表示降序）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '单条查询：本端点只支持列表，传入 ' },
      { c: 'id' },
      { t: ' 会返回 ' },
      { c: '400 INVALID_PARAM' },
      { t: '。' },
    ],
  },
  { type: 'p', parts: [{ t: 'data 键：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.items[]' }], [{ t: '本页印文条目列表，每项 16 个字段，见下表。' }]],
      [[{ c: 'data.limit' }], [{ t: '本次生效的每页条数（缺省 50，上限 200）。' }]],
      [[{ c: 'data.next_cursor' }], [{ t: '下一页游标，不透明字符串；空串表示没有下一页。' }]],
      [[{ c: 'data.has_more' }], [{ t: '是否还有下一页，布尔。' }]],
      [
        [{ c: 'data.total' }],
        [{ t: '当前收录总条数（动态值），仅当请求带 with_total=1 时返回，以响应为准。' }],
      ],
    ],
  },
  { type: 'p', parts: [{ t: 'items[] 每项字段（封闭 16 键）：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'id' }], [{ t: '条目编号。' }]],
      [[{ c: 'seal_name' }], [{ t: '印名，字符串；可能为空。' }]],
      [[{ c: 'transcription' }], [{ t: '释文，字符串；可能为空。' }]],
      [[{ c: 'author' }], [{ t: '作者，字符串；可能为空。' }]],
      [[{ c: 'dynasty' }], [{ t: '朝代，字符串；可能为空。' }]],
      [[{ c: 'seal_type' }], [{ t: '类型，字符串；可能为空。' }]],
      [[{ c: 'seal_style' }], [{ t: '风格，字符串；可能为空。' }]],
      [[{ c: 'material' }], [{ t: '材质，字符串；可能为空。' }]],
      [[{ c: 'shape' }], [{ t: '形制，字符串；可能为空。' }]],
      [[{ c: 'category' }], [{ t: '类别，字符串；可能为空。' }]],
      [[{ c: 'seal_no' }], [{ t: '编号，数值；可能为 null。' }]],
      [[{ c: 'face_count' }], [{ t: '印面数量，数值；可能为 null。' }]],
      [[{ c: 'view_count' }], [{ t: '浏览次数，数值；可能为 null。' }]],
      [[{ c: 'asset_kind' }], [{ t: '影像资源类型，字符串；可能为空。' }]],
      [[{ c: 'updated_at' }], [{ t: '更新时间，字符串。' }]],
      [[{ c: 'created_at' }], [{ t: '创建时间，字符串。' }]],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/inscriptions?dynasty=清中期&limit=20"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "S000000001",
        "seal_name": "郭照印",
        "transcription": "郭照之印",
        "author": "郭照",
        "dynasty": "清中期",
        "seal_type": "白文",
        "seal_style": "",
        "material": "石",
        "shape": "方",
        "category": "",
        "seal_no": null,
        "face_count": 1,
        "view_count": 0,
        "asset_kind": "FACE",
        "updated_at": "2026-12-20T00:00:00.000Z",
        "created_at": "2026-12-20T00:00:00.000Z"
      }
    ],
    "limit": 20,
    "next_cursor": "<下一页游标，空串表示没有下一页>",
    "has_more": true,
    "total": <当前收录条数>
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列 1 项；' },
      { c: 'total' },
      { t: ' 为文字占位，实际以响应为准。' },
    ],
  },
  { type: 'hr' },

  /* ---------------- 3.4 seals ---------------- */
  { type: 'h3', t: '3.4 seals：玺印条目' },
  {
    type: 'p',
    parts: [
      { t: '按分页返回玺印条目及其影像资源清单；支持按朝代、类型筛选，也支持单条查询。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/seals' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '单条查询：支持 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/seals?id=<id>' },
      { t: ' 与 URL 尾段 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/seals/<id>' },
      { t: ' 两种写法，命中返回单个对象，未命中返回 ' },
      { c: '404 NOT_FOUND' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：按 2.1 通则（' },
      { c: 'cursor' },
      { t: ' 为主、' },
      { c: 'offset' },
      { t: ' 兼容、' },
      { c: 'with_total=1' },
      { t: ' 追加 ' },
      { c: 'total' },
      { t: '）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '筛选（等值匹配，可多条件并存，取值为空视为未给该条件）：' },
      { c: 'dynasty' },
      { t: '、' },
      { c: 'seal_type' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '排序 ' },
      { c: 'sort' },
      { t: ' 可用字段：' },
      { c: '_id' },
      { t: '、' },
      { c: 'created_at' },
      { t: '、' },
      { c: 'updated_at' },
      { t: '（缺省 ' },
      { c: '_id' },
      { t: ' 升序，字段名前加 ' },
      { c: '-' },
      { t: ' 表示降序）。' },
    ],
  },
  { type: 'p', parts: [{ t: 'data 键：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.items[]' }], [{ t: '本页玺印条目列表，每项 17 个字段，见下表。' }]],
      [[{ c: 'data.limit' }], [{ t: '本次生效的每页条数（缺省 50，上限 200）。' }]],
      [[{ c: 'data.next_cursor' }], [{ t: '下一页游标，不透明字符串；空串表示没有下一页。' }]],
      [[{ c: 'data.has_more' }], [{ t: '是否还有下一页，布尔。' }]],
      [
        [{ c: 'data.total' }],
        [{ t: '当前收录总条数（动态值），仅当请求带 with_total=1 时返回，以响应为准。' }],
      ],
    ],
  },
  { type: 'p', parts: [{ t: 'items[] 每项字段（封闭 17 键）：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'id' }], [{ t: '玺印条目编号。' }]],
      [[{ c: 'seal_code' }], [{ t: '玺印代码，字符串；可能为空。' }]],
      [[{ c: 'seal_name' }], [{ t: '印名，字符串；可能为空。' }]],
      [[{ c: 'transcription' }], [{ t: '释文，字符串；可能为空。' }]],
      [[{ c: 'dynasty' }], [{ t: '朝代，字符串；可能为空。' }]],
      [[{ c: 'author' }], [{ t: '作者，字符串；可能为空。' }]],
      [[{ c: 'material' }], [{ t: '材质，字符串；可能为空。' }]],
      [[{ c: 'shape' }], [{ t: '形制，字符串；可能为空。' }]],
      [[{ c: 'seal_type' }], [{ t: '类型，字符串；可能为空。' }]],
      [[{ c: 'seal_style' }], [{ t: '风格，字符串；可能为空。' }]],
      [[{ c: 'size_mm' }], [{ t: '尺寸（宽、高，毫米），对象；可能为 null。' }]],
      [[{ c: 'bbox' }], [{ t: '外接框坐标，对象；可能为 null。' }]],
      [[{ c: 'rights_status' }], [{ t: '权利状态，字符串；可能为空。' }]],
      [[{ c: 'review_status' }], [{ t: '审核状态，字符串；可能为空。' }]],
      [[{ c: 'created_at' }], [{ t: '创建时间，字符串。' }]],
      [[{ c: 'updated_at' }], [{ t: '更新时间，字符串。' }]],
      [
        [{ c: 'assets' }],
        [
          { t: '影像资源列表，每个元素恰 5 键：' },
          { c: 'asset_id' },
          { t: '、' },
          { c: 'kind' },
          { t: '、' },
          { c: 'seq' },
          { t: '、' },
          { c: 'width' },
          { t: '、' },
          { c: 'height' },
          { t: '；宽高可能为 null。' },
        ],
      ],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/seals?limit=20"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "S000000001",
        "seal_code": "",
        "seal_name": "郭照印",
        "transcription": "郭照之印",
        "dynasty": "清中期",
        "author": "",
        "material": "石",
        "shape": "方",
        "seal_type": "白文",
        "seal_style": "",
        "size_mm": { "width": 25, "height": 25 },
        "bbox": { "x": 0, "y": 0, "width": 800, "height": 800 },
        "rights_status": "",
        "review_status": "",
        "created_at": "2026-12-20T00:00:00.000Z",
        "updated_at": "2026-12-20T00:00:00.000Z",
        "assets": [
          { "asset_id": "IMG000000001", "kind": "FACE", "seq": 1, "width": 800, "height": 800 }
        ]
      }
    ],
    "limit": 20,
    "next_cursor": "<下一页游标，空串表示没有下一页>",
    "has_more": true,
    "total": <当前收录条数>
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列 1 项；' },
      { c: 'total' },
      { t: ' 为文字占位，实际以响应为准。' },
    ],
  },
  { type: 'hr' },

  /* ---------------- 3.5 faces ---------------- */
  { type: 'h3', t: '3.5 faces：印面条目' },
  {
    type: 'p',
    parts: [
      { t: '按分页返回印面条目；支持按玺印、作者、朝代、类型筛选，也支持单条查询。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/faces' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '单条查询：支持 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/faces?id=<id>' },
      { t: ' 与 URL 尾段 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/faces/<id>' },
      { t: ' 两种写法，命中返回单个对象，未命中返回 ' },
      { c: '404 NOT_FOUND' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：按 2.1 通则（' },
      { c: 'cursor' },
      { t: ' 为主、' },
      { c: 'offset' },
      { t: ' 兼容、' },
      { c: 'with_total=1' },
      { t: ' 追加 ' },
      { c: 'total' },
      { t: '）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '筛选（等值匹配，可多条件并存，取值为空视为未给该条件）：' },
      { c: 'seal_id' },
      { t: '、' },
      { c: 'author_person_id' },
      { t: '、' },
      { c: 'dynasty' },
      { t: '、' },
      { c: 'seal_type' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '排序 ' },
      { c: 'sort' },
      { t: ' 可用字段：' },
      { c: '_id' },
      { t: '、' },
      { c: 'face_no' },
      { t: '、' },
      { c: 'text_len' },
      { t: '、' },
      { c: 'updated_at' },
      { t: '（缺省 ' },
      { c: '_id' },
      { t: ' 升序，字段名前加 ' },
      { c: '-' },
      { t: ' 表示降序）。' },
    ],
  },
  { type: 'p', parts: [{ t: 'data 键：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.items[]' }], [{ t: '本页印面条目列表，每项 17 个字段，见下表。' }]],
      [[{ c: 'data.limit' }], [{ t: '本次生效的每页条数（缺省 50，上限 200）。' }]],
      [[{ c: 'data.next_cursor' }], [{ t: '下一页游标，不透明字符串；空串表示没有下一页。' }]],
      [[{ c: 'data.has_more' }], [{ t: '是否还有下一页，布尔。' }]],
      [
        [{ c: 'data.total' }],
        [{ t: '当前收录总条数（动态值），仅当请求带 with_total=1 时返回，以响应为准。' }],
      ],
    ],
  },
  { type: 'p', parts: [{ t: 'items[] 每项字段（封闭 17 键）：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'id' }], [{ t: '印面条目编号。' }]],
      [[{ c: 'seal_id' }], [{ t: '所属玺印编号，字符串；可能为空。' }]],
      [[{ c: 'seal_name' }], [{ t: '印名，字符串；可能为空。' }]],
      [[{ c: 'stamp_id' }], [{ t: '印章标识，字符串；可能为空。' }]],
      [[{ c: 'author' }], [{ t: '作者，字符串；可能为空。' }]],
      [[{ c: 'author_person_id' }], [{ t: '作者的人物编号，字符串；可能为空。' }]],
      [[{ c: 'dynasty' }], [{ t: '朝代，字符串；可能为空。' }]],
      [[{ c: 'seal_type' }], [{ t: '类型，字符串；可能为空。' }]],
      [[{ c: 'seal_class' }], [{ t: '类别，字符串；可能为空。' }]],
      [[{ c: 'face_no' }], [{ t: '面序号，数值；可能为 null。' }]],
      [[{ c: 'is_primary' }], [{ t: '是否主面，布尔。' }]],
      [[{ c: 'transcription' }], [{ t: '释文，字符串；可能为空。' }]],
      [[{ c: 'text_len' }], [{ t: '释文字数，数值；可能为 null。' }]],
      [[{ c: 'face_style' }], [{ t: '印面风格，字符串；可能为空。' }]],
      [[{ c: 'face_image_id' }], [{ t: '印面图像标识，字符串；可能为空。' }]],
      [[{ c: 'edge_image_ids' }], [{ t: '边款图像标识列表，数组；无值为空数组。' }]],
      [[{ c: 'updated_at' }], [{ t: '更新时间，字符串。' }]],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/faces?seal_id=S000000001&limit=20"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "F000000001",
        "seal_id": "S000000001",
        "seal_name": "郭照印",
        "stamp_id": "ST000000001",
        "author": "郭照",
        "author_person_id": "PR000000001",
        "dynasty": "清中期",
        "seal_type": "白文",
        "seal_class": "",
        "face_no": 1,
        "is_primary": true,
        "transcription": "郭照之印",
        "text_len": 4,
        "face_style": "",
        "face_image_id": "IMG000000001",
        "edge_image_ids": ["IMG000000002"],
        "updated_at": "2026-12-20T00:00:00.000Z"
      }
    ],
    "limit": 20,
    "next_cursor": "<下一页游标，空串表示没有下一页>",
    "has_more": true,
    "total": <当前收录条数>
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列 1 项；' },
      { c: 'total' },
      { t: ' 为文字占位，实际以响应为准。' },
    ],
  },
  { type: 'hr' },

  /* ---------------- 3.6 books ---------------- */
  { type: 'h3', t: '3.6 books：书籍条目' },
  {
    type: 'p',
    parts: [
      { t: '按分页返回书籍条目；支持按出版者、作者、首版年份筛选，也支持单条查询。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/books' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '单条查询：支持 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/books?id=<id>' },
      { t: ' 与 URL 尾段 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/books/<id>' },
      { t: ' 两种写法，命中返回单个对象，未命中返回 ' },
      { c: '404 NOT_FOUND' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：按 2.1 通则（' },
      { c: 'cursor' },
      { t: ' 为主、' },
      { c: 'offset' },
      { t: ' 兼容、' },
      { c: 'with_total=1' },
      { t: ' 追加 ' },
      { c: 'total' },
      { t: '）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '筛选（等值匹配，可多条件并存，取值为空视为未给该条件）：' },
      { c: 'publisher_id' },
      { t: '、' },
      { c: 'author_person_id' },
      { t: '、' },
      { c: 'first_publish_year' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '排序 ' },
      { c: 'sort' },
      { t: ' 可用字段：' },
      { c: '_id' },
      { t: '、' },
      { c: 'name' },
      { t: '、' },
      { c: 'first_publish_year' },
      { t: '、' },
      { c: 'created_at' },
      { t: '（缺省 ' },
      { c: '_id' },
      { t: ' 升序，字段名前加 ' },
      { c: '-' },
      { t: ' 表示降序）。' },
    ],
  },
  { type: 'p', parts: [{ t: 'data 键：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.items[]' }], [{ t: '本页书籍条目列表，每项 11 个字段，见下表。' }]],
      [[{ c: 'data.limit' }], [{ t: '本次生效的每页条数（缺省 50，上限 200）。' }]],
      [[{ c: 'data.next_cursor' }], [{ t: '下一页游标，不透明字符串；空串表示没有下一页。' }]],
      [[{ c: 'data.has_more' }], [{ t: '是否还有下一页，布尔。' }]],
      [
        [{ c: 'data.total' }],
        [{ t: '当前收录总条数（动态值），仅当请求带 with_total=1 时返回，以响应为准。' }],
      ],
    ],
  },
  { type: 'p', parts: [{ t: 'items[] 每项字段（封闭 11 键）：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'id' }], [{ t: '书籍条目编号。' }]],
      [[{ c: 'name' }], [{ t: '书名，字符串；可能为空。' }]],
      [[{ c: 'isbn' }], [{ t: 'ISBN，字符串；可能为空。' }]],
      [[{ c: 'cip' }], [{ t: 'CIP 数据，字符串；可能为空。' }]],
      [[{ c: 'publisher' }], [{ t: '出版者名称，字符串；可能为空。' }]],
      [[{ c: 'publisher_id' }], [{ t: '出版者编号，字符串；可能为空。' }]],
      [[{ c: 'author_person_id' }], [{ t: '作者的人物编号，字符串；可能为空。' }]],
      [[{ c: 'author_name' }], [{ t: '作者姓名，字符串；可能为空。' }]],
      [[{ c: 'first_publish_year' }], [{ t: '首版年份，数值；可能为 null。' }]],
      [[{ c: 'created_at' }], [{ t: '创建时间，字符串。' }]],
      [[{ c: 'updated_at' }], [{ t: '更新时间，字符串。' }]],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/books?limit=20"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "B000000001",
        "name": "印人作品集",
        "isbn": "9787500000000",
        "cip": "",
        "publisher": "示例出版社",
        "publisher_id": "P000000001",
        "author_person_id": "PR000000001",
        "author_name": "郭照",
        "first_publish_year": 1985,
        "created_at": "2026-12-20T00:00:00.000Z",
        "updated_at": "2026-12-20T00:00:00.000Z"
      }
    ],
    "limit": 20,
    "next_cursor": "<下一页游标，空串表示没有下一页>",
    "has_more": true,
    "total": <当前收录条数>
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列 1 项；' },
      { c: 'total' },
      { t: ' 为文字占位，实际以响应为准。' },
    ],
  },
  { type: 'hr' },

  /* ---------------- 3.7 publishers ---------------- */
  { type: 'h3', t: '3.7 publishers：出版机构条目' },
  {
    type: 'p',
    parts: [
      { t: '按分页返回出版机构条目；支持按地区、机构类型筛选，也支持单条查询。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '路径与方法：' },
      { c: 'GET' },
      { t: ' ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/publishers' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '单条查询：支持 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/publishers?id=<id>' },
      { t: ' 与 URL 尾段 ' },
      { c: 'https://yinyuan2026.vercel.app/api/v1/publishers/<id>' },
      { t: ' 两种写法，命中返回单个对象，未命中返回 ' },
      { c: '404 NOT_FOUND' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '分页：按 2.1 通则（' },
      { c: 'cursor' },
      { t: ' 为主、' },
      { c: 'offset' },
      { t: ' 兼容、' },
      { c: 'with_total=1' },
      { t: ' 追加 ' },
      { c: 'total' },
      { t: '）。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '筛选（等值匹配，可多条件并存，取值为空视为未给该条件）：' },
      { c: 'region' },
      { t: '、' },
      { c: 'org_type' },
      { t: '。' },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '排序 ' },
      { c: 'sort' },
      { t: ' 可用字段：' },
      { c: '_id' },
      { t: '、' },
      { c: 'name' },
      { t: '、' },
      { c: 'founded_year' },
      { t: '（缺省 ' },
      { c: '_id' },
      { t: ' 升序，字段名前加 ' },
      { c: '-' },
      { t: ' 表示降序）。' },
    ],
  },
  { type: 'p', parts: [{ t: 'data 键：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'data.items[]' }], [{ t: '本页出版机构条目列表，每项 13 个字段，见下表。' }]],
      [[{ c: 'data.limit' }], [{ t: '本次生效的每页条数（缺省 50，上限 200）。' }]],
      [[{ c: 'data.next_cursor' }], [{ t: '下一页游标，不透明字符串；空串表示没有下一页。' }]],
      [[{ c: 'data.has_more' }], [{ t: '是否还有下一页，布尔。' }]],
      [
        [{ c: 'data.total' }],
        [{ t: '当前收录总条数（动态值），仅当请求带 with_total=1 时返回，以响应为准。' }],
      ],
    ],
  },
  { type: 'p', parts: [{ t: 'items[] 每项字段（封闭 13 键）：' }] },
  {
    type: 'table',
    head: [[{ t: '字段' }], [{ t: '说明' }]],
    rows: [
      [[{ c: 'id' }], [{ t: '出版机构条目编号。' }]],
      [[{ c: 'name' }], [{ t: '机构名称，字符串；可能为空。' }]],
      [[{ c: 'name_cht' }], [{ t: '机构名称（繁体写法），字符串；可能为空。' }]],
      [[{ c: 'isbn_prefix' }], [{ t: 'ISBN 前缀，字符串；可能为空。' }]],
      [[{ c: 'isbn_group' }], [{ t: 'ISBN 组号，字符串；可能为空。' }]],
      [[{ c: 'isbn_publisher_codes' }], [{ t: 'ISBN 出版者号，数组；无值为空数组。' }]],
      [[{ c: 'aliases' }], [{ t: '机构别名，数组；无值为空数组。' }]],
      [[{ c: 'region' }], [{ t: '地区，字符串；可能为空。' }]],
      [[{ c: 'founded_year' }], [{ t: '成立年份，数值；可能为 null。' }]],
      [[{ c: 'note' }], [{ t: '备注，字符串；可能为空。' }]],
      [[{ c: 'org_type' }], [{ t: '机构类型，字符串；可能为空。' }]],
      [[{ c: 'created_at' }], [{ t: '创建时间，字符串。' }]],
      [[{ c: 'updated_at' }], [{ t: '更新时间，字符串。' }]],
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '请求示例：' },
    ],
  },
  {
    type: 'code',
    t: 'curl -s -H "Authorization: ApiKey <key>" "https://yinyuan2026.vercel.app/api/v1/publishers?limit=20"',
  },
  { type: 'p', parts: [{ t: '响应示例（示例值，实际以响应为准）：' }] },
  {
    type: 'code',
    t: `{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "P000000001",
        "name": "示例出版社",
        "name_cht": "示例出版社",
        "isbn_prefix": "978-7",
        "isbn_group": "5000",
        "isbn_publisher_codes": ["0001"],
        "aliases": [],
        "region": "",
        "founded_year": 1950,
        "note": "",
        "org_type": "",
        "created_at": "2026-12-20T00:00:00.000Z",
        "updated_at": "2026-12-20T00:00:00.000Z"
      }
    ],
    "limit": 20,
    "next_cursor": "<下一页游标，空串表示没有下一页>",
    "has_more": true,
    "total": <当前收录条数>
  }
}`,
  },
  {
    type: 'p',
    parts: [
      { t: '为便于阅读，' },
      { c: 'items' },
      { t: ' 此处只列 1 项；' },
      { c: 'total' },
      { t: ' 为文字占位，实际以响应为准。' },
    ],
  },

  /* ---------------- 本章章末：错误码指向 2.3 ---------------- */
  { type: 'hr' },
  {
    type: 'p',
    parts: [
      { t: '本章 7 个端点的失败响应共用同一套三键信封，错误码及其含义见 2.3。' },
    ],
  },

  /* ================ 4 对接提示 ================ */
  { type: 'h2', t: '4 对接提示' },
  {
    type: 'p',
    parts: [
      {
        t: '浏览器直连与密钥安全：在浏览器或前端页面里直接使用 API key，会把密钥暴露给终端用户：浏览器开发者工具的网络面板与前端产物都能读出明文，一旦泄露即可能被盗用。',
      },
    ],
  },
  {
    type: 'p',
    parts: [
      {
        t: '官方建议：正式集成经客户自己的后端代理转发请求，API key 只保存在服务端，浏览器端只与本方的后端通信；浏览器直连只适合试用、演示、内部工具等场景。',
      },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '翻页实践：按 2.1 的口径，先用 ' },
      { c: 'limit' },
      { t: ' 请求第一页，再把回包 ' },
      { c: 'next_cursor' },
      { t: ' 原样作为 ' },
      { c: 'cursor' },
      { t: ' 传入请求下一页，直到 ' },
      { c: 'has_more' },
      { t: ' 为 ' },
      { c: 'false' },
      { t: ' 为止；不要混用 ' },
      { c: 'offset' },
      { t: ' 与 ' },
      { c: 'cursor' },
      { t: '。' },
    ],
  },
]
