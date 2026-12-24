# 增量件：`/docs` 定版、公开只读统计与影像端点、页头导航与首页样例卡（v1.47）

- **版本**：v1.47（2026-12-24）
- **来源**：Kevin 2026-12-24 裁定（「尽快确定一个版本上线」／「做真影像」）＋ 本轮上线事实（已在生产 `yinyuan2026.vercel.app` 验证）＋ 本单只读代码核对
- **改版前快照**：`docs/versions/yinyuan-web.spec.v1.46.md`（`cp -p`；`cmp` 与 `git show HEAD:docs/yinyuan-web.spec.md` 逐字节一致；md5 `6e698043043a41c76bbee8790fa1208a`；2,787 行 ／ 1,183,801 B）
- **主文件落点**：`docs/yinyuan-web.spec.md`（v1.46 → v1.47）
- **性质**：**上线事实入册 ＋ 口径 ＋ 判据新增 ＋ 一处 AC 就地修订**；只写规范，**不写任何产品代码、不改部署、不跑质检**
- **写入范围**：仅 `docs/yinyuan-web.spec.md` ＋ `docs/versions/yinyuan-web.spec.v1.46.md` ＋ 本增量件；**未触碰** `src/**`、`api/**`、`vercel.json`、`tests/**`、`package.json`、`mockups/**`

## 一、新增章节

| 新增 | 内容 | 判据 |
| --- | --- | --- |
| §7.18-1 | **`/docs` 定版**：「规划中 / 暂未开放」在 `src/config/apidoc.js` ／ `apidoc-endpoints.js` ／ `apidoc-live.js` 三配置内 0 命中；结构 ＝ 接口清单 7 行 → 1 概述 → 2 通用约定 → 3 接口明细 3.1–3.7 → 4 对接提示；七上线端点 `dynasties` / `authors` / `inscriptions` / `seals` / `faces` / `books` / `publishers`（`seals` 走 `api/console?op=seals`） | AC-172 |
| §7.18-2 | **`GET /api/site-stats`**：公开只读、**无鉴权、不进限流**；`data` 四键 `fields`(6) ／ `typed`(8) ／ `dynasty_values` ／ `generated_at`；200 面边缘周更 `public, s-maxage=604800, stale-while-revalidate=86400` ＋ 失败面 `no-store` ＋ 进程内零缓存（★ 派单称「模组级 5 分钟缓存」与现盘不符，以现盘为准，就地登记）；非 GET ⇒ 405 ＋ `Allow: GET`；前端适配层 `src/data/api/siteStats.js::normalizeSiteStats` 白名单须逐键同步 | AC-168 ／ AC-169 |
| §7.18-3 | **12 函数上限与分发折法**：Vercel Hobby 每部署 ≤ 12 个 Serverless Functions，**现盘 12 / 12 已满**（入口清单逐字：`api/index.js`、`api/site-stats.js`、`api/auth/index.js`、`api/console/index.js`、`api/usage/index.js`、`api/v1/authors.js`、`api/v1/books.js`、`api/v1/dynasties.js`、`api/v1/faces.js`、`api/v1/inscriptions.js`、`api/v1/publishers.js`、`api/v1/keys/index.js`；`api/_lib/**` 不占函数）；`seal-image` **不单独占函数** ＝ `api/site-stats.js` default 导出层按 `__op=seal-image` 分派 ＋ `vercel.json` 在 `/api/(.*)` 兜底前插 `{"source":"/api/seal-image","destination":"/api/site-stats?__op=seal-image"}` | AC-171 |
| §7.18-4 | **`GET /api/seal-image`**：公开只读、**无鉴权、不进限流**；`?seal=` / `?asset=` 都给以 `asset` 为准；`w` 缺省 400、非整数或 <120/>800 ⇒ 400 `INVALID_PARAM`；成功 200 `image/webp` 不回 JSON ＋ `Cache-Control: public, max-age=604800, s-maxage=2592000` ＋ `ACAO: *`；映射不到 ⇒ 404 `NOT_FOUND`；非 GET ⇒ 405 ＋ `Allow: GET`；**回包与日志不得出现临时签名 URL ／ bucket 名 ／ env 名 ／ 异常堆栈**；实现 ＝ `api/_lib/ops/sealImage.js`（seal → `xiai_faces`(is_primary+face_image_id) → `xiai_images` → 展示件对象键 → CloudBase `getTempFileURL` → `?imageMogr2/thumbnail/<w>x/format/webp` → fetch） | AC-170 |
| §7.18-5 | **两张卡片、页头导航与首页样例卡**：`/docs` 顶部并排「当前库内收录」（site-stats 6 规模数 seals 6034 / faces 15383 / persons 576 / books 1745 / publishers 48 / images 15442 ＋ 四组合并充实度 释文 13309（62%）· 印名 20438（95%）· 作者 9716（45%）· 朝代 9185（43%），分母 21417 ＝ seals＋faces，每周更新）＋「随机一印」（`src/components/SealRandomCard.vue`，真图 `/api/seal-image?seal=<id>&w=440` 优先、失败落 `SealPlaceholder` 无徽标、空字段整行不渲染、`□` 或真图 404 自动重抽每轮 ≤ 3 次）；页头「机构资料 / 申请演示 / 帮助中心」取消「即将开放」置灰与徽标 ＝ 普通可点链接 `/org` `/demo` `/help`（落地页仍 `ComingSoonPage`，该页自身「即将开放」保留）；首页样例卡 api 模式一次取上限 200 再页内按 `created_at` 降序取前 4（mock 行为不变） | AC-173 ／ AC-174 ／ AC-175 |
| §7.18-6 | **AC-163 就地修订登记（三级回落）**：原判据①原文逐字保留；新判据① ＝ 切片不可达 ⇒ 先展真图回落（`src/components/SlicePreview.vue`，`?asset=` 优先、否则 `?seal=`，`w=720`）⇒ 仍无 / 失败才落 CSS 占位（占位文案、不重试、失败码不上屏、mock 不进口保持原判）；**变更理由 ＝ Kevin 2026-12-24 裁定「做真影像」优先于原判据**；②～⑥ 一字未改、编号与条数不变 | AC-163 行内 ★ 注 |
| §7.18-7 | 判据与统计影响（AC 计数 167 → 175；V 组 66 → 74；函数计数 8 → 12） | — |
| §7.18-8 | 未变动项与边界（历史行零改写；未触碰代码与配置） | — |

