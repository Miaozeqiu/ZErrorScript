<template>
  <Sidebar v-model:page="activeTab" @dismiss="dismissDialogs"
    @dragover="dragOver" @dragleave="dragLeave" @drop="drop">
    <template v-if="activeTab === 'upload'">
      <div v-if="questionList.syncError && !sortEntry" class="ze-feedback ze-error" role="alert">
        {{ questionList.syncError }}
        <button v-if="questionList.readFailed" type="button" @click="questionList.sync">重试</button>
      </div>
      <div v-if="parseError" class="ze-feedback ze-error" role="status">
        {{ parseError }}<button type="button" @click="scheduleParse(0)">重试</button>
      </div>
      <QuestionSort v-if="sortEntry" :entry="sortEntry" :list="questionList"
        :disabled="saving || questionList.readFailed" @done="finishSort" />
      <QuestionPreview
        v-else-if="listCount" ref="preview" :questions="questionList.items" :statuses="previewStatuses"
        :counts="readyForUpload ? counts : null" :disabled="saving || questionList.readFailed || exportBar?.generating"
        :drop-index="dropIndex" @remove="removeQuestion" @edit="openQuestion" @sort="sortEntry = $event"
      />
      <div v-else-if="dropIndex != null" class="ze-cap ze-return-hint" role="status">松开加入清单</div>
      <ExportBar v-else-if="questionList.pageCount || questionList.undo" ref="exportBar" :list="questionList"
        :disabled="busy" @restore="focusQuestion" />
      <div v-else-if="isParsing || parseQueued" class="ze-hint" role="status">正在读取题目…</div>
      <div v-else-if="!parseError" class="ze-hint">打开作业或测验详情页后，可以在这里添加题目</div>
    </template>

    <CampusLibrary v-else-if="campusPreview" :read="readCampus" :platform="platform" />
    <div v-else-if="localCatalog" class="ze-cap ze-idle">
      本机试卷无需登录
    </div>
    <template v-else>
      <template v-if="!token">
        <div class="ze-cap ze-login">
          <img
            v-if="!qrUnavailable" class="ze-qr" :src="wechatQr" alt="未耕之地公众号二维码"
            @error="qrUnavailable = true"
          />
          <div>{{ qrUnavailable ? '微信搜索并关注公众号' : '微信扫码或搜索并关注公众号' }}<br /><strong>未耕之地</strong></div>
        </div>
        <div v-if="loginError" class="ze-cap ze-verification" role="status">
          <span>{{ loginError }}</span>
          <span v-if="retrySeconds">{{ retryTime }}后可重新获取</span>
          <button v-else type="button" class="ze-retry" @click="startFlow">
            重新获取
          </button>
        </div>
        <div v-else-if="verificationCode" class="ze-cap ze-verification" role="status">
          <span>关注后发送下方验证码登录</span>
          <strong>{{ verificationCode }}</strong>
        </div>
        <button v-else type="button" class="ze-cap ze-action" :disabled="requestingCode" @click="startFlow">
          {{ requestingCode ? '获取中…' : '获取验证码' }}
        </button>
      </template>
      <CampusLibrary v-else-if="campusInfo?.status === 'verified' && campusInfo.campus"
        :key="campusInfo.campus.ID" :read="readCampus" :platform="platform" :info="campusInfo" :courses="courses"
        :nickname="userInfo?.nickname" :loading="coursesLoading" :error="coursesError" @retry="fetchCourses">
        <button v-if="listCount" type="button" class="ze-cap ze-action" @click="goToUpload">
          去上传题目
        </button>
      </CampusLibrary>
      <template v-else>
        <div class="ze-profile">
          <div><strong>{{ userInfo?.nickname || 'ZError 用户' }}</strong><small>{{ userInfo?.createdTime || '已登录' }}</small></div>
        </div>
        <div class="ze-cap ze-campus">
          <div>
            <strong>{{ campusInfo?.campus?.Name || '我的校园' }}</strong>
            <span>{{ campusMessage }}</span>
          </div>
        </div>
        <button v-if="campusActionUrl" type="button" class="ze-cap ze-action" @click="openCampusAction">
          {{ campusActionText }}<PanelIcon name="external" />
        </button>
        <button v-else-if="campusMessage === '读取失败'" type="button" class="ze-cap ze-action" @click="retryCampus">
          重新加载
        </button>
      </template>
    </template>

    <ImageViewer v-if="viewer" :src="viewer" @close="viewer = ''" />

    <template v-if="activeTab === 'upload' && listCount && !sortEntry" #actions>
      <ExportBar ref="exportBar" :list="questionList" :disabled="busy" @restore="focusQuestion" />
      <div v-if="reviewUpload" class="ze-feedback" role="status">清单已更新，请重新确认上传</div>
      <div v-if="uploadResult" class="ze-feedback" :class="{ 'ze-error': uploadResult.failed }" role="status">
        <template v-if="uploadResult.failed">
          {{ uploadResult.failed }} 题上传失败
          <button type="button" @click="scheduleParse(0)">重新检查</button>
        </template>
        <template v-else>{{ localCatalog ? '已保存到本机试卷' : '上传完成' }}</template>
      </div>
      <button
        ref="uploadTrigger" type="button" class="ze-cap ze-action ze-upload-open"
        aria-label="上传题目" aria-haspopup="dialog" :aria-expanded="uploadOpen"
        :aria-controls="uploadOpen ? 'ze-upload-dialog' : undefined" :title="destinationName || undefined"
        :disabled="saving" @click="openUpload"
      >
        {{ isUploading ? '上传中 ' + uploadProgress + '/' + pendingUploads.length : '上传题目' }}
        <small v-if="destinationName && !isUploading">{{ destinationName }}</small>
      </button>
    </template>

    <template v-if="(uploadOpen || questionAction) && activeTab === 'upload'" #overlay>
      <QuestionDialog v-if="questionAction" :action="questionAction" :list="questionList" :disabled="saving"
        @close="closeQuestion" />
      <SidebarDialog v-else name="upload" :heading="paperDraft ? '新建试卷' : '上传题目'"
        :note="!paperDraft && listCount ? '清单共 ' + listCount + ' 题' : ''"
        :close-label="paperDraft ? '取消新建试卷' : '关闭上传弹窗'" :locked="isUploading || !!paperDraft?.saving"
        @close="paperDraft ? finishPaperDraft() : closeUpload()">
        <div v-if="!uploadAccess" class="ze-idle">
          {{ token ? campusMessage : '登录后就可以上传题目了' }}
        </div>
        <template v-else-if="paperDraft">
          <div class="ze-paper-course">
            <strong>{{ paperDraft.courseName }}</strong>
            <span v-if="currentPlatformName">{{ currentPlatformName }}</span>
          </div>
          <label class="ze-paper-label">
            试卷名称
            <input ref="paperInput" v-model="paperDraft.name" class="ze-paper-name"
              type="text" placeholder="请输入试卷名称" autocomplete="off" :disabled="paperDraft.saving"
              @input="paperDraft.error = ''" @keydown.enter="createPaper" />
          </label>
          <div v-if="paperDraft.error" class="ze-hint ze-error" role="alert">{{ paperDraft.error }}</div>
          <div v-else-if="duplicatePaper" class="ze-hint" role="status">已有同名试卷，继续将另建一份</div>
        </template>
        <template v-else>
          <div class="ze-destination">
            <ChoiceField
              ref="courseField" label="课程" :options="courses"
              :selected-id="selectedCourseId" :disabled="saving || coursesLoading || !courses.length" :hide-manage="localBankEnabled"
              :placeholder="coursesLoading ? '加载中…' : courses.length ? '请选择课程' : '暂无课程'"
              @clear="clearCourse" @select="selectCourse" @manage="openCampusLink"
            />
            <ChoiceField
              ref="folderField" label="试卷" :options="filteredFolders"
              :selected-id="selectedFolderId" :disabled="saving || foldersLoading || !filteredFolders.length" hide-manage
              :placeholder="!selectedCourseId ? '请先选择课程' : foldersLoading ? '加载中…' : filteredFolders.length ? '请选择试卷' : '暂无试卷'"
              @clear="clearFolder" @select="selectFolder"
            />
            <div class="ze-create-row">
              <span>{{ currentPlatformName }}{{ selectedCourseId && !foldersLoading && !foldersError ? ' 共 ' + filteredFolders.length + ' 份试卷' : '' }}</span>
              <button ref="createTrigger" type="button" class="ze-create-paper"
                :disabled="!selectedCourseId || saving || coursesLoading || foldersLoading || !!foldersError"
                @click="startPaperDraft">新建试卷</button>
            </div>
            <div v-if="coursesError || foldersError" class="ze-hint ze-error" role="alert">
              {{ coursesError || foldersError }}
              <button type="button" @click="coursesError ? fetchCourses() : fetchFolders(selectedCourseId)">重试</button>
            </div>
          </div>
          <div v-if="localImageCount" class="ze-hint" role="status">
            {{ localImageCount }} 题含临时图片，上传时会跳过
          </div>
          <label v-if="readyForUpload && !uploadResult && hasUnanswered" class="ze-cap ze-option-row">
            <span>包含无答案题目</span>
            <span class="ze-switch">
              <input v-model="uploadAllQuestions" type="checkbox" :disabled="busy" />
              <span aria-hidden="true"></span>
            </span>
          </label>
          <div v-if="parseError" class="ze-hint ze-error" role="alert">
            {{ parseError }}<button type="button" @click="scheduleParse(0)">重试</button>
          </div>
          <div v-else-if="isParsing || parseQueued" class="ze-hint" role="status">
            {{ canUpload ? '正在检查试卷…' : '正在读取题目…' }}
          </div>
          <div v-else-if="uploadResult" class="ze-hint" role="status">
            {{ uploadResult.failed ? uploadResult.failed + ' 题上传失败' : '清单中的题目已处理' }}
            <button v-if="uploadResult.failed" type="button" @click="scheduleParse(0)">重新检查</button>
          </div>
          <div v-else-if="readyForUpload" class="ze-upload-summary" role="status">
            新增 {{ counts.add }} 题 · 更新 {{ counts.update }} 题 · 跳过 {{ counts.skip }} 题
          </div>
        </template>
        <template #actions>
          <button v-if="!uploadAccess" type="button" class="ze-cap ze-action" @click="activeTab = 'campus'">
            {{ token ? '查看校园状态' : '微信登录' }}
          </button>
          <div v-else-if="paperDraft" class="ze-paper-actions">
            <button type="button" class="ze-cap ze-action ze-secondary ze-paper-cancel"
              :disabled="paperDraft.saving" @click="finishPaperDraft()">取消</button>
            <button type="button" class="ze-cap ze-action ze-paper-confirm"
              :disabled="paperDraft.saving || !paperDraft.name.trim()" @click="createPaper">
              {{ paperDraft.saving ? '创建中…' : '创建并选中' }}
            </button>
          </div>
          <button
            v-else-if="readyForUpload && pendingUploads.length && !uploadResult"
            type="button" class="ze-cap ze-action ze-amber"
            :disabled="uploadBlocked || !addQuestionFn"
            @pointerdown="blockedPress = uploadBlocked" @click="batchUpload"
          >
            {{ isUploading ? '上传中 ' + uploadProgress + '/' + pendingUploads.length : '确认上传 ' + pendingUploads.length + ' 题' }}
            <span v-if="isUploading" class="ze-progress">
              <span :style="{ width: (uploadProgress / pendingUploads.length * 100) + '%' }"></span>
            </span>
          </button>
          <button v-else-if="uploadResult || (readyForUpload && !busy && !pendingUploads.length)"
            type="button" class="ze-cap ze-action ze-secondary" @click="closeUpload()">关闭</button>
          <button v-else type="button" disabled class="ze-cap ze-action">确认上传</button>
        </template>
      </SidebarDialog>
    </template>
  </Sidebar>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowReactive, shallowRef, toRef, watch } from 'vue'
