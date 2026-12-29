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

test("带题型标题、选项内容答案与来源的 Word 格式", () => {
  const parsed = WordBank.parseText(
    [
      "一、A1型题　｜　单项选择题　（共2题）",
      "1．格列本脲降血糖的主要作用机制是",
      "A．拮抗胰高血糖素的作用",
      "B．增强肌肉组织糖的无氧酵解",
      "C．妨碍葡萄糖的肠道吸收",
      "D．刺激胰岛B细胞释放胰岛素",
      "E．升高血清糖原水平",
      "【答案】D．刺激胰岛B细胞释放胰岛素\t来源：药理2A · A1第120题",
      "2．促进胰岛素分泌的口服降糖药是",
      "A．甲苯磺丁脲",
      "B．二甲双胍",
      "C．吡格列酮",
      "D．阿卡波糖",
      "E．罗格列酮",
      "【正确答案】A．甲苯磺丁脲\t来源：药理3A · A1第118题",
      "二、B1型题　｜　配伍选择题　（共1题）",
      "3．对支气管哮喘急性发作迅速有效的药物是",
      "共用备选答案：",
      "A．倍氯米松口服",
      "B．色甘酸钠吸入",
      "C．沙丁胺醇吸入",
      "D．氨茶碱口服",
      "E．麻黄碱皮下注射",
      "【答案】C．沙丁胺醇吸入\t来源：药理A · B1第252题"
    ].join("\n"),
    "药理学精选题库_测试.docx"
  );
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.total, 3);
  assert.deepStrictEqual(
    parsed.chapters.map((chapter) => chapter.name),
    ["A1型题", "B1型题"]
  );
  assert.deepStrictEqual(
    parsed.chapters.map((chapter) => chapter.questions.length),
    [2, 1]
  );
  assert.strictEqual(parsed.warnings.length, 0);
  const first = parsed.chapters[0].questions[0];
  assert.strictEqual(first.answer.correct, "D");
  assert.strictEqual(first.answer.correctText, "刺激胰岛B细胞释放胰岛素");
  const second = parsed.chapters[0].questions[1];
  assert.strictEqual(second.answer.correct, "A");
  assert.strictEqual(second.answer.correctText, "甲苯磺丁脲");
  const b1 = parsed.chapters[1].questions[0];
  assert.strictEqual(b1.number, 3);
  assert.strictEqual(b1.answer.correct, "C");
  assert.strictEqual(b1.options.length, 5);
  assert.doesNotMatch(b1.stem, /共用备选答案/);
});

test("答案标记、多选字母与第X章标题", () => {
  const parsed = WordBank.parseText(
    [
      "第1章 总论",
      "1．关于药物作用的选择性，正确的是",
      "A．选项甲",
      "B．选项乙",
      "C．选项丙",
      "D．选项丁",
      "E．选项戊",
      "答案：AB．选项甲和选项乙",
      "2．下一题",
      "A．甲",
      "B．乙",
      "C．丙",
      "D．丁",
      "E．戊",
      "【答案】C"
    ].join("\n"),
    "测试.docx"
  );
  assert.strictEqual(parsed.total, 2);
  assert.strictEqual(parsed.chapters[0].name, "总论");
  const first = parsed.chapters[0].questions[0];
  assert.strictEqual(first.type, "multiple_choice");
  assert.strictEqual(first.answer.correct, "AB");
  assert.strictEqual(first.answer.correctText, "选项甲；选项乙");
  assert.strictEqual(parsed.chapters[0].questions[1].answer.correct, "C");
});

const PHARM_DIR = path.join(__dirname, "..", "..", "药理学精选题库");
test("三套药理学精选题库（每套 96 题）", async () => {
  if (!fs.existsSync(PHARM_DIR)) return;
  const files = fs
    .readdirSync(PHARM_DIR)
    .filter((name) => /药理学精选题库_第[一二三]套_96题含答案\.docx$/.test(name))
    .sort();
  assert.strictEqual(files.length, 3);
  for (const filename of files) {
    const full = path.join(PHARM_DIR, filename);
    const buffer = fs.readFileSync(full);
    const parsed = await WordBank.parseDocx(
      buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.byteLength
      ),
      { filename, inflateRaw: zlib.inflateRawSync }
    );
    assert.strictEqual(parsed.ok, true, filename);
    assert.strictEqual(parsed.total, 96, filename);
    assert.deepStrictEqual(
      parsed.chapters.map((chapter) => chapter.name),
      ["A1型题", "A2型题", "B1型题"],
      filename
    );
    assert.deepStrictEqual(
      parsed.chapters.map((chapter) => chapter.questions.length),
      [41, 50, 5],
      filename
    );
    assert.strictEqual(parsed.warnings.length, 0, filename);
    const all = parsed.chapters.flatMap((chapter) => chapter.questions);
    assert.strictEqual(all.length, 96, filename);
    assert.ok(all.every((question) => /^[A-E]$/.test(question.answer.correct)), filename);
  }
});

