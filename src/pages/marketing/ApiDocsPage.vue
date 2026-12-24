<template>
  <div class="container ad">
    <!--
      库内规模卡片（Kevin 2026-12-24 裁定）：公开只读 `GET /api/site-stats`，约一周更新一次
      （服务端 7 天边缘周更）。状态三态：
        · loading ⇒ 整卡渲染、数字位全部 '—' 占位
        · ready   ⇒ 真读数（千分位 en-US）
        · failed  ⇒ **整卡不渲染**（静默：不报错、不弹窗、不回落假数，文档照常展示）
      按本单「只改三个文件」的边界，此处直接 import 取数模组；经 `@/data` 再导出的
      §8.3-3 口径待后续单补（本单不改 `src/data/index.js`）。
    -->
    <div v-if="statsState !== 'failed'" class="card ad-stats">
      <h3 class="ad-stats-title">当前库内收录</h3>

      <div class="ad-stats-row">
        <span class="ad-stat"><b class="ad-stat-n">{{ statsNumber('seals') }}</b>玺印</span>
        <span class="ad-stat"><b class="ad-stat-n">{{ statsNumber('faces') }}</b>印面</span>
        <span class="ad-stat"><b class="ad-stat-n">{{ statsNumber('persons') }}</b>印人</span>
        <span class="ad-stat"><b class="ad-stat-n">{{ statsNumber('books') }}</b>书目</span>
        <span class="ad-stat"><b class="ad-stat-n">{{ statsNumber('publishers') }}</b>出版机构</span>
        <span class="ad-stat"><b class="ad-stat-n">{{ statsNumber('images') }}</b>影像</span>
      </div>

      <div class="ad-stats-row ad-stats-typed">
        <span v-for="s in typedShares" :key="s.label">{{ s.label }} {{ s.n }}（{{ s.p }}）</span>
      </div>

      <div class="ad-stats-foot">数据统计截至 {{ statsDate }}，每周更新</div>
    </div>

    <!--
      随机一印卡片（Kevin 2026-12-24 需求）：hero 区与统计卡同容器并排语义（块级上下自然排布，
      窄屏自动堆叠）。取数、加载 / 失败三态全部封装在组件内（失败 ⇒ 整卡静默不渲染，
      与上方统计卡同口径），本页不改 `apidocBlocks` 渲染与已有卡片逻辑。
    -->
    <SealRandomCard />

    <template v-for="(b, i) in apidocBlocks" :key="i">
      <h1 v-if="b.type === 'h1'" class="ad-h1">{{ b.t }}</h1>

      <h2 v-else-if="b.type === 'h2'" class="ad-h2">{{ b.t }}</h2>

      <h3 v-else-if="b.type === 'h3'" class="ad-h3">{{ b.t }}</h3>

      <p v-else-if="b.type === 'p'" class="ad-p" :class="{ 'ad-p-strong': b.strong }">
        <Parts :v="b.parts" />
      </p>

      <div v-else-if="b.type === 'code'" class="ad-pre-wrap">
        <pre class="ad-pre"><code>{{ b.t }}</code></pre>
      </div>

      <blockquote v-else-if="b.type === 'quote'" class="ad-quote">
        <template v-for="(l, j) in b.lines" :key="j">
          <div v-if="l.kind === 'blank'" class="ad-qgap"></div>
          <div v-else-if="l.kind === 'li'" class="ad-qli"><Parts :v="l.parts" /></div>
          <div v-else class="ad-qtext"><Parts :v="l.parts" /></div>
        </template>
      </blockquote>

      <div v-else-if="b.type === 'table'" class="table-wrap ad-tbl">
        <table class="tbl">
          <thead>
            <tr>
              <th v-for="(h, j) in b.head" :key="j"><Parts :v="h" /></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, j) in b.rows" :key="j">
              <td v-for="(c, k) in r" :key="k"><Parts :v="c" /></td>
            </tr>
          </tbody>
        </table>
      </div>

      <component :is="b.type" v-else-if="b.type === 'ul' || b.type === 'ol'" class="ad-list">
        <li v-for="(it, j) in b.items" :key="j" class="ad-li">
          <Parts :v="it.parts" />
          <component :is="b.type" v-if="it.sub" class="ad-sub">
            <li v-for="(sl, k) in it.sub" :key="k" class="ad-li"><Parts :v="sl" /></li>
          </component>
          <div v-if="it.tail" class="ad-tail"><Parts :v="it.tail" /></div>
        </li>
      </component>

      <hr v-else-if="b.type === 'hr'" class="ad-hr" />
    </template>
  </div>