import PanelIcon from './components/PanelIcon.js'
import Sidebar from './components/Sidebar.vue'
import CampusLibrary from './components/CampusLibrary.vue'
import QuestionPreview from './components/QuestionPreview.vue'
import { useQuestionReturn } from './components/useQuestionReturn.js'
import QuestionSort from './components/QuestionSort.vue'
import ImageViewer from './components/ImageViewer.vue'
import ExportBar from './components/ExportBar.vue'
import { useQuestionList } from './components/useQuestionList.js'
import { useQuestionImages } from './components/useQuestionImages.js'
import { hasLocalImage } from './utils/question-images.js'
import { campusUrl, certificationUrl } from './utils/question-bank.js'
import ChoiceField from './components/ChoiceField.vue'
import SidebarDialog from './components/SidebarDialog.vue'
import QuestionDialog from './components/QuestionDialog.vue'
import { clearQuestionUI, setQuestionState } from './parsers/ui.js'
import { observeQuestions } from './parsers/observe.js'
import { addQuestionToExam, hasAnswer, loadExistingQuestions, needsUpload } from './parsers/chaoxing/import.js'
import { createLocalCatalog } from '../dev/local-bank.js'
import { campusPlatform } from './utils/campus-platform.js'
import { localBankEnabled } from './utils/local-mode.js'
import wechatQr from './assets/wechat.jpg'
import { initTeacherPreview } from './parsers/chaoxing/teacher.js'
import { initXXTParser } from './parsers/chaoxing/homework.js'
import { initXXTChapterParser } from './parsers/chaoxing/chapter.js'
import { initXXTSuitangParser } from './parsers/chaoxing/suitang.js'
import { initXXTExamingParser } from './parsers/chaoxing/examing.js'
import { initXXTExamReviewParser } from './parsers/chaoxing/exam_review.js'
import { initMoocParser } from './parsers/mooc/index.js'
import { initZhihuiZhijiaoParser } from './parsers/zhihuizhijiao/index.js'
import { saveSelection, getSavedSelection, setDetectedActiveId } from './utils/preference.js'