test("题号标签、专题标题与逐题解析格式", () => {
  const parsed = WordBank.parseText(
    [
      "专题 01　测试专题",
      "A1 型题｜单项最佳选择题",
      "001　【A1】　第一题题干",
      "A．选项甲",
      "B．选项乙",
      "C．选项丙",
      "D．选项丁",
      "E．选项戊",
      "A2 型题｜案例／情境最佳选择题",
      "002　【A2】　第二题题干",
      "A．甲选项",
      "B．乙选项",
      "C．丙选项",
      "D．丁选项",
      "E．戊选项",
      "第二部分　答案速查",
      "题号",
      "答案",
      "001",
      "A",
      "002",
      "B",
      "第三部分　逐题解析",
      "专题 01　测试专题",
      "001　【A1】　答案　A　　选项甲",
      "解析　第一题解析。",
      "002　【A2】　答案　B　　乙选项",
      "解析　第二题解析。",
      "附录｜测试"
    ].join("\n"),
    "机能学实验_测试.docx"
  );
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.total, 2);
  assert.strictEqual(parsed.chapters.length, 1);
  assert.strictEqual(parsed.chapters[0].name, "专题 01 测试专题");
  assert.strictEqual(parsed.chapters[0].questions.length, 2);
  assert.strictEqual(parsed.warnings.length, 0);
  const [first, second] = parsed.chapters[0].questions;
  assert.strictEqual(first.number, 1);
  assert.strictEqual(first.originalType, "A1");
  assert.strictEqual(first.stem, "第一题题干");
  assert.strictEqual(first.answer.correct, "A");
  assert.strictEqual(first.answer.correctText, "选项甲");
  assert.strictEqual(first.analysis, "第一题解析。");
  assert.strictEqual(second.number, 2);
  assert.strictEqual(second.originalType, "A2");
  assert.strictEqual(second.answer.correct, "B");
  assert.strictEqual(second.answer.correctText, "乙选项");
  assert.strictEqual(second.analysis, "第二题解析。");
});

const JINENG_DOCX = path.join(
  __dirname,
  "..",
  "..",
  "机能学实验_A1-A2选择题库_170题（含答案解析）.docx"
);
test("机能学实验 A1/A2 170题（含答案解析）", async () => {
  if (!fs.existsSync(JINENG_DOCX)) return;
  const buffer = fs.readFileSync(JINENG_DOCX);
  const parsed = await WordBank.parseDocx(
    buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    ),
    { filename: path.basename(JINENG_DOCX), inflateRaw: zlib.inflateRawSync }
  );
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.total, 170);
  assert.strictEqual(parsed.warnings.length, 0);
  assert.deepStrictEqual(
    parsed.chapters.map((chapter) => chapter.questions.length),
    [16, 16, 24, 18, 18, 14, 13, 17, 18, 16]
  );
  assert.strictEqual(parsed.chapters.length, 10);
  const all = parsed.chapters.flatMap((chapter) => chapter.questions);
  assert.strictEqual(all.filter((q) => q.originalType === "A1").length, 108);
  assert.strictEqual(all.filter((q) => q.originalType === "A2").length, 62);
  assert.ok(all.every((q) => q.type === "single_choice"));
  assert.ok(all.every((q) => q.answer.correct && q.analysis));
  assert.doesNotMatch(all[0].stem, /【A[12]】/);
  assert.strictEqual(all[0].answer.correct, "A");
  assert.match(all[0].analysis, /凝血酶原激活物形成/);
  assert.strictEqual(all[169].number, 170);
  assert.strictEqual(all[169].answer.correct, "E");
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
