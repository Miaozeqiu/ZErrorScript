<template>
  <section ref="panel" class="ze-library" aria-label="校园题库">
    <div class="ze-library-head">
      <CourseCover v-if="course && !paper" :course="course" />
      <div class="ze-library-heading">
        <h2>{{ paper?.Name || course?.Name || school?.Name || '校园题库' }}</h2>
        <small v-if="!course && school">
          {{ [nickname, year && year + ' 级', '已认证'].filter(Boolean).join(' · ') }}
        </small>
        <small v-else-if="course">{{ [paper ? course.Name : school?.Name, platform?.name].filter(Boolean).join(' · ') }}</small>
        <small v-if="paper?.edition">{{ paper.edition }}</small>
      </div>
    </div>
    <div v-if="!course && searchable" class="ze-library-total">
      <span>{{ rows.length }} 门课程</span>
      <span>{{ platform ? '全平台 ' : '' }}{{ totalPapers }} 份试卷</span>
      <span>{{ totalQuestions }} 题</span>
    </div>
    <div v-if="course || searchable" class="ze-library-search">
      <button v-if="course" type="button" class="ze-library-back" :aria-label="paper ? '返回试卷列表' : '返回课程列表'" @click="back">
        <PanelIcon name="down" :size="12" />{{ paper ? '试卷' : '课程' }}
      </button>
      <template v-if="searchable">
        <input v-model="term" type="text" autocomplete="off" :placeholder="'搜索' + level"
          :aria-label="'搜索' + level" @keydown.stop @keyup.stop @keypress.stop @keydown.esc="term = ''" />
        <button v-if="term" type="button" class="ze-library-clear" aria-label="清除搜索" @click="term = ''">
          <PanelIcon name="clear" :size="14" />
        </button>
        <span v-if="course || term" role="status">{{ matches.length }} {{ paper ? '题' : course ? '份' : '门' }}</span>
      </template>
    </div>
    <div v-if="loading || busy" class="ze-hint" role="status">正在读取{{ level }}…</div>
    <div v-else-if="failed || error" class="ze-hint ze-error" role="alert">
      {{ level }}加载失败<button type="button" @click="retry">重试</button>
    </div>
    <template v-else>
      <div v-if="!matches.length && !term && course && !paper && platform" class="ze-hint" role="status">
        暂无{{ platform.name }}作业
      </div>
      <div v-else-if="!matches.length" class="ze-hint">{{ term ? '没有找到相关' : '暂无' }}{{ level }}</div>
      <template v-else-if="paper">
        <div v-for="question in matches" :key="question.number" class="ze-cap ze-preview-item">
          <QuestionContent :question="question" :number="question.number" />
        </div>
      </template>
      <template v-else>
        <button v-for="row in matches" :key="row.ID" type="button"
          class="ze-cap ze-library-row" :class="course ? 'ze-library-paper' : 'ze-library-course'"
          @click="enter(row)">
          <CourseCover v-if="!course" :course="row" />
          <span class="ze-library-row-text">
            <strong>{{ row.Name }}</strong>
            <small>
              <template v-if="!course">{{ platform ? '全平台 ' : '' }}{{ row.folder_count ?? 0 }} 份{{ platform ? '' : '试卷' }} · </template>
              <template v-else-if="!platform && row.tag_name">{{ row.tag_name }} · </template>
              {{ (row.question_count ?? 0).toLocaleString('zh-CN') }} 题
            </small>
            <small v-if="row.edition">{{ row.edition }}</small>
          </span>
          <PanelIcon name="down" :size="15" />
        </button>
      </template>
    </template>
    <slot v-if="!course" />
  </section>
</template>

<script setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import PanelIcon from './PanelIcon.js'
import CourseCover from './CourseCover.vue'
import QuestionContent from './QuestionContent.vue'
import { exportQuestion } from '../utils/question-format.js'
import { recordImages } from '../utils/question-images.js'