## 二、AC 变更

- **`AC-163` 就地修订（不删原文、不改编号）**：行内加「★ v1.47 就地修订」小标 —— 判据①改为三级回落（真图回落 ⇒ 失败才落 CSS 占位），②～⑥ 一字未改；理由 ＝ Kevin 2026-12-24 裁定「做真影像」；全文 ＝ §7.18-6。
- **新增 §12 V 组续 AC-168 ～ AC-175（8 条）**（编号续 AC-167、无重号、无跳号；AC-01 ～ AC-167 判据实质一字未改）：
  - **AC-168** `GET /api/site-stats` 公开面与回包契约（无鉴权 200、四键恰定、405 ＋ `Allow: GET`、不进限流、缓存头分面、失败面零泄漏）
  - **AC-169** 前端适配层白名单与「当前库内收录」卡（逐键白名单、缺键不补 0、整块缺失按失败、卡渲染 6＋4 顺序）
  - **AC-170** `GET /api/seal-image` 公开面与契约（200 `image/webp`、`w` 界限 120–800、asset 优先、404／405、安全红线、失败面 `no-store`、不进限流）
  - **AC-171** 12 函数名额与分发折法（入口恰 12 逐字清单、`vercel.json` rewrite 位置、`__op` 分派双向、两 URL 行为一致、不单独占函数）
  - **AC-172** `/docs` 定版无「规划中」（两词 grep 0 命中、五段结构、七端点、占位页「即将开放」不在扫描面）
  - **AC-173** `/docs` 两卡存在与真图回落（两卡并存、`aria-label="换一枚"`、真图优先失败落占位无徽标、空字段不渲染、重抽 ≤ 3 次、busy 防并发）
  - **AC-174** 页头导航改常链（三链接 `/org` `/demo` `/help` 无置灰无徽标、落地页仍 ComingSoonPage、组件 grep 0 命中）
  - **AC-175** 首页样例卡取数（恰一次 `limit=200`、页内降序取前 4、白名单无 sort、mock 行为不变）
- **本版无取代项、无收窄项。**

## 三、同步落点（§0.4 第 6 步）

1. 表头「版本」字段行首前置 v1.47 段；表头「最近修订」块新增 v1.47 行。
2. §0.5 变更记录表新增 v1.47 行。
3. §0.7 新增 v1.47 状态行（未新增冲突表行，仍 6 行）。
4. §12 组导航新增 v1.47 续行（现行验收项 AC-01 ～ AC-175，共 175 条）。
5. 页脚追加「规范结束 — v1.47」横幅（v1.46 及更早页脚正文保留不改）。
6. §7.16-1 加「★ v1.47 就地注」（函数计数 8 → 12，原文「恰 8 个」不改）。

## 四、统计（现盘核定）

- AC 总数 **167 → 175**（+8）；V 组 **66 → 74**。
- Serverless Functions **8 → 12**（现盘 12 入口，`find api -name '*.js'` 顶层核定；Hobby 上限 12，已达满）。
- 冲突登记仍 6 行；待决项仍 20 条；挂账项仍 2 条；待裁 W 行仍 4 条；§2.2 路由表仍 14 条；端口 5164；R1–R14 一字未改；§9.3 必填 11 项。

## 五、来源与边界声明

- **上线事实 ＝ Kevin 2026-12-24 派单所载（已在生产验证，本单只引、逐条以代码为凭）**；线上读数本单未复跑。
- **涉现状者均带核验时点**；**不含任何「本轮已实现」之外的新增结论**。
- **未写任何产品代码（`src/**` ／ `api/**` ／ `vercel.json` 零写入）／ 未改部署 ／ 未跑质检 ／ 未起服务 ／ 未占端口。**
