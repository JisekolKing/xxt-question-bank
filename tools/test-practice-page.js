"use strict";

const assert = require("node:assert");
const path = require("node:path");
const Classifier = require(path.join(
  __dirname,
  "..",
  "popup",
  "classifier.js"
));

const topFrame = {
  url: "https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu?courseid=266451409&clazzid=152928580&cpi=414949192",
  title: "医学伦理学（临床）",
  headings: [],
  breadcrumbs: [],
  courseCandidates: [],
  chapterCandidates: [],
  courseLinks: [],
  catalog: null,
  workTitle: null,
  practiceInfo: null,
  frameId: 0
};

const quizFrame = {
  url: "https://mobilelearn.chaoxing.com/page/quiz/stu/quizStudentQuestion?activeId=2000179974395&classId=152928580&courseId=266451409",
  title: "答题结果",
  headings: [{ tag: "h3", text: "随堂练习" }],
  breadcrumbs: [{ text: "任务" }, { text: "随堂练习" }],
  courseCandidates: [],
  chapterCandidates: [],
  courseLinks: [],
  catalog: null,
  workTitle: null,
  practiceInfo: {
    activeId: "2000179974395",
    title: "随堂练习",
    chapterName: "随堂练习 11-10 18:43",
    state: "已结束"
  },
  frameId: 5
};

const result = Classifier.classify({
  url: topFrame.url,
  title: topFrame.title,
  frames: [topFrame, quizFrame]
});

assert.strictEqual(result.isChaoxing, true);

assert.strictEqual(result.pageType, "practice");
assert.strictEqual(result.label, "随堂练习");
assert.strictEqual(result.courseName, "医学伦理学（临床）");
assert.strictEqual(result.chapterName, "随堂练习 11-10 18:43");
assert.strictEqual(result.chapterId, "practice_2000179974395");
assert.strictEqual(result.chapterIdSource, "practice");
assert.strictEqual(result.chapterIdStatus, "stable");
assert.strictEqual(result.chapterFrameId, 5);
assert.strictEqual(result.chapterFrameStatus, "stable");

console.log("随堂练习页面识别测试通过");
