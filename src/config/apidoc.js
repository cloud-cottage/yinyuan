/**
 * API 文档内容 —— 单一真源（汇总导出）。
 *
 * 页面（`src/pages/marketing/ApiDocsPage.vue`）只从这里取数据，不另存文本副本。
 * 本文件不含数据适配逻辑，故**不放在 `src/data/`**（那里是数据适配层）。
 *
 * 定稿结构（D2a 切片，只写线上真实存在的能力）：
 *   1) 接口清单总表（7 个已上线端点）        —— 见本文件 clauseBlocks
 *   2) 1 概述（1.1～1.5）                    —— 见本文件 overviewBlocks
 *   3) 2 通用约定（2.1～2.3）                —— 见 ./apidoc-endpoints.js（导出 endpointBlocks）
 *   4) 3 接口明细（7 个端点章）与 4 对接提示  —— 见 ./apidoc-live.js（导出 liveBlocks）
 *
 * 内容纪律：
 *   - 只写已上线的 7 个只读端点及其真实行为；未落地的端点、图片访问规则、额度与账单说明一律不写。
 *   - 错误面只写现行统一信封（ok / reason / message），不写早期结构。
 *   - 块类型：h1 h2 h3 p strong? code quote ul ol table hr
 *   - parts 片段类型：{ t } 纯文本 · { c } 行内代码
 */
import { endpointBlocks } from './apidoc-endpoints.js'
import { liveBlocks } from './apidoc-live.js'

/** 7 个已上线端点（全部 GET）—— 接口清单总表的唯一数据源。 */
const LIVE_ENDPOINTS = [
  { n: '1', path: '/api/v1/dynasties', desc: '朝代值域与各朝代收录条数' },
  { n: '2', path: '/api/v1/authors', desc: '印人 / 作者名录' },
  { n: '3', path: '/api/v1/inscriptions', desc: '玺印条目' },
  { n: '4', path: '/api/v1/seals', desc: '印章条目（含影像资产）' },
  { n: '5', path: '/api/v1/faces', desc: '印面条目' },
  { n: '6', path: '/api/v1/books', desc: '书目' },
  { n: '7', path: '/api/v1/publishers', desc: '出版机构' },
]

/** 限流规则列（7 行统一）。 */
const RATE_RULE = '每日最多 1000 次（按 API key 计，Asia/Shanghai 自然日 00:00 重置）'

/** 接口清单总表（h2 + 7 行表）。 */
const clauseBlocks = [
  { type: 'h2', t: '接口清单' },
  {
    type: 'p',
    parts: [{ t: '当前已上线的只读端点共 7 个，全部为 GET 方法，逐一列示如下。' }],
  },
  {
    type: 'table',
    head: [[{ t: '接口' }], [{ t: 'Method' }], [{ t: '路径' }], [{ t: '简述' }], [{ t: '限流规则' }]],
    rows: LIVE_ENDPOINTS.map((e) => [
      [{ t: e.n }],
      [{ t: 'GET' }],
      [{ c: e.path }],
      [{ t: e.desc }],
      [{ t: RATE_RULE }],
    ]),
  },
]

/** 1 概述（1.1 简介 ～ 1.5 浏览器直连与密钥安全）。 */
const overviewBlocks = [
  { type: 'h1', t: 'Yinyuan v1 API 文档（机构客户版）' },

  { type: 'h2', t: '1 概述' },

  { type: 'h3', t: '1.1 简介' },
  {
    type: 'p',
    parts: [
      {
        t: 'Yinyuan API 是面向机构客户的玺印图像资源只读查询服务：客户携带 api-key 调用 RESTful 接口，按朝代、作者、印文、印章、印面、书目、出版机构等维度读取数据。当前共提供 7 个只读端点，全部为 GET 方法，清单见上文「接口清单」。',
      },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '响应序列化字段统一为 ' },
      { c: 'snake_case' },
      { t: '。成功响应顶层恰两键：' },
      { c: 'ok' },
      { t: ' 与 ' },
      { c: 'data' },
      { t: '；失败响应顶层恰三键：' },
      { c: 'ok' },
      { t: '、' },
      { c: 'reason' },
      { t: '、' },
      { c: 'message' },
      { t: '。' },
    ],
  },

  { type: 'h3', t: '1.2 版本信息' },
  { type: 'p', parts: [{ t: '当前版本：' }, { c: 'v1' }] },
  { type: 'p', parts: [{ t: '基础地址：' }, { c: 'https://yinyuan2026.vercel.app/api/v1' }] },
  { type: 'p', parts: [{ t: '本版本覆盖上述 7 个端点（见上文「接口清单」）。' }] },

  { type: 'h3', t: '1.3 鉴权方式' },
  { type: 'p', parts: [{ t: '所有接口必须在 HTTP 请求头携带 API key，支持以下两种写法：' }] },
  { type: 'code', t: 'Authorization: ApiKey YOUR_API_KEY' },
  { type: 'code', t: 'X-API-Key: YOUR_API_KEY' },
  {
    type: 'p',
    parts: [{ t: '两个头同时出现时，以 ' }, { c: 'Authorization' }, { t: ' 为准。' }],
  },

  { type: 'h3', t: '1.4 限流说明' },
  {
    type: 'p',
    parts: [
      {
        t: '所有端点每日最多调用 1000 次，按 API key 计，以 Asia/Shanghai 自然日为周期，每日 00:00 重置。',
      },
    ],
  },
  {
    type: 'p',
    parts: [
      { t: '超出限流后继续调用返回 HTTP ' },
      { c: '429' },
      { t: '，错误 ' },
      { c: 'reason' },
      { t: ' 为 ' },
      { c: 'RATE_LIMITED' },
      { t: '；建议采用指数退避重试，避免高频循环请求。' },
    ],
  },

  { type: 'h3', t: '1.5 浏览器直连与密钥安全' },
  {
    type: 'p',
    parts: [
      {
        t: '本接口已开放浏览器直连（跨域）：预检请求与实际请求均返回 Access-Control-Allow-Origin: *，浏览器端可直接发起 GET 请求并读取响应（含错误响应）。该响应头只用于让浏览器放行读取响应，不构成任何访问控制或身份校验，任何人都可以携带自己持有的 api-key 发起调用。',
      },
    ],
  },
  {
    type: 'ul',
    items: [
      {
        parts: [
          {
            t: '在浏览器或前端页面中直接使用 api-key，会把密钥暴露给终端用户：浏览器开发者工具的网络面板、浏览器存储以及前端构建产物（JS 包）都能直接读出 Authorization 或 X-API-Key 明文，一旦泄露即可能被盗刷。',
          },
        ],
      },
      {
        parts: [
          {
            t: '官方建议：正式集成经客户自己的后端代理转发请求，api-key 只保存在服务端，浏览器端只与本方的后端通信；浏览器直连只适合试用、演示、内部工具等场景。',
          },
        ],
      },
    ],
  },
]

/** 页面渲染顺序：接口清单总表 → 1 概述 → 2 通用约定 → 3 接口明细 + 4 对接提示。 */
export const apidocBlocks = [...clauseBlocks, ...overviewBlocks, ...endpointBlocks, ...liveBlocks]