const props = defineProps({
  platform: Object,
  info: Object, courses: Array, nickname: String, loading: Boolean, error: String, read: { type: Function, required: true },
})
const emit = defineEmits(['retry'])
const panel = ref(null)
const { inList } = inject('questionImages')
const source = shallowRef(null)
const catalog = shallowRef([])
const course = shallowRef(null)
const paper = shallowRef(null)
const details = shallowRef(null)
const folders = computed(() => {
  if (!details.value) return []
  const list = (details.value.folders || [])
    .filter(row => !row.IsArchived && (!props.platform || props.platform.accepts(row)))
    .map(row => ({ ...row }))
  list.sort((a, b) => (Date.parse(b.UpdatedAt) || 0) - (Date.parse(a.UpdatedAt) || 0) || a.ID - b.ID)
  // 平台内不能将被筛掉的其他平台题目计入「未分类」。
  if (!props.platform) {
    const loose = Number(details.value.question_count) - count(list, 'question_count')
    if (loose > 0) list.push({ ID: 0, Name: '未分类题目', question_count: loose })
  }
  distinguishPapers(list)
  return list
})
const questions = shallowRef([])
const term = ref('')
const busy = ref(false)
const failed = ref(false)
const school = computed(() => (props.info || source.value)?.campus)
const year = computed(() => (props.info || source.value)?.enrollment_year)
const level = computed(() => paper.value ? '题目' : course.value ? '试卷' : '课程')
const rows = computed(() => paper.value ? questions.value : course.value ? folders.value : props.courses || catalog.value)
const searchable = computed(() => !props.loading && !busy.value && !failed.value && !props.error && rows.value.length > 0)
const count = (list, field) => list.reduce((sum, row) => sum + (Number(row[field]) || 0), 0)
const totalPapers = computed(() => count(rows.value, 'folder_count').toLocaleString('zh-CN'))
const totalQuestions = computed(() => count(rows.value, 'question_count').toLocaleString('zh-CN'))
const matches = computed(() => {
  const key = term.value.trim().toLowerCase()
  if (!key) return rows.value
  const match = row => (row.Name || row.title || '').toLowerCase().includes(key) || row.children?.some(match)
  return rows.value.filter(match)
})
let request
const history = []

watch(term, () => {
  const view = panel.value?.closest('.ze-view')
  if (view) view.scrollTop = 0
})

// 在过滤之前按列表顺序标记同名试卷，保留题库的原始卷名。
function distinguishPapers(list) {
  const groups = new Map()
  for (const row of list) {
    if (!groups.has(row.Name)) groups.set(row.Name, [])
    groups.get(row.Name).push(row)
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.forEach((row, index) => {
      const day = row.UpdatedAt?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]
      row.edition = '同名卷 ' + (index + 1) + '/' + group.length + (day ? ' · ' + day + ' 更新' : '')
    })
  }
}

function fromRecord(record) {
  let options = record.Options
  if (typeof options === 'string') {
    try { options = JSON.parse(options) } catch { options = [] }
  }
  const choices = Array.isArray(options) ? options : []
  return {
    title: record.Content, type: record.Type, answer: record.Answer,
    options: choices,
    imageUrls: recordImages([record.Content, ...choices, ...String(record.Answer || '').split('###')], inList),
    children: (record.children || []).map(fromRecord),
  }
}

async function load() {
  request?.abort()
  const controller = new AbortController()
  request = controller
  const read = async path => {
    const data = await props.read(path, controller.signal)
    if (controller.signal.aborted) throw new Error()
    return data
  }
  busy.value = true
  failed.value = false
  try {
    if (!course.value) {
      const info = await read('/user/campus')
      if (!info?.campus?.ID || info.status !== 'verified') throw new Error()
      source.value = info
      const data = await read('/campus/' + info.campus.ID + '/courses')
      catalog.value = data ?? []
    } else if (!paper.value) {
      details.value = await read('/courses/' + course.value.ID)
    } else {
      const { ID, question_count } = paper.value
      const path = ID ? '/folders/' + ID + '/questions' :
        '/courses/' + course.value.ID + '/questions?page=1&page_size=' + question_count
      const records = await read(path)
      questions.value = (records || []).map((q, i) => ({ ...exportQuestion(fromRecord(q)), number: i + 1 }))
    }
  } catch {
    if (!controller.signal.aborted) failed.value = true
  } finally {
    if (request === controller) busy.value = false
  }
}

function retry() {
  if (props.error) emit('retry')
  else load()
}

function enter(row) {
  const view = panel.value.closest('.ze-view')
  history.push({ term: term.value, scroll: view.scrollTop })
  term.value = ''
  if (course.value) paper.value = row
  else course.value = row
  view.scrollTop = 0
  load()
}

function back() {
  request?.abort()
  busy.value = failed.value = false
  if (paper.value) {
    paper.value = null
    questions.value = []
  } else {
    course.value = null
    details.value = null
  }
  const previous = history.pop()
  term.value = previous.term
  nextTick(() => {
    const view = panel.value?.closest('.ze-view')
    if (view) view.scrollTop = previous.scroll
  })
}

onMounted(() => { if (!props.info) load() })
onBeforeUnmount(() => request?.abort())
</script>
