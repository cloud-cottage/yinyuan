<template>
  <!--
    随机一印卡片（/docs hero 区，与「当前库内收录」卡片同容器）。
    三态口径与同页统计卡一致：
      · 加载中 ⇒ 整卡渲染、字段行不渲染（无值不造 '—'）、按钮置忙
      · ready  ⇒ 真读数（印面无徽标 + 仅渲染非空字段行）
      · failed ⇒ **整卡不渲染**（静默：不报错、不弹窗，文档照常展示）
    影像通道线上不可用 ⇒ 印面一律用仓内纯 CSS 占位组件 SealPlaceholder
    （badge=false：营销页不挂「图占位」徽标，只画印章本体），
    文字取释文（空则印名，再空则中性占位），不依赖任何真图。
    字段行：空值整行不渲染（不显示 '—'）；六字段全空的极端情形保留
    印名/类型两行并给中性占位，保证卡片始终至少一行字段。
  -->
  <section v-if="!failed" class="card sr-card" aria-labelledby="sr-title">
    <div class="sr-head">
      <h3 id="sr-title" class="sr-title">随机一印</h3>
      <button
        type="button"
        class="sr-refresh"
        aria-label="换一枚"
        :disabled="busy"
        @click="refresh"
      >换一枚</button>
    </div>

    <div class="sr-body">
      <SealPlaceholder
        v-if="seal"
        class="sr-face"
        :text="faceText"
        :style="faceStyle"
        :badge="false"
      />
      <p v-if="busy && !seal" class="sr-busy">读取中…</p>

      <dl v-if="fields.length" class="sr-fields">
        <div v-for="f in fields" :key="f.label" class="sr-field">
          <dt class="sr-label">{{ f.label }}</dt>
          <dd class="sr-value">{{ f.value }}</dd>
        </div>
      </dl>
    </div>

    <div v-if="seal" class="sr-foot">条目 ID {{ seal.id }}</div>
  </section>
</template>

<script setup>
/**
 * 随机一印卡片。
 *
 * 取数全部走适配层 `listSeals`（`@/data/api/seals.js`，自带 `with_total=1` 与
 * snake → camel 归一），**不新写 fetch**：
 *   ① total 未知 ⇒ 先探一条 `limit=1, offset=0` 拿 total（回包同时给首条，可直接采用）
 *   ② 有 total ⇒ 随机 offset ∈ [0, total-1]、pageSize=1 取一枚；
 *      total>1 且撞上一枚的 offset ⇒ 重抽一次，再撞则 +1 取模兜底（保证不同）
 *   ③ total 为 0 / 缺 ⇒ 降级：固定取首条（offset=0），回包有条目就展示
 *   ④ 回包无条目 / 任一请求失败 ⇒ failed ⇒ 整卡不渲染（静默，与统计卡同口径）
 * 刷新期间 `busy` 置忙：按钮禁用 + 早退拦截，不并发多请求。
 */
import { computed, onMounted, ref } from 'vue'
import SealPlaceholder from '@/components/SealPlaceholder.vue'
import { listSeals } from '@/data/api/seals.js'

/** 当前展示的印（null ⇒ 尚未取到，加载占位）。 */
const seal = ref(null)
/** 已探知的库内总数（0 ⇒ 未知，下一次请求先探）。 */
const total = ref(0)
/** 上一枚的随机 offset（撞重判定用；-1 ⇒ 尚无）。 */
const lastOffset = ref(-1)
/** 请求进行中（首刷与刷新都算；置忙 ⇒ 按钮禁用、不并发）。 */
const busy = ref(false)
/** 失败 ⇒ 整卡不渲染。 */
const failed = ref(false)

/** 取字符串真值：非空字符串原样返回（trim 后非空），否则 ''（空 ⇒ 整行不渲染）。 */
function text(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : ''
}

/** 印面文字：释文优先，空则印名，再空则中性占位 '印'（占位组件不崩、不显示 '—'）。 */
const faceText = computed(() => {
  const s = seal.value
  if (!s) return '印'
  return text(s.transcription) || text(s.sealName) || '印'
})

/** 印面样式：库内 `sealStyle` 含「朱」⇒ 朱文，其余（含缺省）⇒ 白文。 */
const faceStyle = computed(() => {
  const s = seal.value
  return s && typeof s.sealStyle === 'string' && s.sealStyle.includes('朱')
    ? 'ZHU_WEN'
    : 'BAI_WEN'
})

/**
 * 字段行（顺序固定）。值为空 ⇒ 整行不渲染（营销页不挂一排 '—'）；
 * 六字段全空的极端情形 ⇒ 保留印名/类型两行并给中性占位，保证至少一行字段。
 */