const localCatalog = localBankEnabled ? createLocalCatalog() : null
const campusPreview = import.meta.env.MODE === 'loader' && localBankEnabled &&
  window.location.origin === 'https://mooc1.chaoxing.com' && import.meta.env.VITE_ZERROR_CAMPUS_PREVIEW

async function readCampus(path, signal) {
  if (!campusPreview && (!token.value || campusInfo.value?.status !== 'verified')) throw new Error()
  const origin = campusPreview ? campusPreview.origin + '/campus-preview' : 'https://campuses.zerror.cc'
  const headers = campusPreview ? { 'X-ZError-Preview': campusPreview.key } : { Authorization: token.value }
  // 真实题库支持按标签读取课程，返回结果仍在列表里按来源核对。
  const tagId = platform.value?.tagId
  if (!campusPreview && tagId && /^\/courses\/\d+$/.test(path)) path += '?tag_id=' + tagId
  const response = await fetch(origin + path, {
    headers, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
  })
  if (!response.ok) throw new Error()
  return response.json()
}
const qrUnavailable = ref(false)
const verificationCode = ref('')
const loginError = ref('')
const requestingCode = ref(false)
let expiresAt = 0
const retrySeconds = ref(0)
const retryTime = computed(() => {
  const minutes = Math.floor(retrySeconds.value / 60)
  return (minutes ? minutes + ' 分 ' : '') + retrySeconds.value % 60 + ' 秒'
})
let retryTimer
const polling = ref(false)
const userInfo = ref(null)
const token = ref('')
const campusInfo = ref(null)
const campusMessage = ref('读取中')
const campusActionUrl = ref('')
const campusActionText = ref('')
const courses = ref(localCatalog?.courses ?? [])
const folders = ref([])
const coursesLoading = ref(false)
const foldersLoading = ref(false)
const coursesError = ref('')
const foldersError = ref('')
const tags = ref([])
const selectedCourseId = ref('')
const selectedFolderId = ref('')
const uploadOpen = ref(false)
const reviewUpload = ref(false)
const uploadTrigger = ref(null)
const uploadAccess = computed(() => !!localCatalog || !!(token.value && campusInfo.value?.status === 'verified'))
const courseField = ref(null)
const folderField = ref(null)
const createTrigger = ref(null)
const paperInput = ref(null)
const paperDraft = ref(null)
const activeTab = ref('upload')
let pollingTimer = null
const storageListeners = []
let urlCheckTimer = null
let courseLoadTimer = null
let uploadDelayTimer = null
const lifetime = new AbortController()
const { signal } = lifetime
const timedSignal = () => {
  const timeout = AbortSignal.timeout(15000)
  return AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout
}
const lastUrl = ref(window.location.href)

const platform = computed(() => campusPlatform(window.location.hostname, tags.value))
const currentPlatformName = computed(() => localCatalog ? '' : platform.value?.name)
const filteredFolders = computed(() => {
  if (localCatalog) return folders.value
  return folders.value.filter(folder => !folder.IsArchived && (!platform.value || platform.value.accepts(folder)))
})

const stopPolling = () => {
  clearTimeout(retryTimer)
  retrySeconds.value = 0
  if (pollingTimer) {
    clearTimeout(pollingTimer)
    pollingTimer = null
  }
  polling.value = false
}