</template>

<script setup>
/**
 * API 文档页（营销入口 `/docs`）。
 *
 * 内容**只**来自 `@/config/apidoc.js`（结构化块数组），本页不含任何文档文本副本，
 * 也不解析 markdown：块类型（h1/h2/h3/p/code/quote/ul/ol/table/hr）与行内片段类型
 * （纯文本 / 行内代码 / 加粗）都是数据里已有的字段，模板按字段展开即可。
 * 表格渲染为真实 `table`，代码块渲染为 `pre > code`。
 */
import { computed, h, onMounted, ref } from 'vue'
import { apidocBlocks } from '@/config/apidoc.js'
import { getSiteStats } from '@/data/api/siteStats.js'
import SealRandomCard from '@/components/SealRandomCard.vue'

/** 行内片段 → 节点：{ t } 纯文本 · { c } 行内代码 · { b } 加粗。 */
const Parts = (props) =>
  (props.v || []).map((s, i) =>
    s.c
      ? h('code', { class: 'ad-code', key: i }, s.c)
      : s.b
        ? h('b', { class: 'ad-b', key: i }, s.b)
        : h('span', { key: i }, s.t ?? ''),
  )
Parts.props = ['v']

/* ── 库内规模卡片（`GET /api/site-stats`，公开只读） ─────────────────── */

/** loading（占位）→ ready（真读数）；取不到 ⇒ failed ⇒ 整卡不渲染（静默）。 */
const stats = ref(null)
const statsState = ref('loading')

/** 千分位（en-US 逗号）；缺值 ⇒ '—' 占位（**不补 0**，0 会冒充「库里真有 0 条」）。 */
function fmt(value) {
  return typeof value === 'number' ? value.toLocaleString('en-US') : '—'
}

/** 六个规模数（`data.fields`）。 */
function statsNumber(key) {
  const fields = stats.value ? stats.value.fields : null
  return fmt(fields ? fields[key] : null)
}

/**
 * 四条「充实度」合并口径之一（玺印 + 印面 合计）：返回 `{ n, p }`。
 *  n ＝ 两条 typed 相加（千分位），p ＝ n / (seals + faces) 四舍五入整数百分比。
 *  任一加数不是数（缺键 / null / loading）⇒ n 与 p 都给 '—' 占位，不报错。
 *  全部读数取自接口回包 `data.typed` 与 `data.fields`，本函数不写死任何数字。
 */
function typedShare(sealKey, faceKey) {
  const data = stats.value
  const typed = data ? data.typed : null
  const fields = data ? data.fields : null
  const a = typed ? typed[sealKey] : null
  const b = typed ? typed[faceKey] : null
  const total =
    fields && typeof fields.seals === 'number' && typeof fields.faces === 'number'
      ? fields.seals + fields.faces
      : null
  if (typeof a !== 'number' || typeof b !== 'number' || !total) return { n: '—', p: '—' }
  const n = a + b
  return { n: fmt(n), p: `${Math.round((n / total) * 100)}%` }
}

/** 卡片第二行四条合并口径（释文 / 印名 / 作者 / 朝代），顺序固定。 */
const typedShares = computed(() => [
  { label: '释文', ...typedShare('seals_with_transcription', 'faces_with_transcription') },
  { label: '印名', ...typedShare('seals_with_seal_name', 'faces_with_seal_name') },
  { label: '作者', ...typedShare('seals_with_author', 'faces_with_author') },
  { label: '朝代', ...typedShare('seals_with_dynasty', 'faces_with_dynasty') }
])

/** 统计时点日期段（`generated_at` 的 YYYY-MM-DD，UTC 段原样截取；缺 ⇒ '—'）。 */
const statsDate = computed(() => {
  const iso = stats.value ? stats.value.generated_at : null
  return typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : '—'
})

onMounted(async () => {
  try {
    stats.value = await getSiteStats()
    statsState.value = 'ready'
  } catch {
    // 静默失败：不报错、不弹窗、不回落假数据 —— 卡片整张不渲染，文档照常展示。
    stats.value = null
    statsState.value = 'failed'
  }
})
</script>

