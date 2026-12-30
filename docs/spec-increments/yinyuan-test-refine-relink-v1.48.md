# yinyuan 增量件：`/test` 内测页数据链路改判就地修订（v1.48 内二次裁定，2026-12-30）

> **性质 ＝ v1.48 内就地修订（不另升版号、不新增 AC、不改 AC 计数）**：依据 Kevin 2026-12-30 二次裁定（就地改判 v1.48 `/test` 批次数据链路），对 `docs/yinyuan-web.spec.md` **v1.48 正文**做就地改述与撤下。**沿 v1.29「就地补齐、不另升版号」先例**；历史行（表头题注／「最近修订」块／§0.5／§0.7／§12 组导航历史计数行／页脚 v1.48 及更早横幅）**只追加 ★ 就地修订注、旧文一字未删（净删除既有行 ＝ 0）**。

## 〇、来源与口径

- **裁定 ＝ Kevin 2026-12-30 二次裁定（逐字要点转述）**：
  - 数据链路必须是 **feicui → 影子库 `feicui_images` → 上行 `xiai_images` → yinyuan 读 xiai**；
  - refine 三档 **30 张 TIFF 成品**入 `feicui_images`（`source` ＝ `refine-v1:<base>:<tier>`）再上行 `xiai_images`；
  - yinyuan 侧 `/api/test-data` 新增 **`op=refine`** 读 `xiai_images`；refine 三档图走既有 **`/api/seal-image?asset=<xiai_images._id>&w=`**，对比栏由**前端用三张图拼**；
  - **读数（度量）不入库、页面读数表删除**；
  - **`/api/test-image` 与 `yinyuan-test/` 对象前缀与 `src/config/test-refine.js` 静态读数整段撤下**。
- **修订人 ＝ Jing**；**本轮只改 `docs/`，不写任何产品代码、不改部署、不跑质检、不做 git 操作**。

## 一、撤下清单（v1.48 原登记整段失效、留档不删）

| # | 撤下项 | v1.48 原登记位置 | 留档方式 |
| --- | --- | --- | --- |
| 1 | `GET /api/test-image` 端点契约（`sample` 规则 ／ 对象键 ／ 200 webp 边缘长缓存 ／ 404 JSON ／ 非 GET 405） | §7.19-5 原第 1 ～ 5 条 ／ AC-179 | §7.19-5 ★ 撤下备查 ＋ §12 AC-179 行内原五项判据原文保留 |
| 2 | `yinyuan-test/` 对象前缀与 `yinyuan-test/refine/strip_<sample>.webp` 对象键 | §7.19-5 原第 3 条 | 同上；判负面 ＝ 仓内无该前缀引用 |
| 3 | `src/config/test-refine.js` 静态读数配置（转自 feicui `ops/refine-tone3-20261230/metrics_tone3.json`） | §7.19-6 原第 1 条 | 判负面 ＝ 仓内不存在该文件 |
| 4 | 页面读数表（`ink_rgb_median`／`V_core_p50`／`S_core_p50`／`stroke_w_p50`／`white_pct` × `pre`／`t35`／`t55`／`t75`／`v3` 五列矩阵） | §7.19-6 原第 3 条 | 判负面 ＝ 页面无任何读数表／读数列 |

## 二、改述后现行口径

1. **数据链路（冻结）** ＝ feicui → 影子库 `feicui_images` → 上行 `xiai_images` → yinyuan 读 xiai；refine 三档 **30 张 TIFF 成品**（`source` ＝ `refine-v1:<base>:<tier>`）入 `feicui_images` 再上行 `xiai_images`；yinyuan 只读 xiai 侧，不直连 feicui、不读影子库。
2. **`GET /api/test-data`**：`op` 封闭枚举 ＝ `list` ／ `detail` ／ `random` ／ `refine`；**`op=refine` 读面** ＝ 集合 **`xiai_images`**、筛选 **`source` 词形 `refine-v1:<base>:<tier>`**（前缀 `refine-v1:` ＋ `<base>` ＋ `<tier>` 三段冒号结构，具体取值以实现为准、不据以判负）；回包只出元数据（含 `xiai_images._id`），**不出图、不出读数**；信封 ／ `no-store` ／ 方法门口径不变。
3. **refine 三档图** ＝ 既有 **`GET /api/seal-image?asset=<xiai_images._id>&w=`**（§7.18-4 契约不变、不新增图端点、无对象存储前缀）；**对比栏由前端用三张图（三档 `TONE_MIX` 0.35 ／ 0.55 ／ 0.75）拼**。
4. **页面侧** ＝ refine 区块**只剩三档图**（无 `pre` 原图栏、无 `v3` 栏、**无读数表**）；**读数（度量）不入库**；失败态可见硬约束不变。
5. **函数折法** ＝ `vercel.json` **一条 rewrite**（`/api/test-data` → `/api/site-stats` 带 `__op`，置于 `/api/(.*)` 兜底前）；`/api/test-image` rewrite 随端点撤下；顶层函数计数仍 12（双口径登记不变）。

## 三、AC 变更登记（编号与条数不变、AC 计数仍 181）