const handleLoginError = () => {
  stopPolling()
  if (signal.aborted || token.value) return
  loginError.value = verificationCode.value ? '登录状态查询失败' : '验证码获取失败'
}

const startPolling = () => {
  if (signal.aborted || !verificationCode.value || token.value) return
  if (pollingTimer) return
  polling.value = true
  pollingTimer = setTimeout(async () => {
    pollingTimer = null
    try {
      await pollLogin()
      if (polling.value) startPolling()
    } catch {
      handleLoginError()
    }
  }, Math.max(0, Math.min(5000, expiresAt - Date.now())))
}

const gmAvailable = typeof GM_getValue === 'function' && typeof GM_setValue === 'function'

const persistLogin = async (payload) => {
  token.value = payload?.user?.token || ''
  userInfo.value = payload?.user || null
  if (!token.value || !gmAvailable) return
  GM_setValue('zaizhexue_token', token.value)
  GM_setValue('zaizhexue_user', JSON.stringify(userInfo.value || {}))
}

const loadPersistedLogin = async () => {
  if (!gmAvailable) return
  token.value = GM_getValue('zaizhexue_token', '')
  const savedUser = GM_getValue('zaizhexue_user', '')
  if (savedUser) {
    try {
      userInfo.value = JSON.parse(savedUser)
    } catch {
      userInfo.value = null
    }
  }
  if (token.value) await fetchCampus()
}

