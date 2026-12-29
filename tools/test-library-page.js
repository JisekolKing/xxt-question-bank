"use strict";

/**
 * 完整题库网页测试（开发工具，不参与插件运行）。
 * 使用 linkedom + mock chrome.storage.local，不访问真实 Edge。
 */

const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { parseHTML } = require("linkedom");
const Bank = require(path.join(__dirname, "..", "popup", "question-bank.js"));
const Storage = require(path.join(
  __dirname,
  "..",
  "popup",
  "question-bank-storage.js"
));
const Practice = require(path.join(__dirname, "..", "popup", "practice.js"));
const Resume = require(path.join(__dirname, "..", "popup", "practice-resume.js"));
const WrongBook = require(path.join(__dirname, "..", "popup", "wrong-book.js"));

const ROOT = path.join(__dirname, "..");
const HTML = fs.readFileSync(
  path.join(ROOT, "popup", "library.html"),
  "utf8"
);
const JS = fs.readFileSync(
  path.join(ROOT, "popup", "library.js"),
  "utf8"
);

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createLocalStorage() {
  const data = {};
  return {
    data,
    async get(keys) {
      if (keys === null) return clone(data);
      if (typeof keys === "string") return { [keys]: clone(data[keys]) };
      if (Array.isArray(keys)) {
        const result = {};
        keys.forEach((key) => {
          result[key] = clone(data[key]);
        });
        return result;
      }
      return {};
    },
    async set(entries) {
      Object.keys(entries || {}).forEach((key) => {
        data[key] = clone(entries[key]);
      });
    },
    async remove(keys) {
      (Array.isArray(keys) ? keys : [keys]).forEach((key) => {
        delete data[key];
      });
    }
  };
}

function question(overrides = {}) {
  return {
    type: "single_choice",
    number: 1,
    course: "药理学",
    chapter: "2.8 题库02-001",
    parentChapterName: "第二章",
    stem: "完整网页测试题干",
    stemTextStatus: "ok",
    options: [
      { label: "A", text: "选项甲", textStatus: "ok" },
      { label: "B", text: "选项乙", textStatus: "ok" }
    ],
    optionCount: 2,
    textStatus: "ok",
    textMessage: "",
    chapterId: "cur1231902406",
    chapterIdSource: "coursetree",
    chapterIdStatus: "stable",
    chapterFrameId: 0,
    chapterFrameStatus: "stable",
    frameId: 0,
    chapterLinkStatus: "direct",
    sourceUrl: "https://mooc1.chaoxing.com/mooc-ans/work/view?token=secret",
    sourceTitle: "作业详情",
    media: [],
    answer: {
      user: "B",
      correct: "A",
      result: "incorrect",
      score: 0,
      correctStatus: "visible",
      userText: "选项乙",
      correctText: "选项甲"
    },
    ...overrides
  };
}

function context() {
  return {
    courseId: "266489679",
    classId: "789012",
    cpi: "345678",
    pageType: "homework",
    now: 1780000000000
  };
}

function createPage() {
  const { document, window } = parseHTML(HTML);
  window.confirm = () => true;
  const local = createLocalStorage();
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    Blob,
    FileReader: class {},
    document,
    window,
    navigator: { userAgent: "test", locks: null },
    chrome: {
      storage: { local, session: createLocalStorage() }
    },
    QuestionBank: Bank,
    QuestionBankStorage: Storage,
    QuestionPractice: Practice,
    PracticeResume: Resume,
    WrongBook
  };
  vm.createContext(sandbox);
  vm.runInContext(JS, sandbox, { filename: "library.js" });
  document.dispatchEvent(new window.Event("DOMContentLoaded"));
  return { sandbox, document, local, window };
}

let failed = 0;
const tests = [];
function test(name, run) {
  tests.push({ name, run });
}

function selectFirstChapter(document, window) {
  const input = document.querySelector(
    "#practice-chapter-picker input[type=checkbox]"
  );
  if (!input) return false;
  input.checked = true;
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  return true;
}

