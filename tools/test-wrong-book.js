"use strict";

/** 错题本存储测试（开发工具，不访问真实浏览器）。 */

const assert = require("node:assert");
const path = require("node:path");
const WrongBook = require(path.join(
  __dirname,
  "..",
  "popup",
  "wrong-book.js"
));

let failed = 0;
const tests = [];
function test(name, run) {
  tests.push({ name, run });
}

function question(key, overrides = {}) {
  return {
    questionKey: key,
    chapterKey: "chapter_1",
    courseName: "药理学",
    chapterName: "第一章",
    stem: `题目 ${key}`,
    type: "single_choice",
    options: [{ label: "A", text: "甲" }],
    ...overrides
  };
}

function createStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      return { [key]: JSON.parse(JSON.stringify(data[key] ?? null)) };
    },
    async set(entries) {
      Object.keys(entries).forEach((key) => {
        data[key] = JSON.parse(JSON.stringify(entries[key]));
      });
    }
  };
}

test("加入、去重、读取和移除错题", async () => {
  const storage = createStorage();
  const store = WrongBook.createWrongBookStore({
    storage,
    now: () => 100
  });
  const first = await store.addMany([
    {
      question: question("q1"),
      attempt: { result: "incorrect", userAnswer: "B", correctAnswer: "A" }
    },
    {
      question: question("q2"),
      attempt: { result: "incorrect", userAnswer: "C", correctAnswer: "A" }
    }
  ]);
  assert.strictEqual(first.ok, true);
  assert.strictEqual(first.added, 2);
  assert.strictEqual(first.entries.length, 2);

  const again = await store.addMany([
    {
      question: question("q1"),
      attempt: { result: "incorrect", userAnswer: "D", correctAnswer: "A" }
    }
  ]);
  assert.strictEqual(again.ok, true);
  assert.strictEqual(again.updated, 1);
  assert.strictEqual(again.entries.length, 2);
  const q1 = again.entries.find((entry) => entry.questionKey === "q1");
  assert.strictEqual(q1.wrongCount, 2);
  assert.strictEqual(q1.lastUserAnswer, "D");

  const list = await store.list();
  assert.strictEqual(list.entries.length, 2);

  const removed = await store.remove(q1.id);
  assert.strictEqual(removed.ok, true);
  assert.strictEqual(removed.entries.length, 1);

  const cleared = await store.clear();
  assert.strictEqual(cleared.ok, true);
  assert.strictEqual((await store.list()).entries.length, 0);
});

test("缺少 questionKey 的题目不会进入错题本", async () => {
  const storage = createStorage();
  const store = WrongBook.createWrongBookStore({ storage });
  const result = await store.addMany([
    {
      question: question("", { questionKey: null }),
      attempt: { result: "incorrect" }
    }
  ]);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.skipped, 1);
  assert.strictEqual(result.entries.length, 0);
});

console.log("错题本存储测试\n");

(async () => {
  for (const item of tests) {
    try {
      await item.run();
      console.log(`  ✓ ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`  ✗ ${item.name}`);
      console.error(`    ${error.message}`);
    }
  }
  console.log("");
  if (failed > 0) {
    console.error(`测试失败：${failed} 个用例未通过`);
    process.exitCode = 1;
  } else {
    console.log("全部错题本存储测试通过");
  }
})();
