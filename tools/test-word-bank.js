"use strict";

const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const WordBank = require(path.join(__dirname, "..", "popup", "word-bank.js"));
const Storage = require(path.join(
  __dirname,
  "..",
  "popup",
  "question-bank-storage.js"
));

const DOCX = path.join(
  __dirname,
  "..",
  "..",
  "病理生理学题库精选（绪论·概论·水电解质紊乱·酸碱平衡紊乱）.docx"
);

let failed = 0;
const tests = [];
function test(name, run) {
  tests.push({ name, run });
}

test("纯文本题库与共用备选答案", () => {
  const parsed = WordBank.parseText(
    [
      "一、绪论（2 题）",
      "共用备选答案",
      "A．甲",
      "B．乙",
      "C．丙",
      "D．丁",
      "E．戊",
      "1．第一题　【答案】A",
      "2．第二题　【答案】BC",
      "二、疾病概论（1 题）",
      "1．普通题",
      "A．选项一",
      "B．选项二",
      "【答案】B"
    ].join("\n"),
    "测试题库.docx"
  );
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.courseName, "测试题库");
  assert.strictEqual(parsed.total, 3);
  assert.strictEqual(parsed.chapters.length, 2);
  assert.strictEqual(parsed.chapters[0].questions[1].type, "multiple_choice");
  assert.strictEqual(parsed.chapters[0].questions[1].answer.correct, "BC");
  assert.strictEqual(parsed.chapters[0].questions[1].options.length, 5);
  assert.strictEqual(parsed.chapters[1].questions[0].answer.correct, "B");
});

test("解析真实 Word 题库", async () => {
  if (!fs.existsSync(DOCX)) return;
  const buffer = fs.readFileSync(DOCX);
  const parsed = await WordBank.parseDocx(buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ), {
    filename: path.basename(DOCX),
    inflateRaw: zlib.inflateRawSync
  });
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.total, 219);
  assert.strictEqual(parsed.chapters.length, 4);
  assert.deepStrictEqual(
    parsed.chapters.map((chapter) => chapter.questions.length),
    [8, 18, 99, 94]
  );
  assert.strictEqual(
    parsed.courseName,
    "病理生理学题库精选（绪论·概论·水电解质紊乱·酸碱平衡紊乱）"
  );
  assert.strictEqual(parsed.warnings.length, 0);
  const first = parsed.chapters[0].questions[0];
  assert.strictEqual(first.type, "single_choice");
  assert.strictEqual(first.answer.correct, "B");
  assert.strictEqual(first.options.length, 5);
  assert.match(first.stem, /病理生理学理论课教学一般包括/);
});

test("解析共用备选答案题组", async () => {
  const buffer = fs.readFileSync(DOCX);
  const parsed = await WordBank.parseDocx(buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ), {
    filename: path.basename(DOCX),
    inflateRaw: zlib.inflateRawSync
  });
  const chapter = parsed.chapters[1];
  const shared = chapter.questions.find((q) => q.number === 9);
  assert.ok(shared);
  assert.strictEqual(shared.answer.correct, "A");
  assert.strictEqual(shared.options.length, 5);
  assert.match(shared.stem, /最能体现人类疾病特征的实验模型/);
});

test("Word 题库可批量写入本地题库", async () => {
  if (!fs.existsSync(DOCX)) return;
  const buffer = fs.readFileSync(DOCX);
  const parsed = await WordBank.parseDocx(buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ), {
    filename: path.basename(DOCX),
    inflateRaw: zlib.inflateRawSync
  });
  const data = {};
  const store = Storage.createStorage({
    storage: {
      async get(key) {
        if (key === null) return JSON.parse(JSON.stringify(data));
        return { [key]: JSON.parse(JSON.stringify(data[key] ?? null)) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          data[key] = JSON.parse(JSON.stringify(entries[key]));
        });
      },
      async remove(keys) {
        (Array.isArray(keys) ? keys : [keys]).forEach((key) => delete data[key]);
      }
    },
    now: 1780000000000,
    locks: null
  });
  const courseId = "word_test";
  const classId = "word";
  const cpi = "word_test";
  const items = [];
  parsed.chapters.forEach((chapter) => {
    const chapterId = `word_${chapter.name}`;
    chapter.questions.forEach((question) => {
      items.push({
        question: {
          type: question.type,
          number: question.number,
          stem: question.stem,
          stemTextStatus: "ok",
          textStatus: "ok",
          options: question.options,
          answer: question.answer,
          sourceTitle: parsed.courseName,
          sourceUrl: "",
          chapterId,
          chapterIdSource: "word",
          chapterIdStatus: "stable",
          chapterLinkStatus: "direct"
        },
        context: {
          courseId,
          classId,
          cpi,
          courseName: parsed.courseName,
          chapterId,
          chapterIdSource: "word",
          chapterIdStatus: "stable",
          chapterLinkStatus: "direct",
          chapterName: chapter.name,
          parentChapterName: parsed.courseName,
          pageType: "word",
          now: 1780000000000
        }
      });
    });
  });
  const result = await store.saveOfficialBatch(items);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.added, 219);
  assert.strictEqual(result.skipped, 0);
  assert.strictEqual(result.chapters.length, 4);
  const courses = await store.getCourses();
  assert.strictEqual(courses.ok, true);
  assert.strictEqual(courses.courses.length, 1);
  const chapters = await store.getChapters(courses.courses[0].courseKey);
  assert.strictEqual(chapters.chapters.length, 4);
  const first = await store.getQuestions(chapters.chapters[0].chapterKey);
  assert.strictEqual(first.questions.length, 8);
});

console.log("Word 题库解析测试\n");

(async () => {
  for (const item of tests) {
    try {
      await item.run();
      console.log(`  ✓ ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`  ✗ ${item.name}`);
      console.error(`    ${error.stack || error.message}`);
    }
  }
  console.log("");
  if (failed > 0) {
    console.error(`测试失败：${failed} 个用例未通过`);
    process.exitCode = 1;
  } else {
    console.log("全部 Word 题库解析测试通过");
  }
})();
