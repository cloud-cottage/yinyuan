<template>
  <div class="test-page">
    <p class="test-kicker">Yinyuan 测试 · 内部测试页</p>

    <!-- ══════════ H5 全屏视口（六屏状态机，无手机边框） ══════════ -->
    <div class="h5-app">
      <div class="phone-viewport">

        <!-- 屏 1：home（tab 篆刻查字 选中） -->
        <section v-if="view === 'home'" class="screen screen-home">
          <div class="home-hero">
            <h1 class="home-title">Yinyuan 测试</h1>
            <p class="home-sub">兆级玺印 · 篆刻查字</p>
            <form class="home-search" @submit.prevent="submitSearch">
              <input
                v-model="homeQuery"
                class="home-search-input"
                type="text"
                placeholder="输入关键字查印"
                aria-label="搜索关键字"
              />
              <button type="submit" class="home-search-btn" aria-label="搜索">
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2" />
                  <line x1="15.5" y1="15.5" x2="21" y2="21" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                </svg>
              </button>
            </form>
            <button type="button" class="home-refine-link" @click="openRefine">
              refine 三档色调整（feicui refine v1） ›
            </button>
          </div>
        </section>

        <!-- 屏 2：category（tab Yinyuan 测试 选中） -->
        <section v-else-if="view === 'category'" class="screen screen-category">
          <h2 class="screen-heading">Yinyuan 测试 · 分类撷取</h2>
          <button type="button" class="cat-btn" @click="openCategoryList('ancient')">
            古璽<span class="cat-count">{{ categoryCountText('ancient') }}</span>
          </button>
          <button type="button" class="cat-btn" @click="openCategoryList('school')">
            流派印<span class="cat-count">{{ categoryCountText('school') }}</span>
          </button>
          <button type="button" class="cat-btn" @click="openCategoryList('modern')">
            近现代篆刻<span class="cat-count">{{ categoryCountText('modern') }}</span>
          </button>
          <p class="cat-rule">
            与查字页 era 页签同一套口径：<b>大類优先</b>（古璽 / 流派印），大類为空按朝代回退；近现代篆刻＝朝代 民國・新中國・當代。复旦印藏 1567 条已按印人与年代重新划入流派印 / 近现代篆刻。
          </p>
          <button type="button" class="cat-shake" @click="goRandom">摇一摇，随机撷取一枚印章。</button>
        </section>

        <!-- 屏 3：mine（tab 我的 选中） -->
        <section v-else-if="view === 'mine'" class="screen screen-mine">
          <div class="mine-head">
            <div class="mine-avatar">篆</div>
            <div class="mine-id">
              <div class="mine-name">篆刻爱好者</div>
              <div class="mine-sub">Yinyuan 测试 · 本地存储</div>
            </div>
          </div>
          <div class="mine-stats">
            <div class="mine-stat">
              <div class="mine-stat-num">{{ favorites.length }}</div>
              <div class="mine-stat-label">我的收藏</div>
            </div>
            <div class="mine-stat">
              <div class="mine-stat-num">{{ history.length }}</div>
              <div class="mine-stat-label">浏览记录</div>
            </div>
            <div class="mine-stat">
              <div class="mine-stat-num">0</div>
              <div class="mine-stat-label">收藏印谱</div>
            </div>
          </div>
          <div class="mine-tabs">
            <button
              v-for="tab in mineTabs"
              :key="tab.key"
              type="button"
              class="mine-tab"
              :class="{ active: mineTab === tab.key }"
              @click="switchMineTab(tab.key)"
            >{{ tab.label }}</button>
          </div>

          <!-- 收藏印章 -->
          <div v-if="mineTab === 'favorites'" class="mine-block">
            <h3 class="mine-block-title">我的收藏 · 印章</h3>
            <div v-if="!favorites.length" class="mine-empty">
              <svg class="star-outline" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
                <path d="M24 4l6.2 12.6L44 18.4l-10 9.7 2.4 13.8L24 35.4 11.6 41.9 14 28.1 4 18.4l13.8-1.8L24 4z"
                  fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
              </svg>
              <p>还没有收藏印章</p>
            </div>
            <ul v-else class="mine-list">
              <li v-for="rec in favorites" :key="'fav-' + rec.fid" class="mine-card" @click="openDetail(rec.fid)">
                <div class="mine-card-img">
                  <img v-if="sealImageUrl(rec.image_asset, 400)" :src="sealImageUrl(rec.image_asset, 400)" alt="" loading="lazy" />
                  <div v-else class="img-ph"></div>
                </div>
                <div class="mine-card-text">
                  <div class="mine-card-name">{{ rec.seal_name || rec.transcription }}</div>
                  <div v-if="rec.author && rec.author !== '佚名'" class="mine-card-author">{{ rec.author }}</div>
                </div>
              </li>
            </ul>
          </div>

          <!-- 收藏印谱：恒空态 -->
          <div v-else-if="mineTab === 'books'" class="mine-block">
            <h3 class="mine-block-title">收藏印谱</h3>
            <div class="mine-empty">
              <svg class="star-outline" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
                <path d="M24 4l6.2 12.6L44 18.4l-10 9.7 2.4 13.8L24 35.4 11.6 41.9 14 28.1 4 18.4l13.8-1.8L24 4z"
                  fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
              </svg>
              <p>还没有收藏印谱</p>
            </div>
          </div>

          <!-- 浏览记录 -->
          <div v-else class="mine-block">
            <h3 class="mine-block-title">浏览记录</h3>
            <div v-if="!history.length" class="mine-empty">
              <svg class="star-outline" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
                <path d="M24 4l6.2 12.6L44 18.4l-10 9.7 2.4 13.8L24 35.4 11.6 41.9 14 28.1 4 18.4l13.8-1.8L24 4z"
                  fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
              </svg>
              <p>暂无浏览记录</p>
            </div>
            <ul v-else class="mine-list">
              <li v-for="rec in history" :key="'his-' + rec.fid" class="mine-card" @click="openDetail(rec.fid)">
                <div class="mine-card-img">
                  <img v-if="sealImageUrl(rec.image_asset, 400)" :src="sealImageUrl(rec.image_asset, 400)" alt="" loading="lazy" />
                  <div v-else class="img-ph"></div>
                </div>
                <div class="mine-card-text">
                  <div class="mine-card-name">{{ rec.seal_name || rec.transcription }}</div>
                  <div v-if="rec.author && rec.author !== '佚名'" class="mine-card-author">{{ rec.author }}</div>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <!-- 屏 4/5：searchList / categoryList（共用列表，差异只在顶部条） -->
        <section v-else-if="view === 'searchList' || view === 'categoryList'" class="screen screen-list">
          <div class="list-top">
            <button type="button" class="back-arrow" aria-label="返回" @click="goBackFromList">‹</button>
            <h2 class="list-title">
              {{ view === 'searchList' ? `Yinyuan 测试：${listQuery.q || '全部'}` : `Yinyuan 测试：${categoryLabel}` }}
            </h2>
          </div>

          <div v-if="view === 'searchList'" class="list-search-wrap">
            <input
              v-model="listQuery.q"
              class="list-search-input"
              type="text"
              placeholder="输入关键字查印"
              aria-label="搜索关键字"
              @keyup.enter="submitSearch"
            />
          </div>

          <div v-if="view === 'searchList'" class="era-tabs">
            <button
              v-for="era in eraTabs"
              :key="era.key"
              type="button"
              class="era-tab"
              :class="{ active: listQuery.era === era.key }"
              @click="switchEra(era.key)"
            >{{ era.label }}{{ eraCountText(era.key) }}</button>
          </div>

          <div class="list-body">
            <aside class="author-rail">
              <button
                type="button"
                class="author-item"
                :class="{ active: !listQuery.author }"
                @click="pickAuthor('')"
              >全部 {{ listTotal }}</button>
              <button
                v-for="a in listAuthors"
                :key="a.name"
                type="button"
                class="author-item"
                :class="{ active: listQuery.author === a.name }"
                @click="pickAuthor(a.name)"
              >{{ a.name }} {{ a.count }}</button>
            </aside>

            <div class="list-main">
              <div v-if="listState === 'loading'" class="list-state">加载中…</div>
              <div v-else-if="listState === 'error'" class="list-state error">
                <p>读取失败，请稍后重试</p>
                <button type="button" class="retry-btn" @click="loadList">重试</button>
              </div>
              <div v-else-if="!listItems.length" class="list-state">暂无匹配的印章</div>
              <div v-else class="seal-grid">
                <div
                  v-for="item in listItems"
                  :key="item.fid"
                  class="seal-card"
                  role="button"
                  tabindex="0"
                  @click="openDetail(item.fid)"
                  @keyup.enter="openDetail(item.fid)"
                >
                  <div class="seal-card-img">
                    <img v-if="sealImageUrl(item.image_asset, 400)" :src="sealImageUrl(item.image_asset, 400)" alt="" loading="lazy" />
                    <div v-else class="img-ph"></div>
                  </div>
                  <div class="seal-card-text">
                    <div v-if="item.seal_name || item.transcription" class="seal-card-name">{{ item.seal_name || item.transcription }}</div>
                    <div v-if="item.author && item.author !== '佚名'" class="seal-card-author">{{ item.author }}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 屏 6：detail -->
        <section v-else-if="view === 'detail'" class="screen screen-detail">
          <div class="list-top">
            <button type="button" class="back-arrow" aria-label="返回" @click="goBackFromDetail">‹</button>
            <h2 class="list-title">{{ detailTitle }}</h2>
          </div>

          <div v-if="detailState === 'loading'" class="list-state">加载中…</div>
          <div v-else-if="detailState === 'error'" class="list-state error">
            <p>读取失败，请稍后重试</p>
            <button type="button" class="retry-btn" @click="loadDetail(detailFid)">重试</button>
          </div>
          <div v-else-if="detailItem" class="detail-wrap">
            <div v-if="detailClassLine" class="detail-meta">{{ detailClassLine }}</div>
            <div v-if="detailItem.author" class="detail-meta">作者：{{ detailItem.author }}</div>
            <div v-if="detailItem.dynasty" class="detail-meta">年代：{{ detailItem.dynasty }}</div>

            <div class="detail-figure">
              <img
                v-if="sealImageUrl(detailItem.image_asset, 800)"
                :src="sealImageUrl(detailItem.image_asset, 800)"
                alt=""
                @click="openZoom"
              />
              <div v-else class="img-ph img-ph-lg"></div>
              <p v-if="sealImageUrl(detailItem.image_asset, 800)" class="detail-zoom-hint">点击图片可全屏放大（双指缩放 / 拖动）</p>
              <!-- 右侧悬浮爱心收藏条 -->
              <button
                type="button"
                class="fav-btn"
                :class="{ on: isFavorite }"
                :aria-pressed="isFavorite ? 'true' : 'false'"
                aria-label="收藏"
                @click="toggleFavorite"
              >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <path
                    d="M12 20.5l-1.3-1.2C6 15.2 3 12.5 3 9.1 3 6.4 5.1 4.3 7.8 4.3c1.6 0 3.1.7 4.2 2 1.1-1.3 2.6-2 4.2-2 2.7 0 4.8 2.1 4.8 4.8 0 3.4-3 6.1-7.7 10.2L12 20.5z"
                    :fill="isFavorite ? 'currentColor' : 'none'"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linejoin="round"
                  />
                </svg>
              </button>
            </div>

            <div v-if="detailSizeLine" class="detail-meta">{{ detailSizeLine }}</div>
            <div v-if="detailNote" class="detail-meta">注释：{{ detailNote }}</div>

            <div v-if="detailRows.length" class="detail-table-wrap">
              <h3 class="detail-table-title">印章完整数据</h3>
              <table class="detail-table">
                <tbody>
                  <tr v-for="row in detailRows" :key="'d-' + row.key" :class="{ 'is-empty': row.empty }">
                    <th scope="row">{{ row.label }}</th>
                    <td>{{ row.value }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-if="detailRelated.length" class="detail-related">
              <h3 class="related-title">相關圖影</h3>
              <div class="related-row">
                <button
                  v-for="rel in detailRelated"
                  :key="'rel-' + rel.fid"
                  type="button"
                  class="related-thumb"
                  @click="openDetail(rel.fid)"
                >
                  <img
                    v-if="sealImageUrl(rel.image_asset, 200)"
                    :src="sealImageUrl(rel.image_asset, 200)"
                    alt=""
                    loading="lazy"
                  />
                  <div v-else class="img-ph img-ph-sm"></div>
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 屏 7：refine 三档对比（入口：首页「refine 三档色调整」链接） -->
        <section v-else-if="view === 'refine'" class="screen screen-refine">
          <div class="list-top">
            <button type="button" class="back-arrow" aria-label="返回" @click="goBackFromRefine">‹</button>
            <h2 class="list-title">refine 三档色调整</h2>
          </div>
          <p class="refine-note">
            10 件样本，每件 3 栏：{{ refineTierLabels.join(' / ') }} 三档成品。
          </p>

          <div v-if="refineState === 'loading'" class="refine-state">加载中…</div>
          <div v-else-if="refineState === 'error'" class="refine-state error">
            <p>refine 三档读取失败，请稍后重试</p>
            <button type="button" class="retry-btn" @click="loadRefine">重试</button>
          </div>
          <div v-else-if="!refineItems.length" class="refine-state">暂无 refine 三档样本</div>
          <template v-else>
            <div v-for="s in refineItems" :key="'refine-' + s.base" class="refine-card">
              <div class="refine-card-head">
                <span class="refine-base">{{ s.base }}</span>
              </div>
              <div class="refine-strip">
                <figure v-for="t in refineTierKeys" :key="s.base + '-' + t" class="refine-tier">
                  <img
                    v-if="sealImageUrl(s.assets[t], 400)"
                    :src="sealImageUrl(s.assets[t], 400)"
                    :alt="`${s.base} ${t}`"
                    @error="onRefineImgError($event)"
                  />
                  <div v-else class="img-ph"></div>
                  <figcaption class="refine-tier-label">{{ refineTierLabels[refineTierKeys.indexOf(t)] }}</figcaption>
                  <p class="refine-img-error" hidden>对比图读取失败</p>
                </figure>
              </div>
            </div>
          </template>
        </section>

        <!-- 底部固定三栏 tab -->
        <nav class="tab-bar">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="tab-item"
            :class="{ active: tabActive === tab.key }"
            @click="switchTab(tab.key)"
          >
            <span class="tab-icon" v-html="tab.icon"></span>
            <span class="tab-label">{{ tab.label }}</span>
          </button>
        </nav>
      </div>
    </div>

    <!-- 图片全屏放大层：双指缩放 / 单指拖动 / 双击复位 -->
    <div
      v-if="zoom.open"
      class="zoom-overlay"
      @click.self="closeZoom"
      @touchstart="onZoomTouchStart"
      @touchmove.prevent="onZoomTouchMove"
      @touchend="onZoomTouchEnd"
      @touchcancel="onZoomTouchEnd"
    >
      <img
        class="zoom-img"
        :src="zoom.src"
        alt=""
        :style="{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }"
        @dblclick="resetZoomScale"
      />
      <button type="button" class="zoom-close" aria-label="关闭大图" @click="closeZoom">×</button>
    </div>
  </div>
</template>

<script setup>
/**
 * 内测页（/test）：375 宽手机视口六屏原型 + refine 三档对比区块。
 * 数据一律经 @/data/api/testData.js 取用（列表 / 详情 / 随机 / refine 三档 + 印章缩图 URL）；
 * 收藏与浏览记录落 localStorage（yinyuan.test.favorites.v1 / yinyuan.test.history.v1），不接登录。
 */
import { computed, onMounted, ref } from 'vue'
import {
  getFaceDetail, listFaces, listRefine, randomFace, sealImageUrl,
} from '@/data/api/testData.js'
import { toast } from '@/composables/useToast.js'

/* ---------------------------------------------------------------------------
 * localStorage（收藏 / 浏览记录）
 * ------------------------------------------------------------------------- */
const FAVORITES_KEY = 'yinyuan.test.favorites.v1'
const HISTORY_KEY = 'yinyuan.test.history.v1'

function readStore(key) {
  try {
    const raw = globalThis.localStorage ? globalThis.localStorage.getItem(key) : null
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch (error) {
    void error
    return []
  }
}

function writeStore(key, list) {
  try {
    if (globalThis.localStorage) globalThis.localStorage.setItem(key, JSON.stringify(list))
  } catch (error) {
    void error
  }
}

/** 每次进入我的页重读（计数实时刷新）。 */
function refreshMine() {
  favorites.value = readStore(FAVORITES_KEY)
  history.value = readStore(HISTORY_KEY)
}

const favorites = ref(readStore(FAVORITES_KEY))
const history = ref(readStore(HISTORY_KEY))

/* ---------------------------------------------------------------------------
 * 六屏状态机
 * ------------------------------------------------------------------------- */
const view = ref('home') // home | category | mine | searchList | categoryList | detail | refine
const homeQuery = ref('')
const listState = ref('ready') // loading | error | ready
const listItems = ref([])
const listAuthors = ref([])
const listTotal = ref(0)
const detailState = ref('ready')
const detailItem = ref(null)
const detailRelated = ref([])
/** 详情附加面（`op=detail` 的 detail，30 键；表格用）。 */
const detailInfo = ref(null)
const detailFid = ref('')

/** detail 30 键的中文标签（顺序即表格行序）。 */
const DETAIL_LABELS = Object.freeze({
  fid: '面编号（fid）',
  seal_id: '印编号（seal_id）',
  seal_name: '印名',
  transcription: '释文',
  transcription_chs: '释文（简体）',
  author: '作者',
  dynasty: '朝代',
  seal_type: '印类',
  seal_class: '分类',
  face_style: '印风',
  text_len: '字数',
  width_mm: '面宽（mm）',
  height_mm: '面高（mm）',
  face_px_w: '面宽（px）',
  face_px_h: '面高（px）',
  image_px_w: '影像宽（px）',
  image_px_h: '影像高（px）',
  image_asset: '影像资产',
  image_bytes: '影像字节',
  image_sha256: '影像 sha256',
  seal_no: '印章号（seal_no）',
  book_id: '书号（book_id）',
  page: '页码',
  pdf_page: 'PDF 页',
  plate_page: '图版页',
  source: '来源',
  local_link: '本地文件名',
  extracted_at: '提取时间',
  visibility: '可见性',
  marked: '已标记',
})

const detailRows = computed(() => {
  const d = detailInfo.value
  if (!d) return []
  return Object.keys(DETAIL_LABELS).map((key) => {
    const raw = d[key]
    let value
    if (raw === null || raw === undefined || raw === '') value = '—'
    else if (typeof raw === 'boolean') value = raw ? '是' : '否'
    else value = String(raw)
    return { key, label: DETAIL_LABELS[key], value, empty: value === '—' }
  })
})
/** 详情来源：'search' | 'category' | 'mine'，决定返回落点。 */
const detailFrom = ref('search')

const listQuery = ref({ q: '', era: '', category: '', author: '' })

const eraTabs = [
  { key: '', label: '全部' },
  { key: 'ancient', label: '古玺' },
  { key: 'mingqing', label: '明清流派印' },
  { key: 'modern', label: '近现代篆刻' },
]

/* era 页签件数（随搜索词变化：每个 era 一发 limit=1 的 list 取 total） */
const eraCounts = ref({ '': null, ancient: null, mingqing: null, modern: null })
let eraCountsToken = 0

async function loadEraCounts(q) {
  const token = ++eraCountsToken
  const keys = ['', 'ancient', 'mingqing', 'modern']
  const results = await Promise.all(
    keys.map((key) => listFaces({ q, era: key, limit: 1 })
      .then((data) => [key, typeof data.total === 'number' ? data.total : null])
      .catch(() => [key, null]))
  )
  if (token !== eraCountsToken) return
  const next = { '': null, ancient: null, mingqing: null, modern: null }
  for (const [key, total] of results) next[key] = total
  eraCounts.value = next
}

function eraCountText(key) {
  const n = eraCounts.value[key]
  return n === null || n === undefined ? '' : ` ${n}`
}

const mineTabs = [
  { key: 'favorites', label: '收藏印章' },
  { key: 'books', label: '收藏印谱' },
  { key: 'history', label: '浏览记录' },
]
const mineTab = ref('favorites')

const TAB_ICON_DOCS = '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><line x1="8.5" y1="8" x2="15.5" y2="8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line x1="8.5" y1="12" x2="15.5" y2="12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line x1="8.5" y1="16" x2="13" y2="16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
const TAB_ICON_SEARCH = '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.8"/><line x1="15.5" y1="15.5" x2="21" y2="21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
const TAB_ICON_USER = '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4.5 20c1.4-3.6 4.2-5.2 7.5-5.2s6.1 1.6 7.5 5.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'

const tabs = [
  { key: 'category', label: '金石印源', icon: TAB_ICON_DOCS },
  { key: 'home', label: '篆刻查字', icon: TAB_ICON_SEARCH },
  { key: 'mine', label: '我的', icon: TAB_ICON_USER },
]

/** 选中 tab：home→篆刻查字、category→Yinyuan 测试、mine→我的；列表/详情屏按来源保持对应 tab 高亮。 */
const tabActive = computed(() => {
  if (view.value === 'home' || view.value === 'searchList' || view.value === 'refine') return 'home'
  if (view.value === 'category' || view.value === 'categoryList') return 'category'
  return 'mine'
})

function switchTab(key) {
  if (key === 'mine') refreshMine()
  if (key === 'category') loadCategoryCounts()
  view.value = key
}

/* ---------------------------------------------------------------------------
 * 分类件数（三个大分类各取 total：三发 limit=1 的 list）
 * ------------------------------------------------------------------------- */
const categoryCounts = ref({ ancient: null, school: null, modern: null })
let categoryCountsLoading = false

async function loadCategoryCounts() {
  if (categoryCountsLoading) return
  categoryCountsLoading = true
  try {
    const keys = ['ancient', 'school', 'modern']
    const results = await Promise.all(
      keys.map((key) => listFaces({ category: key, limit: 1 })
        .then((data) => [key, typeof data.total === 'number' ? data.total : null])
        .catch(() => [key, null]))
    )
    const next = { ancient: null, school: null, modern: null }
    for (const [key, total] of results) next[key] = total
    categoryCounts.value = next
  } finally {
    categoryCountsLoading = false
  }
}

function categoryCountText(key) {
  const n = categoryCounts.value[key]
  return n === null || n === undefined ? '' : ` · ${n} 件`
}

/** 打开 refine 三档对比屏（入口：首页「refine 三档色调整」链接）；返回落点固定 home。 */
function openRefine() {
  view.value = 'refine'
}

function goBackFromRefine() {
  view.value = 'home'
}

function switchMineTab(key) {
  mineTab.value = key
  refreshMine()
}

/* ---------------------------------------------------------------------------
 * 列表（searchList / categoryList 共用）
 * ------------------------------------------------------------------------- */
const categoryLabel = computed(() => {
  const map = { ancient: '古璽', school: '流派印', modern: '近现代篆刻' }
  return map[listQuery.value.category] || '分类'
})

async function loadList() {
  listState.value = 'loading'
  try {
    const query = { limit: 24 }
    if (view.value === 'searchList') {
      query.q = listQuery.value.q
      query.era = listQuery.value.era
    } else {
      query.category = listQuery.value.category
    }
    if (listQuery.value.author) query.author = listQuery.value.author
    const data = await listFaces(query)
    listItems.value = data.items
    listAuthors.value = data.authors
    listTotal.value = data.total
    listState.value = 'ready'
  } catch (error) {
    void error
    listState.value = 'error'
  }
}

function submitSearch() {
  // 首页搜索框与列表页搜索框共用本入口：各自取各自的关键字（旧实现只读首页框，
  // 列表页回车搜索因此永远拿空串 ⇒ 「搜索是坏的」）。
  const q = (view.value === 'searchList' ? listQuery.value.q : homeQuery.value).trim()
  if (!q) return
  listQuery.value = { q, era: view.value === 'searchList' ? listQuery.value.era : '', category: '', author: '' }
  view.value = 'searchList'
  loadList()
  loadEraCounts(q)
}

function switchEra(era) {
  listQuery.value.era = era
  listQuery.value.author = ''
  loadList()
}

function pickAuthor(name) {
  listQuery.value.author = name
  loadList()
}

function openCategoryList(category) {
  listQuery.value = { q: '', era: '', category, author: '' }
  view.value = 'categoryList'
  loadList()
}

function goBackFromList() {
  view.value = view.value === 'searchList' ? 'home' : 'category'
}

/* ---------------------------------------------------------------------------
 * 详情
 * ------------------------------------------------------------------------- */
const detailTitle = computed(() => {
  const item = detailItem.value
  if (!item) return '未命名'
  return item.seal_name || item.transcription || '未命名'
})

const detailClassLine = computed(() => {
  const item = detailItem.value
  if (!item) return ''
  const parts = []
  if (item.seal_class) parts.push(item.seal_class)
  if (item.seal_type) parts.push(item.seal_type)
  if (item.face_style) parts.push(item.face_style)
  if (typeof item.text_len === 'number' && item.text_len > 0) parts.push(`${item.text_len}字印`)
  return parts.length ? parts.join('，') : ''
})

const detailSizeLine = computed(() => {
  const item = detailItem.value
  if (!item) return ''
  const w = item.width_mm
  const h = item.height_mm
  if (typeof w !== 'number' || typeof h !== 'number') return ''
  const cm = (mm) => (mm / 10).toFixed(1)
  return `尺寸：${cm(w)}cm * ${cm(h)}cm`
})

const detailNote = computed(() => {
  const item = detailItem.value
  if (!item) return ''
  const t = item.transcription
  return t && t !== item.seal_name ? t : ''
})

const isFavorite = computed(() => {
  const fid = detailItem.value ? detailItem.value.fid : ''
  return favorites.value.some((rec) => rec && rec.fid === fid)
})

async function openDetail(fid) {
  const from = view.value === 'categoryList' ? 'category' : (view.value === 'mine' ? 'mine' : 'search')
  detailFrom.value = from
  detailFid.value = fid
  view.value = 'detail'
  await loadDetail(fid)
}

async function loadDetail(fid) {
  detailState.value = 'loading'
  try {
    const data = await getFaceDetail(fid)
    detailItem.value = data.item
    detailRelated.value = data.related
    detailInfo.value = data.detail || null
    detailState.value = 'ready'
    pushHistory(data.item)
  } catch (error) {
    void error
    detailState.value = 'error'
  }
}

function goBackFromDetail() {
  const from = detailFrom.value
  if (from === 'category') {
    view.value = 'categoryList'
    loadList()
  } else if (from === 'mine') {
    refreshMine()
    view.value = 'mine'
  } else {
    view.value = 'searchList'
    loadList()
  }
}

/** 浏览记录：按 fid 去重（同 fid 只留最新一条），最新在前。 */
function pushHistory(item) {
  if (!item || !item.fid) return
  const rec = {
    fid: item.fid,
    seal_name: item.seal_name || '',
    transcription: item.transcription || '',
    author: item.author || '',
    image_asset: item.image_asset || '',
    at: new Date().toISOString(),
  }
  const list = readStore(HISTORY_KEY).filter((r) => r && r.fid !== rec.fid)
  list.unshift(rec)
  writeStore(HISTORY_KEY, list)
  history.value = list
}

function toggleFavorite() {
  const item = detailItem.value
  if (!item || !item.fid) return
  const list = readStore(FAVORITES_KEY)
  const idx = list.findIndex((r) => r && r.fid === item.fid)
  if (idx >= 0) {
    list.splice(idx, 1)
    toast('已取消收藏')
  } else {
    list.unshift({
      fid: item.fid,
      seal_name: item.seal_name || '',
      transcription: item.transcription || '',
      author: item.author || '',
      image_asset: item.image_asset || '',
      at: new Date().toISOString(),
    })
    toast('已收藏')
  }
  writeStore(FAVORITES_KEY, list)
  favorites.value = list
}

/* ---------------------------------------------------------------------------
 * 随机撷取（分类页提示行）
 * ------------------------------------------------------------------------- */
async function goRandom() {
  try {
    const { item } = await randomFace()
    detailFrom.value = 'category'
    detailFid.value = item.fid
    view.value = 'detail'
    await loadDetail(item.fid)
  } catch (error) {
    void error
    toast('随机撷取失败，请稍后重试')
  }
}

/* ---------------------------------------------------------------------------
 * refine 三档区块（/api/test-data?op=refine 实时读数，只读展示）
 * ------------------------------------------------------------------------- */
const refineTierKeys = ['t35', 't55', 't75']
const refineTierLabels = ['0.35', '0.55', '0.75']
const refineState = ref('loading') // loading | error | ready
const refineItems = ref([])

async function loadRefine() {
  refineState.value = 'loading'
  try {
    refineItems.value = await listRefine()
    refineState.value = 'ready'
  } catch (error) {
    void error
    refineState.value = 'error'
  }
}

onMounted(() => {
  loadRefine()
  loadCategoryCounts()
})

function onRefineImgError(event) {
  const img = event && event.currentTarget
  if (!img) return
  img.hidden = true
  const hint = img.parentNode && img.parentNode.querySelector('.refine-img-error')
  if (hint) hint.hidden = false
}

/* ---------------------------------------------------------------------------
 * 详情图全屏放大（双指缩放 / 单指拖动 / 双击复位）
 * ------------------------------------------------------------------------- */
const zoom = ref({ open: false, src: '', scale: 1, x: 0, y: 0 })
let zoomGesture = null

function openZoom() {
  const item = detailItem.value
  if (!item) return
  const src = sealImageUrl(item.image_asset, 800)
  if (!src) return
  zoom.value = { open: true, src, scale: 1, x: 0, y: 0 }
}

function closeZoom() {
  zoom.value = { open: false, src: '', scale: 1, x: 0, y: 0 }
  zoomGesture = null
}

function resetZoomScale() {
  zoom.value = { ...zoom.value, scale: 1, x: 0, y: 0 }
}

function touchDistance(a, b) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

function onZoomTouchStart(event) {
  const touches = event.touches
  if (touches.length >= 2) {
    zoomGesture = { mode: 'pinch', startDist: touchDistance(touches[0], touches[1]) || 1, startScale: zoom.value.scale }
  } else if (touches.length === 1) {
    zoomGesture = { mode: 'pan', sx: touches[0].clientX, sy: touches[0].clientY, ox: zoom.value.x, oy: zoom.value.y }
  }
}

function onZoomTouchMove(event) {
  const touches = event.touches
  const g = zoomGesture
  if (!g) return
  if (g.mode === 'pinch' && touches.length >= 2) {
    const dist = touchDistance(touches[0], touches[1]) || 1
    const next = Math.min(5, Math.max(1, g.startScale * (dist / g.startDist)))
    zoom.value = { ...zoom.value, scale: next }
  } else if (g.mode === 'pan' && touches.length === 1) {
    zoom.value = {
      ...zoom.value,
      x: g.ox + (touches[0].clientX - g.sx),
      y: g.oy + (touches[0].clientY - g.sy),
    }
  }
}

function onZoomTouchEnd(event) {
  // 双指松开后若还剩一指，接续为拖动
  if (event.touches && event.touches.length === 1) {
    const t = event.touches[0]
    zoomGesture = { mode: 'pan', sx: t.clientX, sy: t.clientY, ox: zoom.value.x, oy: zoom.value.y }
  } else if (!event.touches || event.touches.length === 0) {
    zoomGesture = null
  }
}
</script>

<style scoped>
/* ── 页面外壳（H5：整屏 flex 列，无手机边框） ─────────── */
.test-page {
  padding: 0; display: flex; flex-direction: column;
  height: 100vh; height: 100dvh; overflow: hidden;
}
.test-kicker {
  flex: 0 0 auto; text-align: center; color: var(--faint); font-size: var(--fs-12);
  letter-spacing: var(--ls-2); padding: var(--sp-2) 0;
}

/* ── H5 全屏视口（真机/手机上直接满屏呈现） ── */
.h5-app {
  flex: 1 1 auto; min-height: 0; display: flex;
  width: 100%; max-width: 560px; margin: 0 auto;
}
.phone-viewport {
  position: relative; flex: 1 1 auto; min-height: 0; width: 100%;
  display: flex; flex-direction: column;
  overflow: hidden; background: var(--paper);
}

.screen {
  flex: 1 1 auto; overflow-y: auto; padding: var(--sp-6) var(--sp-7) var(--sp-9);
  display: flex; flex-direction: column;
}
.screen-heading {
  font-size: var(--fs-16); letter-spacing: var(--ls-3); color: var(--ink);
  margin-bottom: var(--sp-7); text-align: center;
}

/* 屏 1：home（深朱红全底） */
.screen-home { background: var(--brand); padding: 0; }
.home-hero {
  flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: var(--sp-9) var(--sp-7); gap: var(--sp-9);
}
.home-title {
  color: var(--card); font-size: var(--fs-32); letter-spacing: var(--ls-6); text-align: center;
  line-height: var(--lh-tight);
}
.home-sub { color: var(--card); font-size: var(--fs-13); letter-spacing: var(--ls-4); opacity: .85; }
.home-search {
  width: 100%; display: flex; align-items: stretch; gap: var(--sp-3);
}
.home-search-input {
  flex: 1 1 auto; height: 44px; padding: 0 var(--sp-6); background: var(--card); color: var(--ink);
  border: var(--border-w) solid var(--card); border-radius: var(--radius-sm);
  font-family: inherit; font-size: var(--fs-14); outline: none;
}
.home-search-input::placeholder { color: var(--placeholder); }
.home-search-btn {
  width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center;
  background: var(--card); color: var(--brand); border: var(--border-w) solid var(--card);
  border-radius: var(--radius-sm); cursor: pointer;
}
.home-refine-link {
  background: none; border: 0; padding: 0; color: var(--card); opacity: .92;
  font-family: inherit; font-size: var(--fs-13); letter-spacing: var(--ls-2);
  text-decoration: underline; cursor: pointer;
}

/* 屏 2：category（三个深红大按钮） */
.screen-category { gap: var(--sp-7); }
.cat-btn {
  width: 100%; padding: var(--sp-9) 0; background: var(--brand); color: var(--card);
  border: var(--border-w) solid var(--brand); border-radius: var(--radius);
  font-family: inherit; font-size: var(--fs-18); letter-spacing: var(--ls-6); cursor: pointer;
  transition: background var(--t-fast);
}
.cat-btn:hover { background: var(--brand-d); border-color: var(--brand-d); }
.cat-count { font-size: var(--fs-12); opacity: .82; letter-spacing: var(--ls-2); }
.cat-rule {
  font-size: var(--fs-11); color: var(--faint); line-height: var(--lh-ui); margin: 0;
}
.cat-shake {
  margin-top: var(--sp-5); background: none; border: 0; color: var(--ink-4);
  font-family: inherit; font-size: var(--fs-13); cursor: pointer; text-align: center;
  letter-spacing: var(--ls-2); text-decoration: underline;
}

/* 屏 3：mine */
.mine-head { display: flex; align-items: center; gap: var(--sp-6); margin-bottom: var(--sp-7); }
.mine-avatar {
  width: 56px; height: 56px; border-radius: 50%; background: var(--brand); color: var(--card);
  display: flex; align-items: center; justify-content: center; font-size: var(--fs-22);
  letter-spacing: 0; flex: 0 0 auto;
}
.mine-name { font-size: var(--fs-16); letter-spacing: var(--ls-2); }
.mine-sub { font-size: var(--fs-12); color: var(--faint); }
.mine-stats { display: flex; gap: var(--sp-4); margin-bottom: var(--sp-7); }
.mine-stat {
  flex: 1 1 0; text-align: center; padding: var(--sp-5) 0;
  border: var(--border); border-radius: var(--radius); background: var(--card);
}
.mine-stat-num { color: var(--brand); font-size: var(--fs-19); }
.mine-stat-label { font-size: var(--fs-12); color: var(--muted); }
.mine-tabs { display: flex; gap: var(--sp-8); border-bottom: var(--border); margin-bottom: var(--sp-7); }
.mine-tab {
  background: none; border: 0; padding: var(--sp-3) 0 var(--sp-4); font-family: inherit;
  font-size: var(--fs-14); color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}
.mine-tab.active { color: var(--brand); border-bottom-color: var(--brand); }
.mine-block-title {
  font-size: var(--fs-14); letter-spacing: var(--ls-2); color: var(--ink-3); margin-bottom: var(--sp-5);
}
.mine-empty {
  display: flex; flex-direction: column; align-items: center; gap: var(--sp-5);
  padding: var(--sp-15) 0; color: var(--faint); font-size: var(--fs-13);
}
.star-outline { color: var(--line); }
.mine-list { display: flex; flex-direction: column; gap: var(--sp-5); }
.mine-card {
  display: flex; gap: var(--sp-5); align-items: center; padding: var(--sp-3);
  border: var(--border); border-radius: var(--radius); background: var(--card); cursor: pointer;
}
.mine-card-img { width: 52px; height: 52px; flex: 0 0 auto; }
.mine-card-img img { width: 100%; height: 100%; object-fit: contain; background: var(--brand-soft); border-radius: var(--radius-sm); }
.mine-card-name { font-size: var(--fs-14); color: var(--ink); }
.mine-card-author { font-size: var(--fs-12); color: var(--faint); }

/* 屏 4/5：列表 */
.list-top { display: flex; align-items: center; gap: var(--sp-3); margin-bottom: var(--sp-5); }
.back-arrow {
  background: none; border: 0; font-family: inherit; font-size: var(--fs-24); line-height: 1;
  color: var(--ink-3); cursor: pointer; padding: 0 var(--sp-2);
}
.list-title {
  font-size: var(--fs-15); letter-spacing: var(--ls-2); color: var(--ink);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.list-search-wrap { margin-bottom: var(--sp-5); }
.list-search-input {
  width: 100%; height: 38px; padding: 0 var(--sp-5); background: var(--card); color: var(--ink);
  border: 2px solid #3a6ea5; border-radius: var(--radius-sm); font-family: inherit; font-size: var(--fs-14);
  outline: none;
}
.era-tabs { display: flex; gap: var(--sp-5); overflow-x: auto; margin-bottom: var(--sp-5); }
.era-tab {
  flex: 0 0 auto; background: none; border: 0; padding: var(--sp-2) 0; font-family: inherit;
  font-size: var(--fs-13); color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent;
  white-space: nowrap;
}
.era-tab.active { color: var(--brand); border-bottom-color: var(--brand); }

.list-body { display: flex; gap: var(--sp-5); align-items: flex-start; }
.author-rail {
  flex: 0 0 84px; display: flex; flex-direction: column; gap: var(--sp-1);
  max-height: 430px; overflow-y: auto;
}
.author-item {
  background: none; border: 0; text-align: left; font-family: inherit; font-size: var(--fs-12);
  color: var(--muted); cursor: pointer; padding: var(--sp-2) var(--sp-3); border-radius: var(--radius-sm);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.author-item.active { color: var(--brand); background: var(--brand-tint); }
.list-main { flex: 1 1 auto; min-width: 0; }
.list-state { padding: var(--sp-13) 0; text-align: center; color: var(--muted); font-size: var(--fs-13); }
.list-state.error { color: var(--brand); }
.retry-btn {
  margin-top: var(--sp-5); padding: var(--sp-2) var(--sp-8); background: var(--brand); color: var(--card);
  border: var(--border-w) solid var(--brand); border-radius: var(--radius-sm);
  font-family: inherit; font-size: var(--fs-13); cursor: pointer;
}
.seal-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--sp-5); }
.seal-card { cursor: pointer; }
.seal-card-img {
  aspect-ratio: 1 / 1; background: var(--brand-soft); border-radius: var(--radius-sm);
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
.seal-card-img img { width: 100%; height: 100%; object-fit: contain; }
.img-ph {
  width: 100%; height: 100%; background:
    repeating-linear-gradient(45deg, var(--brand-soft) 0 6px, var(--brand-tint) 6px 12px);
  border-radius: var(--radius-sm);
}
.img-ph-sm { min-width: 56px; min-height: 56px; }
.img-ph-lg { min-height: 180px; }
.seal-card-text { padding-top: var(--sp-2); }
.seal-card-name {
  font-size: var(--fs-12); color: var(--ink); line-height: var(--lh-tight);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.seal-card-author { font-size: var(--fs-11); color: var(--faint); }

/* 屏 6：详情 */
.detail-wrap { display: flex; flex-direction: column; gap: var(--sp-5); }
.detail-meta { font-size: var(--fs-13); color: var(--ink-2); line-height: var(--lh-ui); }
.detail-table-wrap { margin-top: var(--sp-2); }
.detail-table-title {
  font-size: var(--fs-13); color: var(--ink); letter-spacing: var(--ls-2); margin-bottom: var(--sp-3);
}
.detail-table { width: 100%; border-collapse: collapse; font-size: var(--fs-12); table-layout: fixed; }
.detail-table th, .detail-table td {
  border-bottom: var(--border); padding: var(--sp-2) var(--sp-3); text-align: left; vertical-align: top;
  word-break: break-all; line-height: var(--lh-ui);
}
.detail-table th { width: 40%; color: var(--muted); font-weight: 400; }
.detail-table td { color: var(--ink-2); }
.detail-table tr.is-empty td { color: var(--faint); }
.detail-figure {
  position: relative; background: var(--brand-soft); border-radius: var(--radius);
  display: flex; align-items: center; justify-content: center; padding: var(--sp-5);
}
.detail-figure img { max-width: 100%; max-height: 260px; object-fit: contain; cursor: zoom-in; }
.detail-zoom-hint { font-size: var(--fs-11); color: var(--faint); text-align: center; margin: 0; }
.fav-btn {
  position: absolute; right: var(--sp-4); top: 50%; transform: translateY(-50%);
  width: 40px; height: 64px; display: flex; align-items: center; justify-content: center;
  background: var(--card); color: var(--brand); border: var(--border);
  border-radius: var(--sp-9); cursor: pointer;
}
.fav-btn.on { color: var(--brand); }
.related-title {
  font-size: var(--fs-14); letter-spacing: var(--ls-2); color: var(--ink-3);
}
.related-row { display: flex; gap: var(--sp-4); overflow-x: auto; }
.related-thumb {
  flex: 0 0 auto; width: 56px; height: 56px; padding: 0; border: var(--border);
  border-radius: var(--radius-sm); background: var(--brand-soft); cursor: pointer; overflow: hidden;
}
.related-thumb img { width: 100%; height: 100%; object-fit: contain; }

/* 底部固定三栏 tab */
.tab-bar {
  flex: 0 0 auto; display: flex; border-top: var(--border); background: var(--card);
}
.tab-item {
  flex: 1 1 0; display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: var(--sp-3) 0 var(--sp-4); background: none; border: 0; font-family: inherit;
  font-size: var(--fs-11); color: var(--faint); cursor: pointer;
}
.tab-item.active { color: var(--brand); }
.tab-icon { display: inline-flex; }

/* ── refine 三档区块（屏 7，H5 内） ─────────────────────── */
.screen-refine { gap: 0; }
.refine-note { font-size: var(--fs-12); color: var(--faint); margin-bottom: var(--sp-6); }
.refine-card {
  border: var(--border); border-radius: var(--radius); background: var(--card);
  padding: var(--sp-5); margin-bottom: var(--sp-6);
}
.refine-card-head {
  display: flex; gap: var(--sp-6); align-items: baseline; margin-bottom: var(--sp-5);
  flex-wrap: wrap;
}
.refine-base { color: var(--brand); font-size: var(--fs-15); letter-spacing: var(--ls-2); }
.refine-state { padding: var(--sp-13) 0; text-align: center; color: var(--muted); font-size: var(--fs-13); }
.refine-state.error { color: var(--brand); }
.refine-strip {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-5);
}
.refine-tier {
  margin: 0; display: flex; flex-direction: column; gap: var(--sp-3); align-items: center;
}
.refine-tier img {
  width: 100%; height: auto; aspect-ratio: 1 / 1; object-fit: contain;
  border: var(--border-dashed); border-radius: var(--radius-sm);
  background: var(--brand-soft);
}
.refine-tier .img-ph { min-height: 120px; }
.refine-tier-label {
  font-size: var(--fs-12); color: var(--muted); letter-spacing: var(--ls-2);
}
.refine-img-error { color: var(--brand); font-size: var(--fs-13); padding: var(--sp-6) 0; text-align: center; }

/* ── 详情图全屏放大层 ───────────────────────────────────── */
.zoom-overlay {
  position: fixed; inset: 0; z-index: 80; background: rgba(0, 0, 0, .88);
  display: flex; align-items: center; justify-content: center; overflow: hidden;
  touch-action: none;
}
.zoom-img {
  max-width: 100vw; max-height: 100vh; max-height: 100dvh;
  transform-origin: center center; will-change: transform;
  user-select: none; -webkit-user-select: none; -webkit-user-drag: none;
}
.zoom-close {
  position: absolute; top: var(--sp-5); right: var(--sp-5);
  width: 36px; height: 36px; border-radius: 50%; border: 0; cursor: pointer;
  background: rgba(255, 255, 255, .22); color: #fff; font-size: 20px; line-height: 1;
}
</style>