test("完整网页包含题库、练习、pending 和备份区域", () => {
  const scripts = Array.from(
    HTML.matchAll(/<script\s+src="([^"]+)"/g)
  ).map((match) => match[1]);
  assert.ok(scripts.includes("question-bank.js"));
  assert.ok(scripts.includes("question-bank-storage.js"));
  assert.ok(scripts.includes("practice.js"));
  assert.ok(scripts.includes("library.js"));
  assert.match(HTML, /id="view-questions"/);
  assert.match(HTML, /id="view-practice"/);
  assert.match(HTML, /id="view-pending"/);
  assert.match(HTML, /id="view-backup"/);
});

test("空题库显示明确空状态", async () => {
  const { document } = createPage();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.match(
    document.getElementById("course-list").textContent,
    /还没有本地课程/
  );
});

test("正式题目在完整网页中显示", async () => {
  const { document, local } = createPage();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  const { document: fresh } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.ok(fresh.querySelectorAll(".question-card").length >= 1);
  assert.match(fresh.getElementById("library-meta").textContent, /上级|章节/);
});

function createPageWithStorage(local) {
  const { document, window } = parseHTML(HTML);
  window.confirm = () => true;
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    Blob,
    FileReader: class {},
    document,
    window,
    navigator: { userAgent: "test", locks: null },
    chrome: { storage: { local, session: createLocalStorage() } },
    QuestionBank: Bank,
    QuestionBankStorage: Storage,
    QuestionPractice: Practice,
    PracticeResume: Resume,
    WrongBook
  };
  vm.createContext(sandbox);
  vm.runInContext(JS, sandbox, { filename: "library.js" });
  document.dispatchEvent(new window.Event("DOMContentLoaded"));
  return { sandbox, document, local, window };
}

test("搜索可以过滤完整网页题目", async () => {
  const { document, local } = createPage();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const search = fresh.getElementById("question-search");
  search.value = "不存在的内容";
  search.dispatchEvent(new freshWindow.Event("input", { bubbles: true }));
  assert.match(
    fresh.getElementById("full-question-list").textContent,
    /完整网页测试题干/
  );
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.match(
    fresh.getElementById("full-question-list").textContent,
    /没有符合筛选条件/
  );
});

test("题库题目列表按 50 题分页", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialBatch(
    Array.from({ length: 60 }, (_, index) => ({
      question: question({
        number: index + 1,
        stem: `分页题目 ${index + 1}`
      }),
      context: context()
    }))
  );
  const { document: fresh } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.strictEqual(
    fresh.querySelectorAll("#full-question-list .question-card").length,
    50
  );
  assert.match(
    fresh.getElementById("question-page-info").textContent,
    /第 1 \/ 2 页/
  );
  fresh.getElementById("question-next").click();
  assert.strictEqual(
    fresh.querySelectorAll("#full-question-list .question-card").length,
    10
  );
  assert.match(
    fresh.getElementById("question-page-info").textContent,
    /第 2 \/ 2 页/
  );
  assert.strictEqual(fresh.getElementById("question-next").disabled, true);
  fresh.getElementById("question-prev").click();
  assert.match(
    fresh.getElementById("question-page-info").textContent,
    /第 1 \/ 2 页/
  );
});

test("侧栏按课程树展开当前课程章节", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  const { document: fresh } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const group = fresh.querySelector("#course-list .course-group");
  assert.ok(group);
  assert.ok(group.querySelector(".course-button"));
  assert.ok(group.querySelector(".chapter-list .chapter-button"));
  assert.strictEqual(
    fresh.querySelectorAll("#course-list > .chapter-list").length,
    0
  );
  group.querySelector(".course-button").click();
  assert.strictEqual(
    fresh.querySelectorAll("#course-list .chapter-list").length,
    0
  );
  assert.ok(
    fresh
      .querySelector("#course-list .course-button")
      .classList.contains("is-collapsed")
  );
  fresh.querySelector("#course-list .course-button").click();
  assert.ok(
    fresh.querySelector("#course-list .chapter-list .chapter-button")
  );
});

test("完整网页支持课程合并题库跨章节练习", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  await store.saveOfficialQuestion(
    question({
      chapter: "2.9 题库02-002",
      chapterId: "cur1231902407",
      stem: "完整网页第二章节题干"
    }),
    context()
  );
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  const scope = fresh.getElementById("practice-scope");
  const courseOption = Array.from(scope.options).find(
    (option) => option.value === "course"
  );
  courseOption.selected = true;
  scope.dispatchEvent(new freshWindow.Event("change", { bubbles: true }));
  fresh.getElementById("practice-start").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.match(
    fresh.getElementById("practice-progress").textContent,
    /1 \/ 2/
  );
});