| AC | 处理 | 说明 |
| --- | --- | --- |
| AC-176 ／ AC-177 | 一字未改 | — |
| AC-178 | 就地改述 | `op` 三值 → 四值（＋`refine`）；补 `op=refine` 读面（`xiai_images` ／ `source` ／ 元数据回包）；图口径补 `?asset=` |
| AC-179 | **就地改述；原判据作废留档** | **作废方式 ＝ 不删编号、原五项判据原文保留于 §12 行内、就地标注被取代（留档失效、不得据以判负）**；新判据 ＝ 三档图走 `/api/seal-image?asset=` ＋ 撤下面核对（无 `test-image` 端点／rewrite、无 `yinyuan-test/` 前缀、无 `src/config/test-refine.js`） |
| AC-180 | 就地改述 | ① 只剩三档图（前端三图拼栏、30 张 ＝ 三档合计）；② 无读数表（原五列读数判据被取代、留档失效）；③ 失败态可见一字未改继续有效 |
| AC-181 | 就地改述② | 折法「两条 rewrite」→「一条 rewrite」（`/api/test-image` rewrite 撤下）；①③ 一字未改 |

- **AC 计数 181 不变**（AC-01 ～ AC-181 连续、无重号、无跳号；V 组仍 80 条）；**无新增 AC、无删除编号**。
- **扫描面口径不变**：AC-88／AC-89 扫描面仍 14 条对外路由、`/test` 不计入；命名路由仍 15、§2.2 表仍 14 行。

## 四、落位清单（主文件 `docs/yinyuan-web.spec.md` 就地修订点）

1. 表头 v1.48 题注后新增「★ v1.48 就地修订注」；「版本」行、「最近修订」v1.48 行、§0.5 v1.48 行、§0.7 v1.48 状态行、§12 v1.48 续行（复测口径）各**行内追加 ★ 注（旧文未删）**。
2. §2.4-5 归属条改述（`/api/test-data` 含 `op=refine`；test-image 项撤下留注）。
3. §7.19 标题改述 ＋ 新增大块「★ v1.48 就地修订注」（撤下四项 ＋ 落位清单 ＋ AC-179 作废方式）。
4. §7.19-1 数据来源条改述（含数据链路冻结句）；§7.19-2 第 5 条列名枚举就地修订（五读数字段等随读数表撤下）。
5. §7.19-4：`op` 四值 ＋ 新增第 7 条「`op=refine` 读面口径」（原第 7 条改第 8 条并改「六项」）。
6. §7.19-5 整节改述为「refine 图取数（走既有 `/api/seal-image`）与函数折法」＋ ★ 撤下备查；第 7 条（函数计数双口径）原文未动。
7. §7.19-6 整节改述（数据链路 ／ 取数口 ／ 只剩三档图 ／ 读数不入库 ／ 失败态可见 ／ 列名豁免 ／ 判负线六项）。
8. §7.19-7 对照表 AC-178 ～ AC-181 摘要改述 ＋ 表下取代注；复跑口径行改述；§7.19-8 新增本就地修订写入范围行。
9. §12：AC-178 ／ AC-179 ／ AC-180 ／ AC-181 就地改述（AC-179 原五项判据原文保留加取代注）。
10. 页脚新增「★ v1.48 就地修订补记」横幅（置于文末，上方横幅全部保留）。

## 五、自检读数（核验时点 ＝ 2026-12-30；核验人 ＝ Jing；对象 ＝ 改后主文件）

| 项 | 读数 |
| --- | --- |
| `docs/yinyuan-web.spec.md` md5 | `c99908860b7440cccb9df6fd4bd5f9b8` |
| 行数 | **3,021 行** |
| 字节 | **1,295,012 B** |
| AC 计数 | **181 条**（`- [ ] AC-` 条目行 181、去重 181、区间 AC-01 ～ AC-181、缺号 无、AC-176 ～ AC-181 各恰 1 行） |
| V 组 | 80 条（组导航行现行值不变） |
| 函数计数判据 | 仍 12（§7.19-5 第 7 条原文未动；AC-181 ③ 双口径登记保留） |
| 新口径关键词命中 | `refine-v1:<base>:<tier>` 21 ／ `op=refine` 19 ／ `/api/seal-image?asset=<xiai_images._id>&w=` 15 ／「30 张 TIFF 成品」7 ／「读数（度量）不入库」5 ／「只剩三档图」6 |
| 残留面 | `test-image` ／ `yinyuan-test` ／ `test-refine` 现存命中**全部位于**历史行（含 ★ 取代注）、★ 撤下备查、判负面条款（「出现即判负」）与取代登记——**现行生效契约中 0 处引用** |
| 净删除既有行 | **0**（历史行与 v1.48 原登记行逐字保留，仅追加 ★ 注；AC-179 原判据原文保留于行内） |

## 六、边界

- **只改 `docs/`**：主文件 ＋ 本增量件；**未触碰** `src/**`、`api/**`、`vercel.json`、`tests/**`、`package.json`、`mockups/**`、`docs/xiai.spec.md`、`feicui/**`、`docs/versions/**`（快照件零改写）、既有增量件（`yinyuan-test-page-v1.48.md` 等历史件零改写）。
- **未做 git 操作**（提交归主代理）；未跑质检、未起服务、未占端口。
- **性质声明**：本件只写规范／口径／判据；入库与上行链路（`feicui_images` → `xiai_images`）归 feicui 侧与上行工具，本册只登记读面。