const requestVerificationCode = async () => {
  const requestedAt = Date.now()
  const response = await fetch('https://app.zaizhexue.top/trigger_login', {
    method: 'POST',
    signal: timedSignal(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const data = await response.json().catch(() => null)
  if (signal.aborted || token.value) return
  if (response.status === 429) {
    loginError.value = '验证码获取过于频繁'
    const retry = Number(data?.retry_after || response.headers.get('Retry-After'))
    if (Number.isFinite(retry) && retry > 0) {
      const until = Date.now() + retry * 1000
      const tick = () => {
        retrySeconds.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
        if (retrySeconds.value) retryTimer = setTimeout(tick, 1000)
      }
      tick()
    }
    return
  }
  if (!response.ok || !data?.verification_code) {
    loginError.value = '登录服务暂时不可用'
    return
  }
  verificationCode.value = data.verification_code
  const ttl = Number(data.expires_in_ms ?? 300000)
  expiresAt = requestedAt + (Number.isFinite(ttl) ? ttl : 300000)
}

let campusRequest = 0
const fetchCampus = async () => {
  if (signal.aborted || !token.value) return
  const id = ++campusRequest
  campusMessage.value = '读取中'
  campusActionUrl.value = ''
  campusActionText.value = ''
  let data
  try {
    const response = await fetch('https://campuses.zerror.cc/user/campus', {
      signal, headers: { Authorization: token.value }, credentials: 'omit', cache: 'no-store',
    })
    if (!response.ok) throw new Error()
    data = await response.json()
  } catch {
    if (!signal.aborted && id === campusRequest) campusMessage.value = '读取失败'
    return
  }
  if (signal.aborted || id !== campusRequest) return
  campusInfo.value = data
  if (!data?.campus) {
    campusMessage.value = '未绑定校园，请先绑定'
    campusActionUrl.value = campusUrl
    campusActionText.value = '去绑定'
    courses.value = []
    folders.value = []
    return
  }
  if (data?.status === 'unverified') {
    campusMessage.value = '未认证，请完成认证'
    campusActionUrl.value = certificationUrl
    campusActionText.value = '去认证'
    courses.value = []
    folders.value = []
    return
  }
  campusMessage.value = data?.status === 'verified' ? '已认证' : '已绑定'
  if (data?.status !== 'verified') {
    courses.value = []
    folders.value = []
    return
  }
  await fetchCourses()
  if (id === campusRequest && !coursesError.value) await loadCourseSelection()
}

const fetchTags = async () => {
  try {
    const response = await fetch('https://campuses.zerror.cc/tags', { signal: timedSignal() })
    if (!response.ok) {
      tags.value = []
      return
    }
    const data = await response.json()
    tags.value = Array.isArray(data) ? data : []
  } catch {
    tags.value = []
  }
}

const loadCourseSelection = async () => {
  if (signal.aborted || campusInfo.value?.status !== 'verified') return
  const id = campusRequest
  try {
    const saved = getSavedSelection();
    if (saved && saved.courseId) {
      // 等待课程列表加载
      if (courses.value.length === 0 && !coursesLoading.value) {
          await fetchCourses();
      }

      // 选中课程
      if (signal.aborted || id !== campusRequest) return
      const course = courses.value.find(c => c.ID === saved.courseId);
      if (course) {
        await selectCourse(course)
        if (signal.aborted || id !== campusRequest || selectedCourseId.value !== course.ID) return

        if (saved.folderId) {
          const folder = filteredFolders.value.find(f => f.ID === saved.folderId);
          if (folder) {
            selectFolder(folder);
          }
        }
      }
    }
  } catch (e) {
    console.warn('读取课程选择失败', e);
  }
}

const fetchCourses = async () => {
  if (signal.aborted || !token.value || !campusInfo.value?.campus?.ID || campusInfo.value.status !== 'verified') return
  const id = campusRequest
  coursesLoading.value = true
  coursesError.value = ''
  courses.value = []
  folders.value = []
  selectedCourseId.value = ''
  selectedFolderId.value = ''
  try {
    const data = await readCampus(`/campus/${campusInfo.value.campus.ID}/courses`, signal)
    if (id === campusRequest && !signal.aborted) courses.value = Array.isArray(data) ? data : []
  } catch {
    if (id === campusRequest && !signal.aborted) coursesError.value = '课程加载失败'
  } finally {
    if (id === campusRequest) coursesLoading.value = false
  }
}

let folderRequest = 0
const fetchFolders = async (courseId) => {
  if (!token.value || !courseId) return
  const requestId = ++folderRequest
  const current = () => !signal.aborted && requestId === folderRequest && selectedCourseId.value === courseId
  foldersLoading.value = true
  foldersError.value = ''
  folders.value = []
  selectedFolderId.value = ''
  try {
    const response = await fetch(`https://campuses.zerror.cc/courses/${courseId}`, {
      signal,
      headers: { Authorization: token.value },
    })
    if (!response.ok) {
      throw new Error('试卷加载失败')
    }
    const data = await response.json()
    if (!current()) return
    const rawFolders = Array.isArray(data?.folders) ? data.folders : []
    folders.value = rawFolders.sort((a, b) => {
      const timeA = new Date(a.UpdatedAt || a.updatedAt || 0).getTime()
      const timeB = new Date(b.UpdatedAt || b.updatedAt || 0).getTime()
      return timeB - timeA
    })
  } catch (error) {
    if (current()) foldersError.value = '试卷加载失败'
  } finally {
    if (requestId === folderRequest) foldersLoading.value = false
  }
}

const expireCode = () => {
  stopPolling()
  verificationCode.value = ''
  loginError.value = '验证码已失效'
}

const pollLogin = async () => {
  if (signal.aborted || !verificationCode.value || token.value) return
  if (Date.now() >= expiresAt) return expireCode()
  const response = await fetch('https://app.zaizhexue.top/polling', {
    method: 'POST',
    signal: timedSignal(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verification_code: verificationCode.value }),
  })
  if (!response.ok) {
    throw new Error('轮询失败')
  }
  const data = await response.json()
  if (signal.aborted || token.value) return
  if (data?.code_status === 'invalid' || data?.error === 'IP mismatch') {
    return expireCode()
  }
  if (data?.logged_in) {
    await persistLogin(data)
    stopPolling()
    await retryCampus()
  }
}

// 仅点击获取时申请，脚本热更新和切换标签页不消耗签发额度。
const startFlow = async () => {
  if (localCatalog || signal.aborted || token.value || requestingCode.value || retrySeconds.value) return
  requestingCode.value = true
  stopPolling()
  loginError.value = ''
  verificationCode.value = ''
  try {
    await requestVerificationCode()
    if (!verificationCode.value) return
    await pollLogin()
    if (!token.value && !loginError.value) {
      startPolling()
    }
  } catch {
    handleLoginError()
  } finally {
    requestingCode.value = false
  }
}

function clearCourse() {
  selectedCourseId.value = ''
  folders.value = []
  foldersError.value = ''
  clearFolder()
}

function clearFolder() {
  selectedFolderId.value = ''
}

const duplicatePaper = computed(() => {
  const name = paperDraft.value?.name.trim()
  return name && filteredFolders.value.some(folder => folder.Name?.trim() === name)
})

function startPaperDraft() {
  const course = courses.value.find(row => row.ID === selectedCourseId.value)
  if (!course || saving.value || foldersLoading.value || !uploadAccess.value) return
  paperDraft.value = { courseId: course.ID, courseName: course.Name, name: '', error: '', saving: false }
  nextTick(() => paperInput.value?.focus())
}

function finishPaperDraft() {
  paperDraft.value = null
  nextTick(() => createTrigger.value?.focus({ preventScroll: true }))
}

watch(selectedCourseId, () => { paperDraft.value = null })

async function createPaper(event) {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return
  event.preventDefault()
  const draft = paperDraft.value
  const name = draft?.name.trim()
  if (!name || saving.value || !uploadAccess.value) return
  const { courseId } = draft
  const account = token.value
  const current = () => !signal.aborted && paperDraft.value === draft && uploadOpen.value &&
    courseId === selectedCourseId.value && token.value === account && uploadAccess.value
  if (!current()) return
  draft.saving = true
  draft.error = ''
  try {
    if (localCatalog) {
      const folder = localCatalog.createFolder(courseId, name, platform.value?.tagId)
      folders.value = [...courses.value.find(course => course.ID === courseId).folders]
      selectFolder(folder)
    } else {
      if (platform.value && !platform.value.tagId) await fetchTags()
      if (!current()) return
      const tagId = platform.value?.tagId ?? null
      if (platform.value && !tagId) {
        draft.error = '暂时无法确认所属平台，请重试'
        return
      }
      const response = await fetch(`https://campuses.zerror.cc/courses/${courseId}/folders`, {
        method: 'POST', signal: timedSignal(), credentials: 'omit', redirect: 'error',
        headers: { Authorization: account, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, tag_id: tagId }),
      })
      if (!current()) return
      if (!response.ok) {
        draft.error = response.status === 403 ? '没有在此课程创建试卷的权限' :
          response.status === 401 ? '登录已过期，请重新登录' : '创建失败，请重试'
        return
      }
      const saved = await response.json()
      if (!current()) return
      const folder = { Name: name, TagID: tagId, ...saved }
      if (!folder.ID || (platform.value && !platform.value.accepts(folder))) throw new Error()
      folders.value = [folder, ...folders.value.filter(row => row.ID !== folder.ID)]
      const course = courses.value.find(row => row.ID === courseId)
      if (course) course.folder_count = Number(course.folder_count || 0) + 1
      selectFolder(folder)
    }
    finishPaperDraft()
  } catch {
    if (current()) draft.error = '未能确认创建结果，请先查看试卷列表再重试'
  } finally {
    draft.saving = false
  }
}

function closeUpload(restoreFocus = true) {
  if (!uploadOpen.value) return
  paperDraft.value = null
  courseField.value?.close()
  folderField.value?.close()
  uploadOpen.value = false
  if (restoreFocus) nextTick(() => uploadTrigger.value?.focus({ preventScroll: true }))
}

const preview = ref(null)
const exportBar = ref(null)
const questionAction = shallowRef(null)
const sortEntry = shallowRef(null)
function dismissDialogs() {
  preview.value?.closeMenu()
  closeUpload(false)
  questionAction.value = null
  sortEntry.value = null
}

function openQuestion(index) {
  if (saving.value || uploadOpen.value || questionAction.value) return
  questionAction.value = { index, snapshot: questionList.items }
}

function closeQuestion(index) {
  const action = questionAction.value
  questionAction.value = null
  focusQuestion({ mode: 'edit', index: index ?? action.index }, index != null)
}

function focusQuestion(target, reveal = true) {
  if (target) nextTick(() => preview.value?.focusAction(target.mode, target.index, reveal))
}

function removeQuestion(snapshot, index) {
  if (!questionList.remove(snapshot, index)) return
  if (!listCount.value) nextTick(() => exportBar.value?.focusUndo())
  else focusQuestion({ mode: 'edit', index: Math.min(index, listCount.value - 1) }, false)
}

function finishSort(index) {
  sortEntry.value = null
  // 完整题卡比单行题干高得多，直接回到刚调整的题，避免从头滚过整份试卷。
  nextTick(() => preview.value?.focusAction('sort', index, true, true))
}

function openUpload() {
  if (saving.value || sortEntry.value || questionAction.value || !questionList.sync() || !listCount.value) return
  reviewUpload.value = false
  uploadOpen.value = true
  if (!questionList.pageCount && canUpload.value) scheduleParse(0)
}

async function goToUpload() {
  activeTab.value = 'upload'
  await nextTick()
  openUpload()
}

function selectCourse(course) {
  selectedCourseId.value = course.ID
  if (localCatalog) {
    clearFolder()
    folders.value = course.folders
    return
  }
  const loading = fetchFolders(course.ID)
  saveSelection(course.ID, '')
  return loading
}

function selectFolder(folder) {
  if (!filteredFolders.value.some(item => item.ID === folder.ID)) return
  selectedFolderId.value = folder.ID
  if (!localCatalog) saveSelection(selectedCourseId.value, folder.ID)
}

const retryCampus = () => fetchCampus().catch(() => {
  if (!signal.aborted) campusMessage.value = '读取失败'
})

const openCampusLink = () => window.open(campusUrl, '_blank', 'noopener')
const openCampusAction = () => {
  if (campusActionUrl.value) window.open(campusActionUrl.value, '_blank', 'noopener')
}

const isParsing = ref(false)
const isUploading = ref(false)
const singlePending = ref(false)
const parseQueued = ref(false)
const saving = computed(() => isUploading.value || singlePending.value || !!paperDraft.value?.saving)
const working = computed(() => isParsing.value || saving.value)
const busy = computed(() => working.value || parseQueued.value)
// 搜索不改变已确认的试卷，也不触发查重。在确认或取消前暂停写入。
const uploadBlocked = computed(() => busy.value || !!paperDraft.value || courseField.value?.searching || folderField.value?.searching)
let blockedPress = false
const parseError = ref('')
const uploadProgress = ref(0)
const uploadResult = ref(null)
const uploadAllQuestions = ref(false)
const lastParserResult = shallowRef(null)
const questionList = useQuestionList(lastParserResult, saving)
provide('questionImages', useQuestionImages(toRef(questionList, 'items'), toRef(questionList, 'undo')))
const viewer = ref('')
provide('showQuestionImage', src => { viewer.value = src })
watch(activeTab, () => { viewer.value = '' })
const listCount = computed(() => questionList.items.length)
const returnBlocked = computed(() => activeTab.value !== 'upload' || busy.value || questionList.readFailed ||
  !!(viewer.value || uploadOpen.value || questionAction.value || sortEntry.value || exportBar.value?.generating))
const { dropIndex, dragOver, dragLeave, drop } = useQuestionReturn(questionList, preview, returnBlocked, focusQuestion)
const localBank = computed(() => localCatalog?.getBank(selectedCourseId.value, selectedFolderId.value))
const canUpload = computed(() => !!listCount.value && (localCatalog
  ? !!localBank.value
  : !!(token.value && campusInfo.value?.status === 'verified' && selectedCourseId.value &&
    filteredFolders.value.some(folder => folder.ID === selectedFolderId.value))))
const readyForUpload = computed(() => canUpload.value && !!lastParserResult.value && !lastParserResult.value.previewOnly)
const destinationName = computed(() => {
  if (!canUpload.value) return ''
  const course = courses.value.find(item => item.ID === selectedCourseId.value)
  const folder = filteredFolders.value.find(item => item.ID === selectedFolderId.value)
  return [course?.Name, folder?.Name].filter(Boolean).join(' · ')
})
const uploadStates = shallowReactive(new Map())
let activeContext
const localImageCount = computed(() => questionList.uploadItems.filter(hasLocalImage).length)
const hasUnanswered = computed(() => questionList.uploadItems.some(q => !hasLocalImage(q) && !hasAnswer(q)))
const addQuestionFn = computed(() => lastParserResult.value?.addQuestionToExam)

// 题目、统计和上传共用同一份筛选结果，空答案不能覆盖试卷中已有的答案。
const pendingUploads = computed(() => {
  const result = lastParserResult.value
  if (!result || result.previewOnly) return []
  const planned = new Set()
  return questionList.uploadItems.filter(question => {
    const previous = result.existing.get(question.title)
    if (planned.has(question.title) || !needsUpload(question, previous, uploadAllQuestions.value)) return false
    planned.add(question.title)
    return true
  })
})

const counts = computed(() => {
  const questions = pendingUploads.value
  const update = questions.filter(question => lastParserResult.value.existing.has(question.title)).length
  return { add: questions.length - update, update, skip: listCount.value - questions.length }
})

// 预览包含全部题目，上传计划只包含本次需要写入的题目。
const previewStatuses = computed(() => {
  const result = lastParserResult.value
  if (!result || result.previewOnly) return []
  const pending = new Set(pendingUploads.value)
  return questionList.uploadItems.map(question => {
    if (hasLocalImage(question)) return '仅本地导出'
    const state = uploadStates.get(question)
    if (state) return state
    const existing = result.existing.has(question.title)
    if (pending.has(question)) return existing ? '待更新' : '待新增'
    if (existing) return '已在试卷中'
    return hasAnswer(question) || uploadAllQuestions.value ? '题干重复' : '已跳过'
  })
})

watch(() => questionList.items, () => {
  if (listCount.value < 2) sortEntry.value = null
  if (activeTab.value === 'upload') viewer.value = ''
  uploadResult.value = null
  uploadStates.clear()
  // 别的页面改变清单后，需要重新检查上传数量，不能沿用旧弹窗中的确认。
  reviewUpload.value = uploadOpen.value && !!listCount.value
  if (uploadOpen.value) closeUpload()
  if (!listCount.value) uploadAllQuestions.value = false
})

function clearParserUI(doc) {
  clearQuestionUI(doc)
  doc.getElementById('zerror-question-parser-styles')?.remove()
  for (const frame of doc.querySelectorAll('iframe')) {
    if (frame.contentDocument) clearParserUI(frame.contentDocument)
  }
}

function resetReport() {
  if (activeContext) clearParserUI(document)
  activeContext = null
  lastParserResult.value = null
  uploadStates.clear()
  uploadResult.value = null
  parseError.value = ''
  uploadProgress.value = 0
}

// 没有本页题目时，只有用户打开上传弹窗并选好试卷才需要查重。
async function checkSharedList(context) {
  await loadExistingQuestions(context)
  return { questions: [], addQuestionToExam }
}

function getParser(doc) {
  const { host, href } = window.location
  if (host.includes('icourse163.org')) {
    return doc.querySelector('.u-questionItem .j-title .j-richTxt') && initMoocParser
  }
  if (host.includes('icve.com.cn')) {
    return doc.querySelector('.subjectDet[id] .seeTitle') && initZhihuiZhijiaoParser
  }
  if (doc.querySelector('.lookTask .typeDiv > .stem_con')) return initTeacherPreview
  if (doc.querySelector('.question-item .question-name')) return initXXTSuitangParser
  if (doc.querySelector('.TiMu .Zy_TItle')) return initXXTChapterParser
  if (!doc.querySelector('.questionLi .mark_name')) return null
  const url = href + ' ' + doc.URL
  if (url.includes('/mooc2/exam/preview')) return initXXTExamingParser
  if (url.includes('reVersionPaperMarkContentNew')) return initXXTExamReviewParser
  if (url.includes('/mycourse/studentstudy') || url.includes('/knowledge/cards')) return initXXTChapterParser
  return initXXTParser
}

let pageObserver
let parseTimer

// 页面分批加载时合并连续变动，上传完成后再处理期间收到的刷新请求。
function scheduleParse(delay = 180) {
  if (signal.aborted) return
  parseQueued.value = true
  clearTimeout(parseTimer)
  parseTimer = setTimeout(() => {
    if (working.value || signal.aborted) return
    parseQueued.value = false
    for (const doc of pageObserver.documents) {
      const parser = getParser(doc)
      if (parser) {
        runParser(parser, doc)
        return
      }
    }
    if (uploadOpen.value && canUpload.value) return runParser(checkSharedList, document)
    resetReport()
  }, delay)
}

watch(working, value => {
  if (!value && parseQueued.value) scheduleParse()
})

// 切换目标后立即撤销旧题目的写入权限，再按新试卷查重。
watch([token, selectedCourseId, selectedFolderId, canUpload], () => {
  const previous = lastParserResult.value
  resetReport()
  // 只保留预览，旧试卷的写入函数与查重状态立即失效。
  if (previous) {
    lastParserResult.value = { questions: previous.questions, personal: previous.personal, previewOnly: true }
  }
  scheduleParse()
})

function stillCurrent(context) {
  if (signal.aborted || activeContext !== context || context.href !== window.location.href) return false
  if (context.previewOnly) return !canUpload.value
  if (!canUpload.value || context.courseId !== selectedCourseId.value || context.folderId !== selectedFolderId.value) return false
  return localCatalog ? context.request === localBank.value : context.token === token.value
}

function parserContext() {
  // 没选试卷时只解析本页，不传递题库凭据，也不创建写入按钮。
  if (!canUpload.value) return { previewOnly: true }
  const destination = { courseId: selectedCourseId.value, folderId: selectedFolderId.value }
  if (localCatalog) return { ...destination, token: 'local-only', request: localBank.value }
  return { ...destination, token: token.value }
}

async function runParser(parser, doc) {
  if (activeContext) clearParserUI(document)
  parseError.value = ''
  uploadResult.value = null
  uploadProgress.value = 0
  uploadStates.clear()
  isParsing.value = true
  const context = parserContext()
  activeContext = context
  context.doc = doc
  context.href = window.location.href
  context.signal = signal
  context.isCurrent = () => stillCurrent(context)
  context.busy = () => uploadBlocked.value
  context.onSingle = pending => { singlePending.value = pending }
  context.onAdded = (question, current) => {
    const result = lastParserResult.value
    if (!result?.questions.includes(question) || !stillCurrent(context)) return
    uploadStates.delete(question)
    const existing = new Map(result.existing)
    const saved = context.existingQuestions?.find(item => item.Content === current.title)
    existing.set(question.title, saved || { Answer: current.answer })
    lastParserResult.value = { ...result, existing }
  }
  try {
    let result
    let previewOnly = context.previewOnly
    try {
      result = await parser(context)
    } catch (error) {
      if (error.code !== 'LOOKUP_FAILED' || !stillCurrent(context) || parseQueued.value) throw error
      // 查重失败时仍可预览和导出，禁止将失败的查询当成空试卷。
      previewOnly = true
      result = await parser({ doc, previewOnly, signal, isCurrent: context.isCurrent })
    }
    if (!stillCurrent(context) || parseQueued.value) return
    if (!result?.questions?.length && parser !== checkSharedList) {
      resetReport()
      return
    }
    if (previewOnly && !context.previewOnly) parseError.value = '未能读取试卷'
    const existing = new Map((context.existingQuestions || []).map(q => [q.Content, q]))
    lastParserResult.value = {
      ...result, existing, context, previewOnly, personal: parser === initXXTExamingParser,
    }
  } catch (error) {
    if (stillCurrent(context) && !parseQueued.value) {
      resetReport()
      parseError.value = error.code === 'LOOKUP_FAILED' ? '未能读取试卷' : '题目读取失败'
    }
  } finally {
    isParsing.value = false
  }
}

async function batchUpload(event) {
  if (event.detail && blockedPress) return
  if (!uploadOpen.value || !readyForUpload.value || uploadBlocked.value || !addQuestionFn.value || !pendingUploads.value.length || uploadResult.value) return
  const confirmed = questionList.items
  if (!questionList.sync() || confirmed !== questionList.items) return
  isUploading.value = true
  uploadProgress.value = 0
  const context = lastParserResult.value.context
  const questions = pendingUploads.value
  const addQuestion = addQuestionFn.value
  questions.forEach(question => setQuestionState(question, 'pending'))
  let failed = 0
  try {
    for (const question of questions) {
      if (!stillCurrent(context)) return
      uploadStates.set(question, '保存中…')
      const result = await addQuestion(question, context).catch(() => 'failed')
      if (!stillCurrent(context)) return
      const ok = ['success', 'updated', 'duplicate'].includes(result)
      if (!ok) failed++
      setQuestionState(question, ok ? result : 'failed')
      uploadStates.set(question, ok ? '已在试卷中' : '保存失败')
      uploadProgress.value++
      if (uploadProgress.value < questions.length) {
        await new Promise(resolve => { uploadDelayTimer = setTimeout(resolve, 500) })
      }
    }
    if (stillCurrent(context)) {
      // 追加或撤销后继续用同一份试卷查重，刚写入的题目不能再次计入新增。
      const existing = new Map((context.existingQuestions || []).map(q => [q.Content, q]))
      lastParserResult.value = { ...lastParserResult.value, existing }
      uploadResult.value = { failed }
      if (!failed) closeUpload()
    }
  } finally {
    isUploading.value = false
  }
}

const handleMessage = (event) => {
  if (event.data && event.data.type === 'ZERROR_ACTIVE_ID') {
    const activeId = event.data.activeId;
    if (/^\d+$/.test(activeId) && activeId !== lastActiveId && /^https:\/\/(?:[\w-]+\.)*chaoxing\.com$/.test(event.origin)) {
      lastActiveId = activeId
      setDetectedActiveId(activeId);
      // 收到 activeId 后尝试重新加载选择
      // 防抖，避免频繁调用
      clearTimeout(courseLoadTimer)
      courseLoadTimer = setTimeout(() => {
        loadCourseSelection();
      }, 500);
    }
  }
}

let lastActiveId
onMounted(async () => {
  pageObserver = observeQuestions(scheduleParse)
  scheduleParse()
  urlCheckTimer = setInterval(checkLocation, 1000)
  if (localCatalog) return
  fetchTags()
  // 在首次请求前监听，避免页面加载期间错过其他标签页的账号切换。
  if (gmAvailable) {
    const tokenListener = GM_addValueChangeListener('zaizhexue_token', (key, oldValue, newValue, remote) => {
      if (remote && token.value !== (newValue || '')) {
        stopPolling()
        verificationCode.value = ''
        loginError.value = ''
        campusRequest++
        folderRequest++
        closeUpload(false)
        clearCourse()
        courses.value = []
        coursesLoading.value = foldersLoading.value = false
        coursesError.value = ''
        userInfo.value = null
        campusInfo.value = null
        token.value = newValue || ''
        if (!token.value) {
          activeTab.value = 'campus'
        } else {
          retryCampus()
        }
      }
    })

    const userListener = GM_addValueChangeListener('zaizhexue_user', (key, oldValue, newValue, remote) => {
      if (remote) {
        try {
          userInfo.value = newValue ? JSON.parse(newValue) : null
        } catch {
          userInfo.value = null
        }
      }
    })

    storageListeners.push(tokenListener, userListener)
  }

  try {
    await loadPersistedLogin()
  } catch {
    campusMessage.value = '读取失败'
  }
  if (signal.aborted) return
  if (!token.value && !listCount.value && !getParser(document)) activeTab.value = 'campus'
  window.addEventListener('message', handleMessage)
})

function checkLocation() {
  if (window.location.href === lastUrl.value) return
  lastUrl.value = window.location.href
  closeUpload(false)
  resetReport()
  scheduleParse()
  if (!localCatalog) loadCourseSelection()
}

onBeforeUnmount(() => {
  lifetime.abort()
  pageObserver?.disconnect()
  clearTimeout(parseTimer)
  stopPolling()
  clearTimeout(courseLoadTimer)
  clearTimeout(uploadDelayTimer)
  clearInterval(urlCheckTimer)
  window.removeEventListener('message', handleMessage)
  storageListeners.forEach(id => GM_removeValueChangeListener(id))
  if (import.meta.env.MODE === 'loader' || import.meta.hot) clearParserUI(document)
})
</script>