test("完整网页刷新后可以继续上次练习", async () => {
  const { local } = createPage();
  const resumeStore = Resume.createResumeStore({
    storage: local,
    now: Date.now
  });
  const saved = await resumeStore.save({
    schemaVersion: 1,
    courseKey: "course_resume",
    courseName: "药理学",
    scope: "chapter",
    chapterKey: "chapter_resume",
    chapterName: "第一章",
    selectedChapterKeys: [],
    mode: "sequential",
    chapterCount: 1,
    questions: [question()],
    index: 0,
    answers: [],
    selection: ["B"],
    submitted: false,
    startedAt: 100
  });
  assert.strictEqual(saved.ok, true);
  const { document: fresh } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.strictEqual(
    fresh.getElementById("practice-resume").hidden,
    false
  );
  fresh.getElementById("practice-resume-continue").click();
  assert.strictEqual(
    fresh.getElementById("practice-session").hidden,
    false
  );
  assert.match(
    fresh.getElementById("practice-progress").textContent,
    /1 \/ 1/
  );
});

test("完整网页支持自选多个章节", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  await store.saveOfficialQuestion(
    question({
      chapter: "2.9 题库02-002",
      chapterId: "cur1231902407",
      stem: "完整网页多选章节第二题"
    }),
    context()
  );
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  const scope = fresh.getElementById("practice-scope");
  const selectedOption = Array.from(scope.options).find(
    (option) => option.value === "selected"
  );
  selectedOption.selected = true;
  scope.dispatchEvent(new freshWindow.Event("change", { bubbles: true }));
  const inputs = Array.from(
    fresh.querySelectorAll(
      "#practice-chapter-picker input[type=checkbox]"
    )
  );
  assert.strictEqual(inputs.length, 2);
  // 先勾第二个章节，再勾第一个章节：出题顺序应与勾选顺序一致。
  inputs[1].checked = true;
  inputs[1].dispatchEvent(
    new freshWindow.Event("change", { bubbles: true })
  );
  inputs[0].checked = true;
  inputs[0].dispatchEvent(
    new freshWindow.Event("change", { bubbles: true })
  );
  const orderBadges = Array.from(
    fresh.querySelectorAll("#practice-chapter-picker .chapter-picker__order")
  ).map((badge) => badge.textContent);
  assert.deepStrictEqual(orderBadges, ["2", "1"]);
  // 取消后重新勾选，应排到末尾。
  inputs[1].checked = false;
  inputs[1].dispatchEvent(
    new freshWindow.Event("change", { bubbles: true })
  );
  inputs[1].checked = true;
  inputs[1].dispatchEvent(
    new freshWindow.Event("change", { bubbles: true })
  );
  assert.deepStrictEqual(
    Array.from(
      fresh.querySelectorAll("#practice-chapter-picker .chapter-picker__order")
    ).map((badge) => badge.textContent),
    ["1", "2"]
  );
  inputs[0].checked = false;
  inputs[0].dispatchEvent(
    new freshWindow.Event("change", { bubbles: true })
  );
  inputs[0].checked = true;
  inputs[0].dispatchEvent(
    new freshWindow.Event("change", { bubbles: true })
  );
  assert.deepStrictEqual(
    Array.from(
      fresh.querySelectorAll("#practice-chapter-picker .chapter-picker__order")
    ).map((badge) => badge.textContent),
    ["2", "1"]
  );
  assert.match(
    fresh.getElementById("practice-status").textContent,
    /按勾选先后/
  );
  fresh.getElementById("practice-start").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.match(
    fresh.getElementById("practice-progress").textContent,
    /1 \/ 2/
  );
  assert.match(
    fresh.getElementById("practice-question").textContent,
    /完整网页多选章节第二题/
  );
  fresh.getElementById("practice-next").click();
  assert.match(
    fresh.getElementById("practice-question").textContent,
    /完整网页测试题干/
  );
});

