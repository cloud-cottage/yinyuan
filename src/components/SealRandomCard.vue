<template>
  <!--
    随机一印卡片（/docs hero 区，与「当前库内收录」卡片同容器）。
    三态口径与同页统计卡一致：
      · 加载中 ⇒ 整卡渲染、字段行不渲染（无值不造 '—'）、按钮置忙
      · ready  ⇒ 真读数（印面无徽标 + 仅渲染非空字段行）
      · failed ⇒ **整卡不渲染**（静默：不报错、不弹窗，文档照常展示）
    影像通道：印面**优先真图** `GET /api/seal-image?seal=<id>&w=440`（同源相对路径，
    直出 image/webp 缩略，约 8～24KB）—— img 先显占位、onload 后覆盖显示真图；
    加载失败（onerror）⇒ **锁定现有纯 CSS 占位组件 SealPlaceholder**（原行为保留，
    badge=false：营销页不挂「图占位」徽标，只画印章本体）。
    **自动重抽（本单新增）**：抽到印名/释文含 `□` 或全空、或真图 404 ⇒ 在本轮预算内
    （最多试 3 次，超过则用最后一次结果）自动重抽一枚；串行取数 + `busy` 置忙 ⇒
    不并发多请求、不无限循环；预算用尽仍无图 ⇒ 保留占位如实展示。
    换一枚 ⇒ img 以序号 token
    重建（:key + data-token 守卫），旧图的 onload/onerror 回调不得污染新图。
    文字取释文（空则印名，再空则中性占位），作 img alt 与占位印面共用。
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
      <!--
        印面（160px 方形）：先显 SealPlaceholder（占位），真图 `/api/seal-image` onload
        后以 opacity 覆盖显示；onerror ⇒ 移除 img、锁定占位（原行为）。
        :key="faceImgToken" ⇒ 换一枚时重建 img 元素，旧图回调带旧 data-token，被守卫丢弃。
      -->
      <div v-if="seal" class="sr-face">
        <img
          v-if="faceImgState !== 'error'"
          :key="faceImgToken"
          class="sr-face-img"
          :class="{ 'is-on': faceImgState === 'ok' }"
          :src="faceImgSrc"
          :data-token="faceImgToken"
          :alt="faceText"
          draggable="false"
          @load="onFaceLoad"
          @error="onFaceError"
        />
        <SealPlaceholder
          v-if="faceImgState !== 'ok'"
          class="sr-face-ph"
          :text="faceText"
          :style="faceStyle"
          :badge="false"
        />
      </div>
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
 *   ⑤ **自动重抽（本单）**：抽到的章印名/释文含 `□` 或全空、或真图 404 ⇒ 在本轮预算内
 *      （`MAX_DRAWS = 3`，超过则用最后一次结果）自动重抽；文本层与真图层共用同一份预算，
 *      串行取数 ⇒ 不并发、不无限循环；预算用尽仍无图 ⇒ 保留纯 CSS 占位如实展示。
 * 刷新期间 `busy` 置忙：按钮禁用 + 早退拦截，不并发多请求（自动重抽同样置忙）。
 */
import { computed, onMounted, ref, watch } from 'vue'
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

/* ── 重抽预算（最多试 3 次，超过则用最后一次结果） ──────────────────────
 * 触发条件：① 抽到的章印名/释文都不可读（含 □ 或全空）；② 真图 404 / 加载失败。
 * 预算按**一轮**计（首刷与每次「换一枚」各 3 次），文本层与真图层**共用**这一份预算
 * ⇒ 永不无限循环；每次取数都串行 await ⇒ 不并发多请求。
 */
const MAX_DRAWS = 3
/** 本轮已取枚次数（0 ⇒ 尚未取；`refresh` 开始时归零）。 */
let drawAttempts = 0

/* ── 印面真图（/api/seal-image）状态机 ─────────────────────────────
 * loading ⇒ 占位在前（img 已挂载但 opacity:0）；ok ⇒ 真图覆盖显示；
 * error   ⇒ 移除 img、锁定 SealPlaceholder（本枚不再重试；**换一枚 / 自动重抽**
 *           换 id ⇒ 下面的 watch 递增 token、状态回 loading ⇒ 新 img、新请求）。
 * faceImgToken：换一枚序号 —— img 以它为 :key 重建，旧图回调的
 * currentTarget.dataset.token ≠ 当前 token ⇒ 直接丢弃（不污染新图）。
 */
const faceImgState = ref('loading')
const faceImgToken = ref(0)

/** 真图地址：同源相对路径，seal 参数取当前章 id（w=440 源 / 160px 显示面，2×~3x 清晰度）。 */
const faceImgSrc = computed(() => {
  const s = seal.value
  if (!s || s.id === undefined || s.id === null || String(s.id) === '') return ''
  return `/api/seal-image?seal=${encodeURIComponent(String(s.id))}&w=440`
})

/** 换一枚（章 id 变化）⇒ 重置状态机并递增 token（新 img 元素、新请求）。 */
watch(
  () => (seal.value ? String(seal.value.id) : ''),
  () => {
    faceImgToken.value += 1
    faceImgState.value = 'loading'
  },
)

/** 真图加载完成：token 守卫（旧图回调丢弃）⇒ 显示真图、收起占位。 */
function onFaceLoad(event) {
  const el = event && event.currentTarget
  if (!el || String(el.dataset.token) !== String(faceImgToken.value)) return
  faceImgState.value = 'ok'
}

