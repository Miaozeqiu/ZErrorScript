// 每个标签页保存各自的测试课程。切换试卷时复用该卷的记录，刷新页面后重置。
export function createLocalCatalog(courses = [
  { ID: 2, Name: '基础数学', folders: [{ ID: 3, Name: '随堂练习' }, { ID: 4, Name: '单元测验' }] },
  { ID: 5, Name: '大学英语', folders: [{ ID: 6, Name: '词汇练习' }, { ID: 7, Name: '阅读测验' }] },
], seeds = new Map()) {
  const banks = new Map()
  // 子题请求只携带父题编号，整个目录必须共用题目编号序列。
  const parents = new Map()
  let nextFolderId = 1
  let nextQuestionId = 1
  function register(course, folder, seed = []) {
    nextFolderId = Math.max(nextFolderId, folder.ID + 1)
    for (const item of seed) {
      parents.set(item.ID, folder.ID)
      nextQuestionId = Math.max(nextQuestionId, item.ID + 1, ...(item.children || []).map(child => child.ID + 1))
    }
    folder.question_count = seed.length
    course.question_count += seed.length
    const bank = createLocalBank(course.ID, folder.ID, seed, parent => {
      const id = nextQuestionId++
      if (!parent) {
        parents.set(id, folder.ID)
        folder.question_count++
        course.question_count++
      }
      return id
    })
    banks.set(`${course.ID}/${folder.ID}`, bank)
  }
  for (const course of courses) {
    course.folder_count = course.folders.length
    course.question_count = 0
    for (const folder of course.folders) register(course, folder, seeds.get(folder.ID))
  }
  function createFolder(courseId, name, tagId = null) {
    const course = courses.find(row => row.ID === courseId)
    if (!course) throw new Error('未找到课程')
    if (typeof name !== 'string' || !name.trim()) throw new Error('请输入试卷名称')
    const folder = { ID: nextFolderId, Name: name.trim(), CourseID: course.ID, TagID: tagId, question_count: 0 }
    register(course, folder)
    course.folders.unshift(folder)
    course.folder_count = course.folders.length
    return folder
  }
  return {
    courses, createFolder,
    getBank: (courseId, folderId) => banks.get(`${courseId}/${folderId}`),
    parentFolder: parentId => parents.get(parentId),
  }
}

// 只供开发构建和预览页使用。每份试卷独立，绝不回退到外部请求。
export function createLocalBank(courseId, folderId, seed = [], allocateId) {
  const records = seed.slice()
  let nextId = Math.max(0, ...records.map(r => r.ID)) + 1
  const reject = () => Response.json({ error: '没有找到对应的本机试卷' }, { status: 400 })

  return async (input, init) => {
    const request = new Request(input, init)
    const { origin, pathname } = new URL(request.url)
    if (origin !== 'https://campuses.zerror.cc' || request.signal.aborted) return reject()
    if (request.method === 'GET' && pathname === `/folders/${folderId}/questions`) return Response.json(records)
    if (!['POST', 'PUT'].includes(request.method)) return reject()
    const data = await request.json()
    if (request.method === 'POST' && pathname === `/courses/${courseId}/questions`) {
      const parent = records.find(q => q.ID === data.parent_id)
      if (data.parent_id ? !parent : data.question_bank_id !== folderId) return reject()
      const dest = parent ? (parent.children ??= []) : records
      const item = { ID: allocateId ? allocateId(parent) : nextId++, Content: data.content, Type: data.type, Options: data.options, Answer: data.answer }
      dest.push(item)
      return Response.json(item, { status: 201 })
    }
    if (request.method === 'PUT' && data.question_bank_id === folderId) {
      const item = records.flatMap(q => [q, ...(q.children || [])]).find(q => pathname === `/questions/${q.ID}`)
      if (!item) return reject()
      if (data.content) item.Content = data.content
      if (data.options) item.Options = data.options
      if (data.type) item.Type = data.type
      if (data.answer) item.Answer = data.answer
      return Response.json(item)
    }
    return reject()
  }
}
