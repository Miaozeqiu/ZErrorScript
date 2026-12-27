import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalCatalog } from './local-bank.js'
import { addQuestionToExam, loadExistingQuestions } from '../src/parsers/chaoxing/import.js'

test('本机新卷按课程隔离，同名试卷可各自写入和回读，刷新后重置', async () => {
  const catalog = createLocalCatalog()
  const first = catalog.createFolder(2, ' 模拟试卷 ', 1)
  const second = catalog.createFolder(2, first.Name, 1)
  const other = catalog.createFolder(5, first.Name, 1)
  const [math, english] = catalog.courses
  assert.deepEqual(first, { ID: first.ID, Name: '模拟试卷', CourseID: 2, TagID: 1, question_count: 0 })
  assert.deepEqual(math.folders.slice(0, 2), [second, first])
  assert.equal(english.folders[0], other)
  assert.equal(math.folder_count, 4)
  assert.equal(catalog.getBank(5, first.ID), undefined)
  assert.equal(createLocalCatalog().getBank(2, first.ID), undefined)
  assert.throws(() => catalog.createFolder(9999, '其他'), /课程/)
  assert.throws(() => catalog.createFolder(2, '  '), /试卷名称/)

  const target = folder => ({
    request: catalog.getBank(folder.CourseID, folder.ID),
    token: 'local-only', courseId: folder.CourseID, folderId: folder.ID,
  })
  const question = { type: 'reading', title: '测试材料', children: [
    { type: 'fill_blank', title: '一加一等于几？', answer: '2' },
  ] }
  assert.equal(await addQuestionToExam(question, target(first)), 'success')
  assert.deepEqual(await loadExistingQuestions(target(second)), [])
  assert.deepEqual(await loadExistingQuestions(target(other)), [])
  assert.equal(await addQuestionToExam(question, target(second)), 'success')
  const [a] = await loadExistingQuestions(target(first))
  const [b] = await loadExistingQuestions(target(second))
  assert.equal(a.children[0].Answer, '2')
  assert.equal(catalog.parentFolder(a.ID), first.ID)
  assert.equal(catalog.parentFolder(b.ID), second.ID)
  assert.equal(first.question_count, 1)
  assert.equal(math.question_count, 2)
  assert.equal(english.question_count, 0)
})