<style scoped>
.ad {
  padding-top: var(--sp-17);
  padding-bottom: var(--sp-19);
  font-size: var(--fs-body);
  color: var(--ink-2);
}

.ad-h1 {
  font-size: var(--fs-30);
  letter-spacing: var(--ls-3);
  color: var(--ink);
  margin: 0 0 var(--sp-3);
}

.ad-h2 {
  font-size: var(--fs-25);
  letter-spacing: var(--ls-2);
  color: var(--ink);
  margin: var(--sp-15) 0 var(--sp-6);
  padding-bottom: var(--sp-2);
  border-bottom: var(--border);
}

.ad-h3 {
  font-size: var(--fs-18);
  letter-spacing: var(--ls-2);
  color: var(--ink);
  margin: var(--sp-13) 0 var(--sp-4);
}

.ad-p {
  margin: 0 0 var(--sp-5);
  line-height: var(--lh-body);
}

.ad-p-strong {
  font-weight: bold;
  color: var(--ink);
  margin-bottom: var(--sp-3);
}

.ad-code {
  font-family: var(--font-mono);
  font-size: var(--fs-13);
  color: var(--ink);
  background: var(--panel-alt);
  border: var(--border);
  border-radius: var(--radius-sm);
  padding: 1px var(--sp-1);
  word-break: break-all;
}

.ad-pre-wrap {
  margin: 0 0 var(--sp-6);
}

.ad-pre {
  margin: 0;
  padding: var(--sp-6) var(--sp-8);
  background: var(--panel-alt);
  border: var(--border);
  border-left: var(--border-accent);
  border-radius: var(--radius);
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: var(--fs-13);
  line-height: var(--lh-ui);
  color: var(--ink);
}

.ad-quote {
  margin: 0 0 var(--sp-6);
  padding: var(--sp-5) var(--sp-8);
  background: var(--panel-alt);
  border-left: var(--border-accent);
  border-radius: var(--radius);
  color: var(--ink-4);
  font-size: var(--fs-14);
  line-height: var(--lh-body);
}

.ad-qgap {
  height: var(--sp-2);
}

.ad-qtext {
  margin: 0;
}

.ad-qli {
  position: relative;
  padding-left: var(--sp-6);
}

.ad-qli::before {
  content: "—";
  position: absolute;
  left: 0;
  color: var(--brand);
}

.ad-tbl {
  margin: 0 0 var(--sp-6);
}

.ad-tbl table.tbl {
  min-width: 640px;
}

.ad-list {
  margin: 0 0 var(--sp-6);
  padding-left: var(--sp-11);
  line-height: var(--lh-body);
}

.ad-li {
  margin-bottom: var(--sp-2);
}

.ad-sub {
  margin: var(--sp-2) 0 0;
  padding-left: var(--sp-11);
}

.ad-tail {
  margin-top: var(--sp-2);
}

.ad-b {
  color: var(--ink);
}

.ad-hr {
  border: 0;
  border-top: var(--border);
  margin: var(--sp-15) 0;
}

/* ── 库内规模卡片（`GET /api/site-stats`）────────────────────────────
 * 只引用 tokens.css 变量与全局 `.card`（`--card / --border / --radius` 由 `.card` 持有，
 * 标题色与字号由全局 `.card h3` 持有）；本块不写任何颜色 / 字号字面量。
 * 窄屏：行内 `flex-wrap: wrap` 自动换行。
 */
.ad-stats {
  margin: 0 0 var(--sp-9);
  padding: var(--sp-6) var(--sp-8);
}

.ad-stats-title {
  margin: 0 0 var(--sp-4);
}

.ad-stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3) var(--sp-8);
  font-size: var(--fs-14);
  line-height: var(--lh-ui);
  color: var(--ink-2);
}

.ad-stat-n {
  margin-right: var(--sp-1);
  font-size: var(--fs-19);
  font-weight: bold;
  color: var(--ink);
}

.ad-stats-typed {
  margin-top: var(--sp-4);
  font-size: var(--fs-13);
  color: var(--muted);
}

.ad-stats-foot {
  margin-top: var(--sp-5);
  padding-top: var(--sp-3);
  border-top: var(--border);
  font-size: var(--fs-12);
  color: var(--faint);
  text-align: right;
}
</style>