const fields = computed(() => {
  const s = seal.value
  if (!s) return []
  const rows = [
    { label: '印名', value: text(s.sealName) },
    { label: '释文', value: text(s.transcription) },
    { label: '朝代', value: text(s.dynasty) },
    { label: '作者', value: text(s.author) },
    { label: '类型', value: text(s.sealType) },
    { label: '编号', value: text(s.sealCode) },
  ].filter((r) => r.value !== '')
  if (rows.length > 0) return rows
  return [
    { label: '印名', value: '未命名' },
    { label: '类型', value: '未标注' },
  ]
})

/** 随机 offset ∈ [0, total-1]；total 未知/为 0 ⇒ 降级 0（首条）。 */
function randomOffset() {
  const n = total.value
  if (!Number.isFinite(n) || n <= 0) return 0
  let offset = Math.floor(Math.random() * n)
  if (n > 1 && offset === lastOffset.value) {
    // 撞上一枚 ⇒ 重抽一次；仍撞 ⇒ 顺位 +1 取模兜底（总数 >1 时必不同）。
    offset = Math.floor(Math.random() * n)
    if (offset === lastOffset.value) offset = (offset + 1) % n
  }
  return offset
}

/**
 * 取一枚（首刷 / 刷新同一入口）。busy 早退 ⇒ 刷新连点不并发。
 * 任一步失败 ⇒ failed ⇒ 整卡不渲染（静默）。
 */
async function refresh() {
  if (busy.value) return
  busy.value = true
  try {
    let offset = 0
    if (total.value > 0) {
      offset = randomOffset()
    } else {
      // total 未知 ⇒ 先探一条（回包带 total，也带首条可兜底采用）。
      const probe = await listSeals({}, { limit: 1, offset: 0 })
      if (probe.total > 0) {
        total.value = probe.total
        offset = randomOffset()
      } else {
        // 降级：无 total ⇒ 采用探针首条。
        const first = probe.items && probe.items[0]
        if (!first) throw new Error('empty seals page')
        lastOffset.value = 0
        seal.value = first
        return
      }
    }

    const res = await listSeals({}, { limit: 1, offset })
    if (res.total > 0) total.value = res.total
    const item = res.items && res.items[0]
    if (item) {
      lastOffset.value = offset
      seal.value = item
      return
    }
    if (offset !== 0) {
      // 数据收缩的竞态兜底：随机位空 ⇒ 回退首条一次。
      const fallback = await listSeals({}, { limit: 1, offset: 0 })
      if (fallback.total > 0) total.value = fallback.total
      const first = fallback.items && fallback.items[0]
      if (first) {
        lastOffset.value = 0
        seal.value = first
        return
      }
    }
    throw new Error('empty seals page')
  } catch {
    // 静默失败：不报错、不弹窗、不回落假数据 —— 卡片整张不渲染。
    seal.value = null
    failed.value = true
  } finally {
    busy.value = false
  }
}

onMounted(refresh)
</script>

<style scoped>
/* ── 随机一印卡片 ─────────────────────────────────────────────────
 * 只引用 tokens.css 变量与全局 `.card`（标题色 / 字号由全局 `.card h3` 持有）；
 * 本块不写任何颜色 / 字号字面量。窄屏 `.sr-body` flex-wrap 自动堆叠。
 */
.sr-card {
  margin: 0 0 var(--sp-9);
  padding: var(--sp-6) var(--sp-8);
}

.sr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
}

.sr-title {
  margin: 0 0 var(--sp-4);
}

.sr-refresh {
  font-family: inherit;
  font-size: var(--fs-13);
  line-height: var(--lh-ui);
  padding: var(--sp-2) var(--sp-5);
  background: var(--panel-alt);
  border: var(--border);
  border-radius: var(--radius-sm);
  color: var(--ink-2);
  cursor: pointer;
  letter-spacing: var(--ls-2);
}

.sr-refresh:hover:not(:disabled) {
  border-color: var(--brand);
  color: var(--brand);
}

.sr-refresh:disabled {
  opacity: .55;
  cursor: not-allowed;
}

.sr-body {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--sp-6) var(--sp-8);
}

.sr-face {
  flex: 0 0 auto;
}

.sr-busy {
  flex: 1 1 auto;
  font-size: var(--fs-14);
  line-height: var(--lh-ui);
  color: var(--muted);
}

.sr-fields {
  flex: 1 1 240px;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: var(--sp-3) var(--sp-6);
}

.sr-field {
  min-width: 0;
}

.sr-label {
  font-size: var(--fs-12);
  line-height: var(--lh-ui);
  color: var(--faint);
}

.sr-value {
  margin: 0;
  font-size: var(--fs-14);
  line-height: var(--lh-ui);
  color: var(--ink);
  word-break: break-all;
}

/* 与统计卡 `.ad-stats-foot` 同语言的脚注行（条目 ID 恒非空，可作换一枚的对账锚点）。 */
.sr-foot {
  margin-top: var(--sp-5);
  padding-top: var(--sp-3);
  border-top: var(--border);
  font-family: var(--font-mono);
  font-size: var(--fs-12);
  color: var(--faint);
  text-align: right;
}
</style>
