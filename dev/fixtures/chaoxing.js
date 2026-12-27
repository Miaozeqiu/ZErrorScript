// 在每个独立的 DOM 中加载预览页的内存题库和实际解析器。
import '../../preview/main.js'
export { initXXTParser as homework } from '../../src/parsers/chaoxing/homework.js'
export { initXXTChapterParser as chapter } from '../../src/parsers/chaoxing/chapter.js'
export { initXXTSuitangParser as exercise } from '../../src/parsers/chaoxing/suitang.js'
export { initXXTExamReviewParser as review } from '../../src/parsers/chaoxing/exam_review.js'
export { initXXTExamingParser as exam } from '../../src/parsers/chaoxing/examing.js'
export { initTeacherPreview as teacher } from '../../src/parsers/chaoxing/teacher.js'