/** 真图加载失败：token 守卫 ⇒ 锁定占位（img 由 v-if 移除，不再重试）。 */
function onFaceError(event) {
  const el = event && event.currentTarget
  if (!el || String(el.dataset.token) !== String(faceImgToken.value)) return
  faceImgState.value = 'error'
  // 真图 404 / 换不到图 ⇒ 用尽本轮预算前自动重抽一枚（串行、置忙、有上限；预算用尽 ⇒ 保留占位如实展示）。
  void redrawAfterFaceError()
}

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
 * 取一枚（单次；**不改 `seal`**，由调用方决定是否采用）。取数口径与旧版逐字一致：
 * total 未知 ⇒ 先探一条（回包带 total，也带首条可兜底采用）；随机位撞重 / 空位 ⇒ 首条兜底。
 * 任一步失败 ⇒ 抛（调用方按「首轮 ⇒ 整卡不渲染 / 重抽轮 ⇒ 保留已到手一枚」分别处理）。
 */
async function drawOne() {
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
      return first
    }
  }

  const res = await listSeals({}, { limit: 1, offset })
  if (res.total > 0) total.value = res.total
  const item = res.items && res.items[0]
  if (item) {
    lastOffset.value = offset
    return item
  }
  if (offset !== 0) {
    // 数据收缩的竞态兜底：随机位空 ⇒ 回退首条一次。
    const fallback = await listSeals({}, { limit: 1, offset: 0 })
    if (fallback.total > 0) total.value = fallback.total
    const first = fallback.items && fallback.items[0]
    if (first) {
      lastOffset.value = 0
      return first
    }
  }
  throw new Error('empty seals page')
}

/** 去掉空白与 `□`（U+25A1 空心方块，源数据里的缺字占位）后仍有字符 ⇒ 有可读内容。 */
function hasReadableText(value) {
  return typeof value === 'string' && value.replace(/[\s□]/g, '') !== ''
}

/**
 * 抽中的章可否上屏：印名 / 释文**任一含 `□`** ⇒ 弃（验收面要求印名不含 □）；
 * 两者都无实义字符（空 / 全 `□`）⇒ 弃。其余（含只有一侧有字）⇒ 采用。
 */
function isUsableSeal(item) {
  if (!item) return false
  const name = typeof item.sealName === 'string' ? item.sealName : ''
  const transcription = typeof item.transcription === 'string' ? item.transcription : ''
  if (name.includes('□') || transcription.includes('□')) return false
  return hasReadableText(name) || hasReadableText(transcription)
}

/**
 * 按本轮剩余预算连取，直到抽到可上屏的一枚：
 * - 命中 ⇒ 返回；预算用尽 ⇒ 返回**最后一次**结果（如实上屏，不再抽）；
 * - 某次取数失败但此前已有候选 ⇒ 返回既有候选（不整卡消失）；首轮即失败 ⇒ 上抛。
 * 每次取数都是串行 `await`（不并发多请求），循环上界 = `MAX_DRAWS`（不无限循环）。
 */
async function drawUntilUsable() {
  let candidate = null
  while (drawAttempts < MAX_DRAWS) {
    drawAttempts += 1
    try {
      candidate = await drawOne()
    } catch (error) {
      if (candidate) return candidate
      throw error
    }
    if (isUsableSeal(candidate)) return candidate
  }
  return candidate
}

/**
 * 真图 404 / 加载失败后的自动重抽：
 * - **不依赖也不改写状态机**：这里只换 `seal`（换 id ⇒ 既有 watch 递增 token、`faceImgState`
 *   回 `loading` ⇒ 新 img 元素、新请求），绝不把 img 留在 `opacity:0` 的 loading 态；
 * - 串行 + `busy` 置忙（按钮同时禁用）⇒ 不并发多请求；预算用尽 ⇒ 直接返回，保留占位如实展示；
 * - 重抽取数失败 ⇒ 保留当前章与占位（不整卡消失、不弹窗、不回落假数据）。
 */
async function redrawAfterFaceError() {
  if (busy.value || failed.value) return
  if (drawAttempts >= MAX_DRAWS) return
  busy.value = true
  try {
    const candidate = await drawUntilUsable()
    if (candidate && String(candidate.id) !== String((seal.value && seal.value.id) || '')) {
      seal.value = candidate
    }
  } catch {
    // 静默：保留当前章与占位（与本卡「失败不打扰文档页」的口径一致）。
  } finally {
    busy.value = false
  }
}

/**
 * 取一枚（首刷 / 刷新同一入口）。busy 早退 ⇒ 刷新连点不并发。
 * 每轮先归零重抽预算，再连取最多 `MAX_DRAWS` 次直到出现可上屏的一枚。
 * 首轮取数失败 ⇒ failed ⇒ 整卡不渲染（静默）。
 */
async function refresh() {
  if (busy.value) return
  busy.value = true
  drawAttempts = 0
  try {
    const candidate = await drawUntilUsable()
    if (!candidate) throw new Error('empty seals page')
    seal.value = candidate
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

/* 印面容器：160px 方形（真图 440px 源 / 160px 显示面）；占位 124px 居中，
   真图 onload 后以 opacity 覆盖 —— 加载前后布局不跳（容器尺寸恒定）。 */
.sr-face {
  position: relative;
  flex: 0 0 auto;
  width: 160px;
  height: 160px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sr-face-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0;
  transition: opacity var(--t-fade) ease;
}

.sr-face-img.is-on {
  opacity: 1;
}

.sr-face-ph {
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