test("题目总览显示做题状态并支持跳转", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  await store.saveOfficialQuestion(
    question({ stem: "总览第二题", number: 2 }),
    context()
  );
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.strictEqual(selectFirstChapter(fresh, freshWindow), true);
  fresh.getElementById("practice-start").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  const buttons = Array.from(
    fresh.querySelectorAll("#practice-overview-grid .overview-number")
  );
  assert.strictEqual(buttons.length, 2);
  assert.ok(buttons[0].classList.contains("is-current"));
  assert.ok(buttons[1].classList.contains("is-unanswered"));
  const input = Array.from(
    fresh.querySelectorAll("#practice-question input")
  ).find((item) => item.value === "A");
  input.checked = true;
  input.dispatchEvent(new freshWindow.Event("change", { bubbles: true }));
  fresh.getElementById("practice-submit").click();
  const updatedButtons = Array.from(
    fresh.querySelectorAll("#practice-overview-grid .overview-number")
  );
  assert.ok(updatedButtons[0].classList.contains("is-correct"));
  updatedButtons[1].click();
  assert.match(
    fresh.getElementById("practice-progress").textContent,
    /2 \/ 2/
  );
});

test("完整网页练习可上一题和下一题浏览", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  await store.saveOfficialQuestion(
    question({ stem: "第二道浏览测试题", number: 2 }),
    context()
  );
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.strictEqual(selectFirstChapter(fresh, freshWindow), true);
  fresh.getElementById("practice-start").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.match(fresh.getElementById("practice-progress").textContent, /1 \/ 2/);
  fresh.getElementById("practice-next").click();
  assert.match(fresh.getElementById("practice-progress").textContent, /2 \/ 2/);
  fresh.getElementById("practice-prev").click();
  assert.match(fresh.getElementById("practice-progress").textContent, /1 \/ 2/);
});

test("练习总结可把错题加入独立错题本", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.strictEqual(selectFirstChapter(fresh, freshWindow), true);
  fresh.getElementById("practice-start").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  const wrongInput = Array.from(
    fresh.querySelectorAll("#practice-question input")
  ).find((item) => item.value === "B");
  wrongInput.checked = true;
  wrongInput.dispatchEvent(new freshWindow.Event("change", { bubbles: true }));
  fresh.getElementById("practice-submit").click();
  fresh.getElementById("practice-next").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.strictEqual(
    fresh.getElementById("practice-wrong-section").hidden,
    false
  );
  fresh.getElementById("practice-add-wrong").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  fresh.querySelector('[data-view="wrong"]').click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.match(
    fresh.getElementById("wrong-list").textContent,
    /完整网页测试题干/
  );
  fresh.getElementById("wrong-redo").click();
  assert.strictEqual(
    fresh.getElementById("practice-session").hidden,
    false
  );
  assert.match(
    fresh.getElementById("practice-progress").textContent,
    /1 \/ 1/
  );
});

test("完整网页支持练习答题和总结", async () => {
  const { local } = createPage();
  const store = Storage.createStorage({
    storage: {
      async get(keys) {
        if (keys === null) return clone(local.data);
        return { [keys]: clone(local.data[keys]) };
      },
      async set(entries) {
        Object.keys(entries).forEach((key) => {
          local.data[key] = clone(entries[key]);
        });
      },
      async remove() {}
    },
    now: Date.now,
    locks: null
  });
  await store.saveOfficialQuestion(question(), context());
  const { document: fresh, window: freshWindow } = createPageWithStorage(local);
  await new Promise((resolve) => setTimeout(resolve, 150));
  fresh.querySelector('[data-view="practice"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.strictEqual(selectFirstChapter(fresh, freshWindow), true);
  fresh.getElementById("practice-start").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  const input = Array.from(
    fresh.querySelectorAll("#practice-question input")
  ).find((item) => item.value === "A");
  input.checked = true;
  input.setAttribute("checked", "checked");
  input.dispatchEvent(new freshWindow.Event("change", { bubbles: true }));
  fresh.getElementById("practice-submit").click();
  assert.match(
    fresh.getElementById("practice-feedback").textContent,
    /回答正确/
  );
  fresh.getElementById("practice-next").click();
  assert.strictEqual(
    fresh.getElementById("practice-summary").hidden,
    false
  );
});

console.log("完整题库网页测试\n");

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
    console.log("全部完整题库网页测试通过");
  }
})();
